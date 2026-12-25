import {parse} from "./ini";
import {kitSections,type KitPart} from "./kitbash-library";
import type {PlacedMember} from "./kit-assembly-placement";

// Determine the registration layout from the effective model, before loadout
// parts are added. A mission or appearance file only previews another INI.
export function kitTarget(doc:ReturnType<typeof parse>,sourceUri?:string,editorUri?:string) {
  if (sourceUri!==editorUri) return;
  const roots=doc.sections.filter(s=>/^models$/i.test(s.name));
  const lists=doc.sections.filter(s=>/^submodels$/i.test(s.name));
  if (roots.length!==1 || lists.length>1) return;
  const host=lists[0] ?? roots[0];
  const numbers=host.keys.filter(k=>/^submodel\d+$/i.test(k.name)).map(k=>Number(k.name.slice(8)));
  const count=host.keys.filter(k=>/^numberofsubmodels$/i.test(k.name));
  const legacy=!lists.length && !!(count.length || numbers.length);
  const index=numbers.reduce((n,k)=>Math.max(n,k),0);
  if (!Number.isSafeInteger(index+1)) return;
  // Explicit lists without a count can use named keys or sparse ordinals.
  if (count.length>1 || numbers.includes(0) || new Set(numbers).size!==numbers.length) return;
  if ((legacy || count.length) && index!==numbers.length) return;
  const size=legacy ? numbers.length : host.keys.length-count.length;
  if (legacy && !count.length || count.length && (!/^\d+$/.test(count[0].value) || Number(count[0].value)!==size)) return;
  const reserved=[...doc.sections.map(s=>s.name),...host.keys.map(k=>k.value)];
  // A prepend cannot override the base file's count.
  if (count.length && doc.modifiers.some(m=>m.name==="prepend") && count[0].source?.uri!==editorUri) return;
  return {legacy,index,reserved,size:count.length ? size : undefined};
}

export function kitInsertion(text:string,item:KitPart|PlacedMember[],point:number[],eol:string,
    resolved?:ReturnType<typeof kitTarget>) {
  if (!Array.isArray(point) || point.length!==3 || !point.every(n=>Number.isFinite(n) && Math.abs(n)<1e6))
    throw Error("Invalid drop position.");
  const doc=parse(text), target=resolved ?? kitTarget(doc);
  const models=doc.sections.filter(s=>/^models$/i.test(s.name));
  const lists=doc.sections.filter(s=>/^submodels$/i.test(s.name));
  if (!target || models.length>1 || lists.length>1) throw Error("Open a single model definition with a valid submodel list to place parts.");
  const {legacy}=target;
  const host=legacy ? models[0] : lists[0];
  const count=host?.keys.find(k=>/^numberofsubmodels$/i.test(k.name));
  const used=new Set(target.reserved.map(s=>s.toLowerCase()));
  const vector=(v:number[],precision=8)=>{
    if (v.length!==3 || !v.every(Number.isFinite)) throw Error("Invalid assembly transform.");
    return v.map(n=>Number(n.toFixed(precision))).join(",");
  };
  const members=Array.isArray(item)?item.map(m=>m.part):[item];
  if (!members.length) throw Error("Empty assembly.");
  const names:string[]=[];
  const section=members.map((part,i)=>{
    if (Object.values(part).some(v=>typeof v==="string" && /[\r\n]/.test(v))) throw Error("Invalid mesh reference.");
    const pose=Array.isArray(item)?item[i]:undefined;
    const transform=["Position="+(i?vector(pose.position):vector(point,6))];
    if (pose) transform.push("Rotation="+vector(pose.rotation),"Scale="+vector(pose.scale));
    else if (part.scale) transform.push("Scale="+part.scale);
    const lines=kitSections([part],false,new Map([[part.id,transform]])).split("\n");
    const base=lines.shift().slice(1,-1);
    if (!base || lines.some(l=>/[\r\n]/.test(l) || !/^(Parent|ResourcesMeshFolder|RootMesh|Mesh|ResourcesMaterialFolder|Material|MaterialTextureDiffuse|MaterialTextureSpecular|MaterialTextureNormal|Position|Rotation|Scale)=.+$/.test(l)))
      throw Error("Invalid mesh reference.");
    let name=base;
    for(let suffix=2;used.has(name.toLowerCase());suffix++) name=base+"_"+suffix;
    used.add(name.toLowerCase());
    names.push(name);
    if (i) lines[0]="Parent="+names[0];
    return ["["+name+"]",...lines].join(eol);
  }).join(eol+eol);
  let index=target.index;
  const entry=names.map(name=>"SubModel"+(++index)+"="+name).join(eol);
  const changes:{line:number;start:number;length:number;text:string}[]=[];
  const append=(line:number,value:string)=>changes.push({line,start:doc.lines[line].length,length:0,text:value});
  const size=target.size===undefined ? undefined : target.size+names.length;
  if (count) changes.push({line:count.line,start:count.valueStart,length:count.value.length,text:String(size)});
  // Only edit the open file. Override an inherited count locally and create
  // the registration section here if it exists only in the base INI.
  const registration=(size!==undefined && !count ? "NumberOfSubmodels="+size+eol : "")+entry;
  const last=doc.lines.length-1;
  const tail=host?.keys.at(-1);
  // Keep a single drop outside the repeated registrations.
  const end=tail?.repeated ? doc.modifiers.find(m=>m.name==="end" && m.line>tail.line) : undefined;
  if (tail?.repeated && (!end || doc.sections.some(s=>s.line>tail.line && s.line<end.line)))
    throw Error("The repeat block does not end in the submodel list.");
  const insertAt=end?.line ?? tail?.line ?? host?.line;
  let suffix="";
  if (!host) suffix=(legacy?"[Models]":"[Submodels]")+eol+registration+eol;
  else if (insertAt===last) suffix=registration+eol;
  else append(insertAt,eol+registration);
  append(last,(doc.lines[last]?eol:"")+suffix+eol+section+eol);
  return {name:names[0],changes};
}
