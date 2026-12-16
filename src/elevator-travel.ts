import { elevatorRidePath } from "./elevator-motion";
import type { Catalog } from "./catalog";
import { field, point, type DoorTrack, type ElevatorPose, type EntityElevator, type EntityPart, type EntityScene, type Vector } from "./entity-model";
import { readEntityDefinition } from "./entity-selection";
import type { IniSection, parse } from "./ini";
import type { Materials } from "./materials";
const sectionsByName = (doc:ReturnType<typeof parse>) => new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
const value = (s:IniSection, key:string) => field(s,key)?.value;
const finite = (v:string | undefined) => v?.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined;

// Enumerate authored indices rather than allocating an array from an editable INI count.
function numbered(section:IniSection, pattern:RegExp, limit:number) {
  return (section?.keys ?? []).flatMap(k=>{
    const match = pattern.exec(k.name), index = match && Number(match[1]);
    return index>0 && index<=limit && String(index)===match[1] ? [index] : [];
  }).sort((a,b)=>a-b);
}

function poses(sequence:IniSection, part:EntityPart, warn:(message:string)=>void):ElevatorPose[] {
  const count = Number(value(sequence,"numberofsteps") ?? 1);
  if (!Number.isSafeInteger(count) || count<1 || count>10000) {
    warn("Cannot preview NumberOfSteps="+count+" in ["+sequence.name+"].");
    return [];
  }
  let position=part.position, rotation=part.rotation;
  const steps:ElevatorPose[]=[];
  for (let i=1;i<=count;i++) {
    const compact=value(sequence,"step"+i)?.split("|");
    const time=finite(compact ? compact[0] : value(sequence,"time"+i) ?? "0");
    if ((compact && compact.length!==4) || time===undefined) {
      warn("Unreadable step "+i+" in ["+sequence.name+"].");
      continue;
    }
    function vector(key:string, text:string | undefined, previous:Vector):Vector {
      const xyz=text?.split(",");
      return previous.map((prior,axis)=>{
        const component=(!compact ? value(sequence,key+"xyz"[axis]+i) : undefined) ?? xyz?.[axis];
        const number=finite(component);
        // Compact steps use axis letters to leave that component unchanged.
        const placeholder=compact && component?.trim().toLowerCase()==="xyz"[axis];
        if (component && number===undefined && !placeholder && !/^none$/i.test(component.trim()))
          warn("Unreadable "+key+" component '"+component+"' in ["+sequence.name+"], step "+i+".");
        return number ?? prior;
      }) as Vector;
    }
    position=vector("position",compact ? compact[1] : value(sequence,"position"+i),position);
    rotation=vector("rotation",compact ? compact[2] : value(sequence,"rotation"+i),rotation);
    steps.push({time,position,rotation,linear:(compact?.[3] ?? value(sequence,"smoothness"+i))?.toLowerCase()==="linear",
      vectorPosition:!compact && !!field(sequence,"position"+i), quaternionRotation:!compact && !!field(sequence,"rotation"+i)});
  }
  return steps;
}
export async function elevatorTravel(doc:ReturnType<typeof parse>, parts:EntityPart[], catalog:Catalog, materials:Materials, warnings:Set<string>,aircraftClips?:EntityScene["aircraftClips"]) {
  const sections=sectionsByName(doc), partById=new Map(parts.map(p=>[p.id,p]));
  const count=Number(value(sections.get("flightdeck"),"numberofelevators") ?? 0);
  const elevators=doc.sections.filter(s=>{
    const index=/^elevator([1-9]\d*)$/i.exec(s.name);
    return index && Number(index[1])<=count && !/^true$/i.test(value(s,"unused"));
  });
  const result:EntityElevator[]=[];
  if (!elevators.length && !aircraftClips) return result;
  const clips=new Map<string,Map<string,IniSection>>();
  const refs=sections.get("animations");
  for (const i of numbered(refs,/^animationfile_(\d+)$/i,Number(value(refs,"numberofanimationreferences") ?? 1))) {
    const name=value(refs,"animationfile_"+i).toLowerCase();
    const file=catalog.ordered(catalog.references.get("animations")?.get(name) ?? [])[0]?.file;
    const lib=file && await readEntityDefinition(file,catalog,materials);
    if (!lib) { warnings.add("Cannot read animation file "+name+".ini."); continue; }
    const local=sectionsByName(lib), registry=local.get("animations");
    const n=value(registry,"numberofanimations");
    const names=n===undefined ? registry?.keys.map(k=>k.value) ?? [] :
      numbered(registry,/^animation(\d+)$/i,Number(n)).map(i=>value(registry,"animation"+i));
    for (const entry of names) if (local.has(entry.toLowerCase())) clips.set(entry.toLowerCase(),local);
  }
  function readTracks(name:string,key:string,warn:(text:string)=>void,target?:EntityPart,mesh?:string):DoorTrack[] {
      if (!name || /^(none|false)$/i.test(name)) return [];
      const local=clips.get(name.toLowerCase()), clip=local?.get(name.toLowerCase());
      if (!clip) { warn(key+"="+name+" is not a registered animation."); return []; }
      const result:DoorTrack[]=[];
      for (const i of numbered(clip,/^sequence(\d+)_model$/i,Number(value(clip,"numberofsequencestoplay") ?? 1))) {
        const model=value(clip,"sequence"+i+"_model");
        if (target && model.toLowerCase()!==target.id) continue;
        const node=partById.get(model.toLowerCase()), seq=value(clip,"sequence"+i), sequence=local.get(seq?.toLowerCase());
        if (!node) {warn(name+" targets missing model "+model+".");continue;}
        if (!sequence) {warn(name+" cannot read Sequence"+i+"="+(seq ?? "")+".");continue;}
        const steps=poses(sequence,node,warn);
        if (!steps.length || steps.some((s,i)=>s.time<0 || i>0 && s.time<steps[i-1].time)) {
          warn(name+" has no usable timeline in ["+sequence.name+"].");continue;
        }
        if (target && !steps.some(s=>s.position.some((v,i)=>v!==steps[0].position[i]) || s.rotation.some((v,i)=>v!==steps[0].rotation[i])))
          warn(name+" has no readable platform travel in ["+sequence.name+"].");
        result.push({part:node.id,steps});
      }
      if (!result.length) warn(target ? name+" has no readable sequence targeting "+mesh+"." : name+" has no readable sequences.");
      return result;
  }
  if (aircraftClips) for (const [id,library] of clips) {
    const name=library.get(id).name;
    const all=readTracks(name,name,text=>warnings.add("["+name+"] "+text));
    if (!all.length) continue;
    if (!/^gear_(extend|retract)$/.test(id)) {
      // Keep paired surfaces and multi-part animations on their authored clock.
      const label=name.replace("_"," · ").replaceAll("_"," ");
      aircraftClips.push({label,tracks:all});
      continue;
    }
    const direction=id==="gear_extend" ? "Extend" : "Retract";
    for (const doors of [false,true]) {
      const tracks=all.filter(track=>track.part.includes("door")===doors);
      if (tracks.length) aircraftClips.push({label:(doors ? "Gear doors" : "Landing gear")+" · "+direction,tracks});
    }
  }
  for (const elevator of elevators) {
    const mesh=value(elevator,"mesh") ?? elevator.name.replace(/^elevator/i,"Elevator_");
    const warn=(text:string)=>warnings.add("["+elevator.name+"] "+text);
    const part=mesh && !/^dummy$/i.test(mesh) ? partById.get(mesh.toLowerCase()) : undefined;
    const tracks=(key:string,target?:EntityPart)=>readTracks(value(elevator,key.toLowerCase()),key,warn,target,mesh);
    const open=tracks("HangarOpenAnimation"),close=tracks("HangarCloseAnimation");
    const doors=open.length || close.length ? {id:[value(elevator,"hangaropenanimation"),value(elevator,"hangarcloseanimation")].join("|").toLowerCase(),open,close} : undefined;
    if (!part && mesh && !/^dummy$/i.test(mesh)) warn("Missing platform "+mesh+". The game attaches aircraft to the ship root.");
    if (!part && !doors) continue;
    const raise=part ? tracks("MoveUpAnimation",part)[0]?.steps ?? [] : [];
    const lower=part ? tracks("MoveDownAnimation",part)[0]?.steps ?? [] : [];
    const ride=point((field(elevator,"rideposition") ?? field(elevator,"spawnposition"))?.value ?? "0,0,0");
    result.push({name:elevator.name,part:part?.id,raise,lower,doors,
      raisedRide:part && ride && elevatorRidePath(ride,part,partById,raise,"endpoint")?.at(-1)});
  }
  return result;
}
