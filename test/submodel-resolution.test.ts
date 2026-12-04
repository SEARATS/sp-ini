import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {TextDocument} from "vscode-languageserver-textdocument";
import {buildCatalog,Catalog} from "../src/catalog";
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
    if (kind==="Mesh") {
      requests.push(scope);
      if (scope===correct) return {obj:"o wp_ural\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3"};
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
    return {obj:"o wp_ural\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3"};
  }} as StockAssets;
  assert.equal(await geometry(text,stock),0);
  assert.deepEqual(requested,[native]);
});

test("missing loose mesh offers each loadable donor in the checked roots and fixes only the submodel",async t=>{
  const base=await mkdtemp(join(tmpdir(),"sp-ini-mesh-donors-"));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const roots=["Workspace","Import","Disabled"].map(source=>({source,dir:join(base,source)}));
  const triangle=(name:string)=>"o "+name+"\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3";
  async function put(i:number,file:string,body:string) {
    await mkdir(join(roots[i].dir,file,".."),{recursive:true});
    await writeFile(join(roots[i].dir,file),body);
  }
  await put(0,"ships/Hull.obj",triangle("Hull"));
  await put(0,"ships/Older.obj",triangle("Door"));
  await put(0,"ships/Empty.obj","o Door\ng different\n"+triangle("door"));
  await put(1,"donors/Kit.obj",triangle("Door").replace("o Door","g Door"));
  await put(1,"ships/Hull.obj",triangle("Door"));
  await put(2,"other/Excluded.obj",triangle("Door"));
  const checked=new Catalog(), models=new MeshFiles();
  await buildCatalog(roots,undefined,{index:checked,excludes:file=>file.startsWith(roots[2].dir)});
  const source="[Models]\r\nResourcesFolder=ships/\r\nResourcesRoot=Hull.obj\r\nResourcesMesh=Hull\r\n"+
    "[Submodels]\r\nSubmodel1=Hatch\r\n[Hatch]\r\nMesh=Door ; hinge\r\nMaterial=hatch";
  // A lower-priority Hull.obj containing Door must not hide the error or be offered as a fix.
  const diagnose=(s:string)=>meshDiagnostics(parse(s),checked,models);
  const [issue]=await diagnose(source);
  assert.deepEqual(issue.data.owners,["ships/Older.obj","donors/Kit.obj"]);
  assert.match(issue.message,/Found in ships\/Older.obj, donors\/Kit.obj\./);
  const document=TextDocument.create(uri,"ini",1,source);
  const fixes=diagnosticFixes(document,parse(source),checked,issue,false);
  assert.equal(fixes.length,2);
  for (const [i,fix] of fixes.entries()) {
    assert.equal(fix.isPreferred,false);
    const owner=issue.data.owners[i], slash=owner.lastIndexOf("/")+1;
    const fixed=TextDocument.applyEdits(document,fix.edit.changes[uri]);
    assert.equal(fixed,source.replace("Mesh=Door","ResourcesMeshFolder="+owner.slice(0,slash)+"\r\nRootMesh="+owner.slice(slash)+"\r\nMesh=Door"));
    assert.deepEqual(await diagnose(fixed),[]);
  }
  await put(0,"ships/Older.obj",triangle("Renamed"));
  assert.deepEqual((await diagnose(source))[0].data.owners,["donors/Kit.obj"]);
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
