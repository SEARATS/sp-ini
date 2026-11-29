import assert from "node:assert/strict";
import {test} from "node:test";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {propertyDetails,sectionDetails} from "../src/ini-hover";
import {sectionImage} from "../src/section-preview";
import type {EntityPart,EntityScene} from "../src/entity-model";

test("camera fields show world units on keys and values, including without a vanilla index",async()=>{
  const keys=["DefaultCameraDistance","MinCameraDistanceForeAft","MinCameraDistanceBroadside","CameraPivotHeight"];
  const doc=parse("[General]\n"+keys.map(k=>k+"=0.25").join("\n"));
  for (const entry of doc.entries) assert.match((await propertyDetails(doc,"file:///mod/vessels/test.ini",entry,new Catalog())).contents.value,/\buu\b/);
});

test("collider hover lists missing definitions and renders only collider geometry",()=>{
  const doc=parse("[Colliders]\nCollider1=Bow\nMeshCollider1=HullCol\nCollider2=Absent\n[Bow]\nCollider=Sphere\n[HullCol]\nCollider=HullMesh");
  const list=sectionDetails(doc,doc.sections[0]);
  for (const text of ["3 listed","Bow","Sphere","HullCol","HullMesh","Absent","missing section"]) assert.ok(list.includes(text));
  const base:EntityPart={id:"models",name:"Hull",collider:false,visible:true,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]};
  const collider:EntityPart={...base,id:"bow",name:"Bow",parent:"models",collider:true,primitive:"box"};
  const scene:EntityScene={parts:[base,collider],geometry:[],textures:[],warnings:[]};
  const image=sectionImage(scene,"colliders");
  assert.match(image,/data:image/);
  base.primitive="sphere";
  assert.equal(sectionImage(scene,"colliders"),image);
  assert.equal(sectionImage({...scene,parts:[base]},"colliders"),undefined);
});
