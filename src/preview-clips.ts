import type {Group} from "three";
import {doorDuration,type EntityElevator} from "./entity-model";
import {timedElevatorClip} from "./elevator-motion";
import {poseDoors} from "./entity-viewer";

export function previewClips(lifts:EntityElevator[],nodes:Map<string,Group>) {
  const clips:{label:string;duration:number;ids:string[];sample:(time:number)=>void}[]=[];
  const seen=new Set<string>();
  for (const lift of lifts) {
    for (const motion of ["raise","lower"] as const) {
      const steps=lift[motion];
      if (!nodes.has(lift.part) || !timedElevatorClip(steps)) continue;
      const tracks=[{part:lift.part,steps}];
      clips.push({label:lift.name+" · "+motion,duration:steps.at(-1).time,ids:[lift.part],
        sample:t=>poseDoors(nodes,{id:lift.name,open:tracks,close:[]},"open",t)});
    }
    const doors=lift.doors;
    if (!doors || seen.has(doors.id)) continue;
    seen.add(doors.id);
    for (const motion of ["open","close"] as const) {
      const duration=doorDuration(doors,motion);
      const ids=doors[motion].map(t=>t.part).filter(id=>nodes.has(id));
      if (duration>0 && ids.length) clips.push({label:doors.id+" · "+motion,duration,ids,
        sample:t=>poseDoors(nodes,doors,motion,t)});
    }
  }
  return clips;
}

export function snapshotPose(nodes:Map<string,Group>,ids:string[]) {
  const saved=ids.map(id=>nodes.get(id)).map(node=>({node,p:node.position.clone(),q:node.quaternion.clone()}));
  return ()=>{for (const {node,p,q} of saved) { node.position.copy(p);node.quaternion.copy(q); }};
}
