import assert from "node:assert/strict";
import {test} from "node:test";
import {ThumbnailTimings,type ThumbnailUpdate} from "../src/thumbnail-progress";

test("thumbnail progress learns per-surface cost separately from rendering and ignores image cache hits",()=>{
  let now=0;
  const history=new ThumbnailTimings(()=>now);
  const events:ThumbnailUpdate[]=[];
  const start=(paint:boolean)=>history.start("body",paint,event=>events.push(event));
  const geometry=start(false);
  geometry.work(0,4);
  now+=800;
  geometry.work(4,4);
  geometry.render();
  now+=40;
  geometry.finish();
  assert.equal(events.at(-1).stage,"Rendering");
  assert.ok(events.at(-1).fraction<1);
  now+=5000; // Queue time belongs to neither pass.
  const materials=start(true);
  materials.work(0,4);
  now+=400;
  materials.work(4,4);
  materials.render();
  now+=20;
  materials.finish();
  assert.equal(events.at(-1).fraction,1);
  const before=events.length;
  start(false).finish();
  assert.equal(events.length,before);
  const repeated=start(false);
  repeated.work(0,4);
  assert.equal(events.at(-1).unitMs,200);
  now+=400;
  repeated.work(2,4);
  assert.equal(events.at(-1).fraction,400/1260);
  assert.equal(events.at(-1).unitFraction,200/1260);
  history.start("mesh",false,e=>events.push(e)).work(0,1);
  assert.equal(events.at(-1).unitMs,undefined);
});

test("frequent progress notifications are coalesced without losing completion",()=>{
  const events:ThumbnailUpdate[]=[];
  const progress=new ThumbnailTimings(()=>0).start("assembly",true,e=>events.push(e));
  for (let i=0;i<=100;i++) progress.work(i,100);
  progress.render();
  progress.finish();
  assert.deepEqual(events.map(e=>[e.stage,e.done]),[
    ["Materials",0],["Materials",100],["Rendering",0],["Rendering",1]
  ]);
});
