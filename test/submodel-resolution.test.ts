import test from "node:test";
import assert from "node:assert/strict";
import {TextDocument} from "vscode-languageserver-textdocument";
import {Catalog} from "../src/catalog";
import {diagnostics} from "../src/features";
import {diagnosticFixes} from "../src/diagnostic-fixes";
import {parse} from "../src/ini";
import {entityParts} from "../src/entity-model";
import {entityAssets} from "../src/entity-assets";
import {MeshFiles} from "../src/meshes";
import {StockAssets} from "../src/stock-assets";
import {meshDiagnostics} from "../src/mesh-diagnostics";

const uri="file:///land_units/test.ini", catalog=new Catalog(), meshes=new MeshFiles();
const native="ground objects/wp_b-13_shore_gun/wp_b-13_shore_gun", correct="ground objects/wp_radars/wp_radars_trailers";
const text=["[Models]","ResourcesFolder=ground objects/wp_b-13_shore_gun/","ResourcesRoot=wp_b-13_shore_gun","ResourcesMesh=Dummy",
  "[Submodels]","Truck=Truck","[Truck]","ResourcesMeshFolder=ground objects/wp_car_ural/ ; donor folder",
  "RootMesh=wp_car_ural","Mesh=wp_ural"].join("\r\n");

async function geometry(source:string,stock:StockAssets) {
  const scene=await entityAssets(parse(source),uri,catalog,meshes,undefined,stock,{},{
    groups:new Map(),choices:[],blender:undefined,needsBlender:false
  },new AbortController().signal,undefined,undefined,{id:"truck",roles:new Map([["truck","selected"]])});
  return scene.parts.find(p=>p.id==="truck")?.geometry;
}

test("unresolved packed mesh stays invisible and its two-field fix uses the real owning prefab",async()=>{
  const requests:string[]=[];
  const stock={read:async(kind,name,scope)=>{
    if (kind==="MeshOwners") return [correct];
    if (kind==="MeshExists") return scope===correct;
    if (kind==="MeshGeometry") {
      requests.push(scope);
      if (scope===correct) return {positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64"),uvs:Buffer.alloc(24).toString("base64")};
    }
  }} as StockAssets;
  assert.equal(await geometry(text,stock),undefined);
  assert.deepEqual(requests,[native,"ground objects/wp_car_ural/wp_car_ural"]);
  const doc=parse(text), document=TextDocument.create(uri,"ini",1,text);
  const [issue]=await meshDiagnostics(doc,catalog,meshes,stock);
  assert.equal(issue.code,"missing-prefab-mesh");
  const [fix]=diagnosticFixes(document,doc,catalog,issue,false);
  const fixed=TextDocument.applyEdits(document,fix.edit.changes[uri]);
  assert.ok(fixed.includes("ResourcesMeshFolder=ground objects/wp_radars/ ; donor folder\r\nRootMesh=wp_radars_trailers\r\nMesh=wp_ural"));
  assert.equal(await geometry(fixed,stock),0);
  assert.deepEqual(await meshDiagnostics(parse(fixed),catalog,meshes,stock),[]);
  assert.deepEqual(await meshDiagnostics(parse(text+" ; sp-ini-ignore missing-prefab-mesh"),catalog,meshes,stock),[]);
});

test("primary mesh takes precedence over a valid alternate",async()=>{
  const requested=[];
  const stock={read:async(kind,name,scope)=>{
    requested.push(scope);
    return {positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64"),uvs:Buffer.alloc(24).toString("base64")};
  }} as StockAssets;
  assert.equal(await geometry(text,stock),0);
  assert.deepEqual(requested,[native]);
});

test("INI and kitbash assemblies retain packed scale and respect local INI overrides",async()=>{
  const source=["[Models]","ResourcesFolder=aircraft/","ResourcesRoot=test","ResourcesMesh=Body",
    "[Submodels]","A=Canopy","B=Antenna","C=Cover",
    "[Canopy]","Mesh=Glass","[Antenna]","Parent=Canopy","Mesh=Stem",
    "ResourcesMeshFolder=shared/","RootMesh=extras","[Cover]","Parent=Canopy","Mesh=Glass","Scale=2,3,4"].join("\n");
  const stock={directory:"game",read:async(kind,name,scope)=>{
    const names=scope==="aircraft/test" ? ["Body","Glass"] : ["Stem"];
    if (kind==="MeshHierarchy") return names.map(path=>({path,scale:path==="Glass" ? [0.125,0.125,0.125] : path==="Stem" ? [0.25,0.25,0.25] : [1,1,1]}));
    if (kind==="MeshGeometry" && names.includes(name)) return {positions:"",uvs:""};
  }} as StockAssets;
  for (const mode of [undefined,"kitbash"] as const) {
    const scene=await entityAssets(parse(source),uri,catalog,meshes,undefined,stock,{},{
      groups:new Map(),choices:[],blender:undefined,needsBlender:false
    },new AbortController().signal,undefined,undefined,mode);
    assert.deepEqual(scene.parts.map(p=>p.scale),[[1,1,1],[0.125,0.125,0.125],[2,2,2],[2,3,4]]);
  }
});

test("moving the registration fixes preview parenting and keeps INI sections and annotations intact",()=>{
  const source=["[Models]","ResourcesMesh=Dummy","[Submodels]","A=Base_Plate ; plate",
    "B=Base_rotator ; pivot","[Base_rotator]","Position=0,0,0.02","[Base_Plate]","Parent=Base_rotator","Position=0,0.011,0.015"].join("\r\n");
  const doc=parse(source), parent=(ini:typeof doc)=>entityParts(ini,new Set()).find(d=>d.part.id==="base_plate").part.parent;
  assert.equal(parent(doc),"models");
  const document=TextDocument.create(uri,"ini",1,source);
  const issues=(ini:typeof doc)=>diagnostics(ini,catalog,uri).filter(d=>d.code==="submodel-parent-order");
  const [issue]=issues(doc);
  assert.equal(issue.range.start.line,8);
  const [fix]=diagnosticFixes(document,doc,catalog,issue,false);
  const fixed=TextDocument.applyEdits(document,fix.edit.changes[uri]);
  assert.equal(fixed,source.replace("A=Base_Plate ; plate\r\nB=Base_rotator ; pivot","B=Base_rotator ; pivot\r\nA=Base_Plate ; plate"));
  assert.equal(parent(parse(fixed)),"base_rotator");
  assert.deepEqual(issues(parse(fixed)),[]);
});
