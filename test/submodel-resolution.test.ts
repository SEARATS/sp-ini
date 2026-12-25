import test from "node:test";
import {DiagnosticSeverity} from "vscode-languageserver/node";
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
  const stock={read:async(kind,_name,scope)=>{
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
  const stock={read:async(_kind,_name,scope)=>{
    requested.push(scope);
    return {positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64"),uvs:Buffer.alloc(24).toString("base64")};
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
  await put(1,"donors/Kit.obj",triangle("Door").replace("o Door","g Door").replace("v 0 0 0","v 3 0 0"));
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
  const duplicate=source.replace("Hull.obj","Older.obj").replace("ResourcesMesh=Hull","ResourcesMesh=Dummy")
    .replace("Mesh=Door ; hinge","Mesh=Door ; hinge\nResourcesMeshFolder=donors/\nRootMesh=Kit.obj");
  const collision=await diagnose(duplicate);
  assert.deepEqual(collision.map(d=>d.code),["shadowed-obj-mesh"]);
  assert.match(collision[0].message,/Older.obj.*Kit.obj/);
  assert.deepEqual(await diagnose(duplicate.replace("; hinge","; sp-ini-ignore shadowed-obj-mesh")),[]);
  assert.deepEqual(await diagnose(duplicate.replace("donors/","ships/").replace("Kit.obj","Older.obj")),[]);
  await put(0,"ships/Older.obj",triangle("Renamed"));
  assert.deepEqual(await diagnose(duplicate),[]);
  assert.deepEqual((await diagnose(source))[0].data.owners,["donors/Kit.obj"]);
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

test("a detached kitbash mount gets a hint only when both moving meshes are known",()=>{
  const source=["[WeaponSystem1]","Mount=BASE","IsMountRotatable=True","ContainerBase=Box",
    "[Submodels]","SubModel1=Base","SubModel2=Box","[Base]","Mesh=mount","RootMesh=donor","ResourcesMeshFolder=ships/",
    "[Box]","Mesh=launcher","RootMesh=donor","ResourcesMeshFolder=ships/","Parent=RootObject"].join("\n");
  const hints=(text:string,folder="vessels")=>diagnostics(parse(text),catalog,"file:///"+folder+"/ship.ini")
    .filter(d=>d.code==="detached-mount");
  const [hint]=hints(source);
  assert.equal(hint.severity,DiagnosticSeverity.Hint);
  assert.match(hint.message,/Parent=Base/);
  assert.deepEqual(hint.range,{start:{line:15,character:7},end:{line:15,character:17}});
  const radar=source.replace("WeaponSystem","SensorSystem").replace("IsMountRotatable=True","Type=Radar").replace("ContainerBase","Radar");
  assert.equal(hints(radar).length,1);
  for (const [from,to] of [["RootObject","Base"],["RootObject","Helper"],["True","False"],["RootMesh=donor","RootMesh=other"],
    ["SubModel2=Box",""],["Mesh=launcher","Mesh=Dummy"],["ContainerBase=Box","ContainerBase=Base"],
    ["ContainerBase=Box","ContainerBase=Box\nContainerBaseParent=Mount"]])
    assert.equal(hints(source.replace(from,to)).length,0,to);
  assert.equal(hints(source,"aircraft").length,0);
});
