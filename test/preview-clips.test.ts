import {test} from "node:test";
import assert from "node:assert/strict";
import {Group} from "three";
import {Catalog} from "../src/catalog";
import {Materials} from "../src/materials";
import {parse} from "../src/ini";
import {elevatorTravel} from "../src/elevator-travel";
import {entityParts,type EntityScene} from "../src/entity-model";
import {clipTime,clipTimeline,previewClips,snapshotPose,toggleClip} from "../src/preview-clips";

test("loop the shared timeline without losing overshoot or wrapping a one-shot",()=>{
  assert.equal(clipTime(15,15,true),0);
  assert.equal(clipTime(46.25,15,true),1.25);
  assert.equal(clipTime(15.1,15,false),15);
  assert.equal(clipTime(1,0,true),0);
});

test("registered aircraft animations scrub together and gear doors remain separately selectable",async()=>{
  const models=["Canopy","Wing","Flap","Slat","Gear","Gear_Door"];
  const doc=parse(["[Models]","Mesh=Plane","[Animations]","AnimationFile_1=Flight","[Submodels]",
    ...models.map((m,i)=>`SubModel${i+1}=${m}`),...models.map(m=>`[${m}]\nMesh=${m}`)].join("\n"));
  const lib=parse(["[Animations]","NumberOfAnimations=4","Animation1=Canopy_Extend","Animation2=Wings_Fold",
    "Animation3=Flaps_Landing","Animation4=Gear_Extend",
    "[Canopy_Extend]","Sequence1_Model=Canopy","Sequence1=Move",
    "[Wings_Fold]","Sequence1_Model=Wing","Sequence1=Move",
    "[Flaps_Landing]","NumberOfSequencesToPlay=2","Sequence1_Model=Flap","Sequence1=Move","Sequence2_Model=Slat","Sequence2=Slide",
    "[Gear_Extend]","NumberOfSequencesToPlay=2","Sequence1_Model=Gear","Sequence1=Move","Sequence2_Model=Gear_Door","Sequence2=Move",
    "[Move]","NumberOfSteps=2","Time1=0","Time2=4","RotationX2=90",
    "[Slide]","NumberOfSteps=2","Time1=0","Time2=2","PositionY2=1"].join("\n"));
  const catalog=new Catalog(),warnings=new Set<string>(),aircraft:EntityScene["aircraftClips"]=[];
  catalog.add({rel:"animations/Flight.ini",uri:"file:///animations/Flight.ini",source:"Workspace"},lib);
  const parts=entityParts(doc,warnings).map(d=>d.part);
  await elevatorTravel(doc,parts,catalog,new Materials(()=>lib),warnings,aircraft);
  assert.deepEqual([...warnings],[]);
  const nodes=new Map(parts.map(p=>[p.id,new Group()]));
  const clips=previewClips([],nodes,aircraft);
  assert.deepEqual(clips.map(c=>c.label),["Canopy · Extend","Wings · Fold","Flaps · Landing","Landing gear · Extend","Gear doors · Extend"]);
  const timeline=clipTimeline(nodes,clips);
  timeline.sample(2,false);
  for (const id of ["canopy","wing","flap","gear","gear_door"]) assert.ok(Math.abs(nodes.get(id).rotation.x-Math.PI/4)<1e-6);
  assert.equal(nodes.get("slat").position.y,1);
  timeline.restore();
  assert.equal(nodes.get("slat").position.y,0);
});
import type {ElevatorPose} from "../src/entity-model";

test("scrub elevator and shared doors, then restore the previous pose",()=>{
  const parent=new Group(), child=new Group();
  parent.add(child);
  parent.position.y=8;
  child.position.y=1;
  const nodes=new Map([["platform",parent],["panel",child]]);
  const steps:ElevatorPose[]=[0,2].map(time=>({time,position:[0,time,0],rotation:[0,0,0],linear:true}));
  const lift={name:"Ramp",part:"platform",raise:steps,lower:[],doors:{id:"Gate",open:[{part:"panel",steps}],close:[]}};
  const clips=previewClips([lift,{...lift,raise:[]}],nodes);
  assert.equal(clips.length,2);
  for (const clip of clips) {
    const reset=snapshotPose(nodes,clip.ids);
    for (const time of [0,1,2]) {
      clip.sample(time);
      assert.equal(nodes.get(clip.ids[0]).position.y,time);
    }
    reset();
    assert.equal(parent.position.y,8);
    assert.equal(child.position.y,1);
  }
  assert.deepEqual(previewClips([],nodes),[]);
});

test("shared timeline holds shorter clips or scales by progress and restores both local poses",()=>{
  const platform=new Group(),door=new Group();
  platform.add(door);
  platform.position.y=8;
  door.position.y=9;
  door.rotation.x=0.5;
  const rotation=door.quaternion.clone();
  const nodes=new Map([["platform",platform],["door",door]]);
  const steps=(end:number):ElevatorPose[]=>[0,end].map(time=>({time,position:[0,time,0],rotation:[0,0,0],linear:true}));
  const clips=previewClips([{name:"Lift",part:"platform",raise:steps(4),lower:[],
    doors:{id:"Gate",open:[{part:"door",steps:steps(2)}],close:[]}}],nodes);
  const timeline=clipTimeline(nodes,clips);
  assert.equal(timeline.duration,4);
  assert.deepEqual(timeline.keyframes(false).map(row=>row.keys.map(k=>k.time)),[[0,4],[0,2]]);
  assert.deepEqual(timeline.keyframes(true).map(row=>row.keys.map(k=>k.time)),[[0,4],[0,4]]);
  const positions=()=>[platform.position.y,door.position.y];
  timeline.sample(3,false);
  assert.deepEqual(positions(),[3,2]);
  timeline.sample(1,false);
  assert.deepEqual(positions(),[1,1]);
  timeline.sample(1,true);
  assert.deepEqual(positions(),[1,0.5]);
  timeline.sample(4,true);
  assert.deepEqual(positions(),[4,2]);
  timeline.restore();
  assert.deepEqual(positions(),[8,9]);
  assert.ok(rotation.equals(door.quaternion));
  assert.equal(clipTimeline(nodes,[]),undefined);
});

test("selecting a conflicting track replaces its whole clip and keeps unrelated clips",()=>{
  const clip=(...ids:string[])=>({label:ids.join(),ids,duration:1,tracks:[],sample:()=>{}});
  const doors=clip("left","right"),lift=clip("platform"),close=clip("right");
  const selected=toggleClip([doors,lift],close,true);
  assert.deepEqual(selected,[lift,close]);
  assert.deepEqual(toggleClip(selected,close,false),[lift]);
});
