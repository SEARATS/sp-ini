import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {hullPhysics,hullLift} from "../src/hull-lift";

test("steady lift ramps and halves exactly at the sea-state limit",()=>{
  const hull=hullPhysics(parse("[Physics]\nLiftFactor=1\nMaxSeaStateForPitchAndLift=4").sections[0]);
  assert.deepEqual([15,20,25,28].map(v=>hullLift(hull,v,3)),[0,.05,.1,.1]);
  assert.equal(hullLift(hull,25,4),.05);
  assert.equal(hullLift(hull,25,5),0);
  assert.equal(hullLift(hullPhysics(),25,0),0);
  const invalid=hullPhysics(parse("[Physics]\nLiftVelocityInKnots=2,1").sections[0]);
  assert.deepEqual([invalid.start,invalid.end],[5,15]);
});
