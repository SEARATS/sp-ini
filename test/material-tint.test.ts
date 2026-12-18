import {materialSlot,paintedMaterial,stockPaint,stockTemplate} from "../src/material-paint";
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

test("library cards use the original isometric heading without lifting dark paint",()=>{
  const map={width:1,height:1,data:Buffer.from([64,64,64,255])};
  // A horizontal square seen along the X/Z diagonal has a symmetric diamond footprint.
  const positions=new Float32Array([0,0,0,1,0,0,1,0,1, 0,0,0,1,0,1,0,0,1]);
  const {data,width,height}=meshLibraryThumbnail([{positions,paint:{maps:[map]}}],2);
  assert.deepEqual([width,height],[476,308]);
  let top=height,bottom=0,left=width,right=0,peak=0;
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const i=4*(y*width+x);
    if (!data[i+3]) continue;
    peak=Math.max(peak,data[i]);
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  assert.ok(peak>0 && peak<=64);
  const elevation=.85/Math.hypot(1,.85,1);
  assert.ok(Math.abs((bottom-top)/(right-left)-elevation)<.01);
});

test("per-material tints preserve shared pixels and respect shader alpha",()=>{
  const source={width:1,height:1,data:Buffer.from([200,120,60,128])};
  const paint=(shader:string,properties:string)=>[...diffusePreview(source,parse("[Shader]\nPath="+shader+"\n[Properties]\n"+properties)).data];
  assert.deepEqual(paint("Standard","_Color=Color,red"),[200,0,0,255]);
  assert.deepEqual(paint("Transparent","_BaseColor=Color,{*}80FFFF80\n_Color=Color,black"),[100,120,60,64]);
  assert.deepEqual(paint("Cutout","_Color=Color,{*}FFF4"),[200,120,60,0]);
  assert.deepEqual([...source.data],[200,120,60,128]);
});

test("applying RGB preserves texture paths, alpha, comments and line endings",()=>{
  const source="[Properties]\r\n_BaseColor=Color,{*}FF000080 ; keep\r\n_Color=Color,red\r\n[Textures]\r\n_MainTex=ribs.png\r\n";
  assert.equal(paintedMaterial(source,"#0044ff"),source.replace("FF000080","0044FF80"));
  assert.match(paintedMaterial("[Shader]\nPath=Standard","#123456"),/\[Properties\]\n_Color=Color,\{\*\}123456/);
  assert.throws(()=>paintedMaterial(source,"red"));
  assert.throws(()=>paintedMaterial("[Properties]\n_Color=Color,red\n_Color=Color,blue","#000000"));
});

test("paint selects the explicit root or part material and its local folder",()=>{
  const text="[Models]\nResourcesMaterial=base.ini\nResourcesMaterialFolder=body\n[Cab]\nMaterial=cab.ini\nResourcesMaterialFolder=trim";
  const root=materialSlot(text,{uri:"",line:0,header:"Models"});
  const cab=materialSlot(text,{uri:"",line:3,header:"Cab"});
  assert.deepEqual([root.entry.value,root.folder,cab.entry.value,cab.folder],["base.ini","body","cab.ini","trim"]);
  assert.throws(()=>materialSlot(text+"\nMaterial=other.ini",{uri:"",line:3,header:"Cab"}));
});

test("live tint preserves all three source channels for later recoloring",()=>{
  const source={width:1,height:1,data:Buffer.from([200,120,60,128])};
  const map=diffusePreview(source,parse("[Properties]\n_Color=Color,red"),true,true);
  assert.equal(map.tint,"#ff0000");
  assert.deepEqual([...map.data],[200,120,60,255]);
  assert.equal(source.data[3],128);
});

test("vanilla painting writes only a tint, shader and verified texture paths",()=>{
  const shader="Marmoset/Self-Illumin/Bumped Specular IBL";
  const references={_MainTex:"aircraft/jet/body",_BumpMap:"aircraft/jet/nm",_SpecTex:"aircraft/jet/spec",_Illum:"aircraft/jet/em"};
  const material={shader,references,maps:{_MainTex:{png:"private pixels"}},floats:{_SpecInt:2}};
  const text=paintedMaterial(stockTemplate(stockPaint(material)),"#cc1234");
  assert.deepEqual(text.trim().split("\n").filter(Boolean),["[Shader]","Path="+shader,"[Textures]",
    "_MainTex=aircraft/jet/body","_BumpMap=aircraft/jet/nm","_SpecTex=aircraft/jet/spec","_Illum=aircraft/jet/em",
    "[Properties]","_Color=Color,{*}CC1234"]);
  assert.equal(stockPaint({shader}),undefined);
  assert.equal(stockPaint({shader:"unknown",references}),undefined);
  for(const path of ["../body","body\n[Other]","/absolute","foo;bar",""]) {
    assert.equal(stockPaint({shader,references:{_MainTex:path}}),undefined);
  }
});
