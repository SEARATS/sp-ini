import {test} from "node:test";
import assert from "node:assert/strict";
import {PerspectiveCamera,Sphere,Vector3} from "three";
import {saveOrbit} from "../src/preview-camera";

test("successive cancelled preview frames restore orbit, clipping and bounds",()=>{
  const camera=new PerspectiveCamera(42,1,.1,100);
  camera.position.set(2,8,4);
  const controls={target:new Vector3(1,3,5),maxDistance:50,update(){return true;}};
  const bounds=new Sphere(new Vector3(1,2,3),5);
  for (let i=0;i<3;i++) {
    const cancel=saveOrbit(camera,controls,bounds);
    camera.position.setScalar(22);
    controls.target.setScalar(9);
    controls.maxDistance=200;
    camera.near=1;
    camera.far=400;
    bounds.radius=200;
    cancel();
    assert.deepEqual(camera.position.toArray(),[2,8,4]);
    assert.deepEqual(controls.target.toArray(),[1,3,5]);
    assert.deepEqual([camera.near,camera.far,bounds.radius,controls.maxDistance],[.1,100,5,50]);
  }
});
