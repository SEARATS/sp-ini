import type {Group} from "three";
import type {DoorTrack,EntityElevator,EntityScene} from "./entity-model";
import {timedElevatorClip} from "./elevator-motion";
import {poseTracks} from "./entity-viewer";

export function previewClips(lifts:EntityElevator[],nodes:Map<string,Group>,aircraftClips:EntityScene["aircraftClips"]=[]) {
  const clips:{label:string;duration:number;ids:string[];tracks:DoorTrack[];sample:(time:number)=>void}[]=[];
  function add(label:string,tracks:DoorTrack[]) {
    const duration=Math.max(0,...tracks.map(track=>track.steps.at(-1).time));
    const ids=tracks.map(t=>t.part).filter(id=>nodes.has(id));
    if (duration>0 && ids.length) clips.push({label,duration,ids,tracks:tracks.filter(t=>nodes.has(t.part)),sample:t=>poseTracks(nodes,tracks,t)});
  }
  for (const {label,tracks} of aircraftClips) add(label,tracks);
  const seen=new Set<string>();
  for (const lift of lifts) {
    for (const motion of ["raise","lower"] as const) {
      const steps=lift[motion];
      if (!nodes.has(lift.part) || !timedElevatorClip(steps)) continue;
      add(lift.name+" · "+motion,[{part:lift.part,steps}]);
    }
    const doors=lift.doors;
    if (!doors || seen.has(doors.id)) continue;
    seen.add(doors.id);
    for (const motion of ["open","close"] as const) {
      add(doors.id+" · "+motion,doors[motion]);
    }
  }
  return clips;
}

type Clip = ReturnType<typeof previewClips>[number];

export function clipTime(elapsed:number,duration:number,loop:boolean) {
  return loop && duration>0 ? elapsed%duration : Math.min(elapsed,duration);
}

// A node can only have one local pose. The latest selection wins, including
// when just one track of a multi-part clip overlaps an existing selection.
export function toggleClip(selected:Clip[],clip:Clip,checked:boolean) {
  if (!checked) return selected.filter(other=>other!==clip);
  const ids=new Set(clip.ids);
  return [...selected.filter(other=>!other.ids.some(id=>ids.has(id))),clip];
}

export function clipTimeline(nodes:Map<string,Group>,selected:Clip[]) {
  if (!selected.length) return undefined;
  const duration=Math.max(...selected.map(clip=>clip.duration));
  const restore=snapshotPose(nodes,selected.flatMap(clip=>clip.ids));
  return {
    duration,restore,
    keyframes(sync:boolean) {
      return selected.flatMap(clip=>clip.tracks.map(track=>({
        part:track.part,label:clip.label,
        keys:track.steps.map(step=>({step,time:sync ? step.time/clip.duration*duration : step.time}))
      })));
    },
    sample(seconds:number,sync:boolean) {
      const time=Math.max(0,Math.min(seconds,duration));
      for (const clip of selected) {
        clip.sample(sync ? time/duration*clip.duration : Math.min(time,clip.duration));
      }
    }
  };
}

export function snapshotPose(nodes:Map<string,Group>,ids:string[]) {
  const saved=ids.map(id=>nodes.get(id)).map(node=>({node,p:node.position.clone(),q:node.quaternion.clone()}));
  return ()=>{for (const {node,p,q} of saved) { node.position.copy(p);node.quaternion.copy(q); }};
}
