import {test} from "node:test";
import assert from "node:assert/strict";
import {extent,levels,note,sizeMismatch,worldMatrix} from "../src/preview-notes";
import type {EntityPart,EntityScene} from "../src/entity-model";

const part:EntityPart={id:"cab",name:"Cab",position:[2,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,collider:false};
test("LOD bounds follow rotated, scaled parents and tolerate simplifications",()=>{
  const world=worldMatrix({...part,parent:"root"},[{...part,id:"root",scale:[2,1,1],rotation:[0,90,0]}]);
  const bounds=(size:number)=>extent(Buffer.from(new Float32Array([0,0,0,size,1,1]).buffer).toString("base64"),world);
  assert.ok(Math.abs(bounds(2).z-4)<1e-6);
  assert.equal(sizeMismatch(bounds(2),bounds(2)),false);
  assert.equal(sizeMismatch(bounds(2),bounds(1.8)),false);
  assert.equal(sizeMismatch(bounds(2),bounds(6)),true);
  assert.deepEqual(levels(undefined,"cab"),[]);
  assert.deepEqual(levels("2","nav_lights"),[]);
  assert.deepEqual(levels("2","cab"),[1,2]);
});
test("grouped warnings retain distinct local and inherited source links",()=>{
  const scene:EntityScene={parts:[],geometry:[],textures:[],warnings:[]};
  for (const uri of ["local","base"]) note(scene,"Missing map A",part,{uri,header:"Cab",line:0});
  note(scene,"Missing map B",part);
  assert.equal(scene.notes.length,2);
  assert.deepEqual(scene.notes[0].links.map(l=>l.source.uri),["local","base"]);
});
