import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {Materials} from "../src/materials";
import {PNG} from "pngjs";
import {isMaterialPreview,isScenarioPreview} from "../src/visual-preview";

test("Visual Preview is the single entity and material editor, with Collider Fit still separate",()=>{
  const {customEditors,commands,menus}=JSON.parse(readFileSync("package.json","utf8")).contributes;
  const preview=customEditors.find(e=>e.viewType==="seapower-ini.entity");
  assert.equal(preview.displayName,"Sea Power Visual Preview");
  assert.equal(preview.priority,"option");
  assert.deepEqual(preview.selector.map(s=>s.filenamePattern).sort(),["*.[iI][nN][iI]","*.[mM][aA][tT]"]);
  assert.ok(customEditors.some(e=>e.viewType==="seapower-ini.colliderFit"));
  assert.ok(!customEditors.some(e=>/^seapower-ini\.(form|material|card|scenario)$/.test(e.viewType)));
  assert.ok(!commands.some(c=>["seapower-ini.editForm","seapower-ini.promoteFormHeader"].includes(c.command)));
  assert.ok(!menus["editor/title"].some(c=>c.command==="seapower-ini.previewUnitCard"));
});

test("channel inspection keeps masked RGB and raw alpha separate from the painted preview",()=>{
  const materials=new Materials(()=>undefined);
  const doc=parse("[Textures]\n_MainTex=test.png\n[Properties]\n_Color=Color,{*}00FF00");
  const maps=[{key:doc.entries[0]}];
  const data=Buffer.from([255,64,0,0, 93,64,4,160]);
  const samples=new Map([["_maintex",{width:2,height:1,data}]]);
  const map=materials.tiles("Test",doc,maps,samples,true,true).maps[0];
  assert.deepEqual(map.channels.map(c=>[c.name,c.min,c.max]),[
    ["Red",93,255],["Green",64,64],["Blue",0,4],["Alpha",0,160]
  ]);
  const decode=(src:string)=>PNG.sync.read(Buffer.from(src.split(",")[1],"base64")).data;
  assert.deepEqual([...decode(map.channels[0].image)],[255,255,255,255,93,93,93,255]);
  assert.deepEqual([...decode(map.channels[3].image)],[0,0,0,255,160,160,160,255]);
  assert.equal(decode(map.image)[0],0);
  assert.equal(materials.tiles("Test",doc,maps,samples).maps[0].channels,undefined);
});

test("Visual Preview routes a real mission section independently of filename and folder",()=>{
  assert.ok(isScenarioPreview("scratch.INI","\uFEFF[Mission] // description\n[Environment]"));
  assert.ok(isScenarioPreview("test.ini","[Language_en]\nName=A\n[mission]"));
  assert.ok(!isScenarioPreview("missions/notes.ini","# [Mission]\n[Models]\nName=[Mission]"));
  assert.ok(!isScenarioPreview("campaign.ini","[Mission1]\nMissionFile=first.ini"));
  assert.ok(isScenarioPreview("missions/empty.ini","[Mission]"));
  assert.ok(!isScenarioPreview("config.ini","[Mission]\n[AssetBundles]\nNumberOfAssetBundles=4"));
  assert.ok(!isScenarioPreview("unit.ini","[Models]\nMesh=body\n[Mission]\nMesh=antenna"));
  assert.ok(!isScenarioPreview("thing.mat","[Mission]"));
});

test("Visual Preview recognizes material definitions without hijacking units or missions",()=>{
  assert.ok(isMaterialPreview("Paint.MAT",""));
  assert.ok(isMaterialPreview("body.INI","\uFEFF[Shader]\r\nPath=Diffuse"));
  assert.ok(isMaterialPreview("body.ini","  [textures] // base\n_MainTex=paint.png"));
  assert.ok(isMaterialPreview("paint.ini","[Properties]\n_Color=1,0,0,1"));
  assert.ok(!isMaterialPreview("paint.ini","# [Shader]\nMaterial=paint.mat"));
  assert.ok(!isMaterialPreview("body_mat.ini","[Models]\nMaterial=paint\n[Textures]\nMesh=panel"));
  assert.ok(!isMaterialPreview("mission.ini","[Mission]\n[Properties]\n_Color=blue"));
  assert.ok(!isMaterialPreview("unit.ini","[General]\nUnitType=Ship\n[Shader]"));
});

test("both material formats preview unsaved edits without changing the cached document",async()=>{
  const catalog=new Catalog();
  const materials=new Materials(()=>parse("[Properties]\n_Glossiness=0.1"));
  const ini={uri:"file:///paint.ini",rel:"paint.ini"};
  const mat={uri:"file:///paint.mat",rel:"paint.mat"};
  const live=await materials.preview(ini,catalog,false,true,"[Properties]\n_Glossiness=0.6");
  assert.equal(live.properties[0].value,"0.6");
  assert.equal((await materials.preview(ini,catalog,false)).properties[0].value,"0.1");
  const yaml="Material:\n  m_SavedProperties:\n    m_Floats:\n      - _Glossiness: 0.7";
  assert.equal((await materials.preview(mat,catalog,false,true,yaml)).properties[0].value,"0.7");
  assert.match((await materials.preview(mat,catalog,false,true,"")).note,/text-serialized/);
});
