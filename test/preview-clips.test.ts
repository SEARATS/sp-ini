import {test} from "node:test";
import assert from "node:assert/strict";
import {Group} from "three";
import {previewClips,snapshotPose} from "../src/preview-clips";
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
