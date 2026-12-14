import test from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {diffusePreview} from "../src/materials";
import {meshLibraryThumbnail} from "../src/section-preview";

test("color-only materials render on kitbash thumbnails without UVs",()=>{
  const doc=parse("[Properties]\n_Color=Color,{*}f00");
  const map=diffusePreview(undefined,doc,true);
  assert.deepEqual([...map.data],[255,0,0,255]);
  const image=meshLibraryThumbnail([{positions:new Float32Array([0,0,0,1,0,0,0,1,0]),paint:{maps:[map]}}]);
  assert.ok(image.data.some((n,i)=>i%4===0 && n>150 && image.data[i+1]===0 && image.data[i+2]===0));
  assert.equal(diffusePreview(undefined,doc),undefined);
  assert.equal(diffusePreview(undefined,parse("[Properties]\n_Color=Color,invalid"),true),undefined);
});

test("per-material tints preserve shared pixels and respect shader alpha",()=>{
  const source={width:1,height:1,data:Buffer.from([200,120,60,128])};
  const paint=(shader:string,properties:string)=>[...diffusePreview(source,parse("[Shader]\nPath="+shader+"\n[Properties]\n"+properties)).data];
  assert.deepEqual(paint("Standard","_Color=Color,red"),[200,0,0,255]);
  assert.deepEqual(paint("Transparent","_BaseColor=Color,{*}80FFFF80\n_Color=Color,black"),[100,120,60,64]);
  assert.deepEqual(paint("Cutout","_Color=Color,{*}FFF4"),[200,120,60,0]);
  assert.deepEqual([...source.data],[200,120,60,128]);
});
