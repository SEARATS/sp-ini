import {parse, type IniSource} from "./ini";
import {point, type EntityPart, type EntityScene, type Vector} from "./entity-model";

type Axis = "position" | "rotation" | "scale";
export type PoseChange = {id:string; field:Axis; value:Vector};

// Bind only literal keys whose effective value agrees with the source. The same
// line map can serve consecutive edits until the document structure changes.
export function transformLines(doc:ReturnType<typeof parse>, scene:EntityScene, editable:Map<string,IniSource>) {
  const parts=new Map(scene.parts.map(p=>[p.id,p]));
  const bindings=new Map<number,{id:string;field:Axis;prefix:string;suffix:string}>();
  const parents=new Set(scene.parts.map(p=>p.parent));
  const anchors=new Set(scene.objects?.map(o=>o.anchor));
  const animated=new Set([...(scene.spins ?? []).map(s=>s.part),...(scene.elevators ?? []).map(e=>e.part)]);
  for (const clip of scene.aircraftClips ?? []) for (const track of clip.tracks) animated.add(track.part);
  for (const {doors} of scene.elevators ?? []) {
    if (doors) for (const track of [...doors.open,...doors.close]) animated.add(track.part);
  }
  for (const section of doc.sections) {
    const id=section.name.toLowerCase();
    const part=parts.get(id);
    if (!part || id==="models" || editable.get(id)?.line!==section.line || animated.has(id)) continue;
    for (const field of ["position","rotation","scale"] as const) {
      // A parent's scale can change inherited mesh scales. Spheres change tessellation.
      if (field==="scale" && (parents.has(id) || part.primitive==="sphere" || anchors.has(id))) continue;
      const keys=section.keys.filter(k=>k.name.toLowerCase()===field);
      const key=keys[0];
      if (keys.length!==1 || key.repeated || !point(key.value)?.every((v,i)=>v===part[field][i])) continue;
      const line=doc.lines[key.line];
      bindings.set(key.line,{id,field,prefix:line.slice(0,key.valueStart),suffix:line.slice(key.valueStart+key.value.length)});
    }
  }
  let previous=doc.lines;
  return (next:string):PoseChange[]|undefined=>{
    const lines=next.split(/\r\n|\n|\r/);
    if (lines.length!==previous.length) return;
    const changes:PoseChange[]=[];
    for (let i=0;i<lines.length;i++) {
      const line=lines[i];
      if (line===previous[i]) continue;
      const binding=bindings.get(i);
      if (!binding || !line.startsWith(binding.prefix) || !line.endsWith(binding.suffix)) return;
      const value=point(line.slice(binding.prefix.length,line.length-binding.suffix.length));
      if (!value || value.some(v=>Math.abs(v)>=1e21)) return;
      changes.push({id:binding.id,field:binding.field,value});
    }
    previous=lines;
    return changes;
  };
}

export function updatedParts(parts:EntityPart[],changes:PoseChange[]) {
  const edits=new Map<string,Partial<EntityPart>>();
  for (const {id,field,value} of changes) edits.set(id,{...edits.get(id),[field]:value});
  return parts.map(p=>edits.has(p.id) ? {...p,...edits.get(p.id)} : p);
}
