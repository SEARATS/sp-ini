import {test} from "node:test";
import assert from "node:assert/strict";
import {BoxGeometry} from "three";
import {measureSilhouette} from "../src/silhouette";
import type {EntityPart,EntityScene} from "../src/entity-model";

test("silhouettes count overlapping meshes once and use the assembled rest pose",()=>{
  const geometry=new BoxGeometry(2,3,5).toNonIndexed();
  const positions=Buffer.from(geometry.getAttribute("position").array.buffer).toString("base64");
  const hull:EntityPart={id:"models",name:"Hull",meshName:"Hull",visible:true,collider:false,
    position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],geometry:0};
  const part={...hull,id:"child",parent:"models"};
  const scene:EntityScene={parts:[hull,part,{...part,id:"hull_coll",collider:true,scale:[10,10,10]}],
    geometry:[{positions,uvs:""}],textures:[],warnings:[]};
  function check(width:number,height:number,length:number) {
    const result=measureSilhouette(scene);
    for (const [key,area] of Object.entries({frontalarea:width*height,sidearea:length*height,bottomarea:width*length})) {
      const expected=area*67.200066**2;
      assert.ok(Math.abs(Number(result?.[key])/expected-1)<0.01,key);
    }
  }
  check(2,3,5);
  part.position=[2,0,0];
  check(4,3,5);
  hull.rotation=[0,90,0];
  check(5,3,4);
  part.geometry=undefined;
  assert.equal(measureSilhouette(scene),undefined);
});
