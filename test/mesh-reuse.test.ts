import assert from "node:assert/strict";
import test from "node:test";
import {Group,Vector3} from "three";
import {TextDocument} from "vscode-languageserver-textdocument";
import {Catalog} from "../src/catalog";
import {checkIni} from "../src/analysis";
import {defaultMissingEntries} from "../src/missing-entries";
import {parse} from "../src/ini";
import {MeshFiles,parseObj} from "../src/meshes";
import {entityParts} from "../src/entity-model";
import {transform} from "../src/entity-viewer";
import {meshReuse} from "../src/mesh-reuse";
import {reuseActions,reuseDiagnostics} from "../src/mesh-reuse-actions";
import type {StockAssets} from "../src/stock-assets";

const uri="file:///vessels/example.ini";
const ini=["[Models]","ResourcesRoot=test.obj","ResourcesMesh=Main","[Submodels]","SubModel1=One","SubModel2=Two",
  "[One]","Mesh=PanelA","[Two]","  Mesh = PanelB  // retain me","Material=custom"].join("\r\n");
const points=[[0,0,0],[1,0,0],[0,1,0],[0,0,1],[1,1,1]];
const moved=points.map(([x,y,z])=>[7+4*z,2+3*y,-1-2*x]);
function object(name:string,vertices=points) {
  return ["o "+name,...vertices.map(v=>"v "+v.join(" ")),"usemtl paint","f -5 -4 -3","f -4 -2 -3","f -3 -2 -1"].join("\n")+"\n";
}
const model=(vertices=points)=>object("PanelA")+object("PanelB",vertices);
async function check(text=ini,obj=model(),stock?:StockAssets) {
  const doc=parse(text),document=TextDocument.create(uri,"seapower-ini",17,text);
  const catalog=new Catalog();
  catalog.assets.set("test.obj",[{file:{uri:"file:///test.obj",full:"test.obj",source:"Workspace"}}]);
  const analysis=await meshReuse(doc,catalog,new MeshFiles(()=>({version:1,getText:()=>obj})),stock);
  const issues=reuseDiagnostics(uri,doc,analysis);
  const actions=reuseActions(document,doc,analysis,new Set(issues.map(i=>i.range.start.line)),true);
  function apply(title:string) {
    const change=actions.find(a=>a.title.startsWith(title))?.edit.documentChanges[0];
    assert.ok(change && "edits" in change,JSON.stringify(issues));
    assert.equal(change.textDocument.version,17);
    return TextDocument.applyEdits(document,change.edits);
  }
  return {issues,actions,apply,analysis};
}

// Independently reparse the edited INI and use the real viewer's mirrored
// transform convention, including parent rotation and nonuniform scale.
function world(text:string,obj:string,id="two") {
  const parts=entityParts(parse(text),new Set());
  const nodes=new Map<string,Group>();
  for (const {part} of parts) {
    const node=new Group();
    transform(node,part.position,part.rotation);
    node.scale.fromArray(part.scale);
    nodes.get(part.parent)?.add(node);
    nodes.set(part.id,node);
  }
  const mesh=parts.find(p=>p.part.id===id).mesh.value;
  const geometry=parseObj(obj,"game"),object=geometry.objects.find(o=>o.name===mesh);
  return object.faces.flatMap(f=>f.indices.map(i=>{
    const v=new Vector3().fromArray(geometry.vertices[i]);
    if (!text.includes("CORRECT_OBJ_ORIENTATION")) v.x*=-1;
    return nodes.get(id).localToWorld(v);
  }));
}
for (const flag of ["",", CORRECT_OBJ_ORIENTATION"]) test("compensates position, rotation and scale through a transformed parent "+flag,async ()=>{
  const input=ini.replace("test.obj","test.obj"+flag).replace("[One]","[One]\r\nRotation=12,45,17\r\nScale=1,2,1.5")
    +"\r\nParent=One\r\nPosition=2,-3,5 ; keep\r\nRotation=15,27,-22\r\nScale=1.2,0.9,3";
  const obj=model(moved);
  const {apply,analysis}=await check(input,obj);
  assert.equal(analysis.findings[0]?.group.reason,"Compensated transform");
  const result=apply("Reuse");
  assert.ok(result.includes("  Mesh = PanelA  // retain me\r\nMaterial=custom"));
  assert.ok(result.includes(" ; keep\r\n"));
  assert.doesNotMatch(result,/(?<!\r)\n/);
  const before=world(input,obj),after=world(result,obj);
  before.forEach((v,i)=>assert.ok(v.distanceTo(after[i])<0.00001));
  assert.equal((await check(result,obj)).analysis.findings.length,0);
});

test("static analysis reports duplicate meshes without opening a preview",async()=>{
  const catalog=new Catalog();
  catalog.assets.set("test.obj",[{file:{uri:"file:///test.obj",full:"test.obj",source:"Workspace"}}]);
  const meshes=new MeshFiles(()=>({version:1,getText:()=>model()}));
  const issues=await checkIni(parse(ini),uri,{checked:catalog,full:catalog,excludes:()=>false},defaultMissingEntries,meshes);
  const duplicate=issues.find(d=>d.code==="duplicate-mesh");
  assert.equal(duplicate?.range.start.line,9);
  assert.equal(duplicate?.relatedInformation[0].location.range.start.line,7);
});

test("inserts missing fields once and keeps a planar part in place",async ()=>{
  const plane=points.map(([x,y])=>[x,y,0]);
  const obj=object("PanelA",plane)+object("PanelB",plane.map(([x,y])=>[4,3+2*y,2*x]));
  const result=(await check(ini,obj)).apply("Reuse");
  for (const key of ["Position","Rotation","Scale"]) assert.equal(result.split(key+"=").length,2);
  const after=world(result,obj);
  world(ini,obj).forEach((v,i)=>assert.ok(v.distanceTo(after[i])<0.00001));
});

test("bulk edit chooses the most used name, preserves materials and allows suppression",async ()=>{
  const text=ini.replace("[One]","Submodel3=Three\r\nSubmodel4=Four\r\n[One]")+
    "\r\n[Three]\r\nMesh=PanelC\r\n[Four]\r\nMesh=PanelB";
  const obj=model()+object("PanelC",moved);
  const {analysis,apply}=await check(text,obj);
  assert.deepEqual([analysis.summary.before,analysis.summary.after,analysis.summary.saved],[3,1,6]);
  const result=apply("Normalize all");
  assert.equal(result.match(/Mesh\s*=\s*PanelB/g).length,4);
  assert.ok(result.includes("Material=custom"));
  assert.equal((await check(apply("Ignore duplicate"),obj)).issues.length,0);
  const again=await check(result,obj);
  assert.equal(again.analysis.findings.length,0);
  assert.equal(again.analysis.unused.length,2);
});

test("withholds edits for UV, normal, winding, material, dependency and LOD differences",async ()=>{
  const changed=object("PanelB");
  for (const other of [changed.replace("paint","other"),changed.replace("f -5 -4 -3","f -4 -5 -3"),
    changed.replace("f -5","vt 0 1\nf -5/1"),changed.replace("f -5","vn 0 0 1\nf -5//1"),
    changed+object("PanelB_lod1"),changed+object("PanelA_d"),object("PanelB",points.map(([x,y,z])=>[-x,y,z]))]) {
    const {actions}=await check(ini,object("PanelA")+other);
    assert.ok(!actions.some(a=>a.title.startsWith("Reuse")),other);
  }
  for (const extra of ["\n[Attachment]\nParent=Two","\nSpin=1","\nScale=1,0,1","\nPosition=,2,3","\nMesh=PanelB"]) {
    const {actions}=await check(ini+extra,model(moved));
    assert.ok(!actions.some(a=>a.title.startsWith("Reuse")),extra);
  }
});

test("near duplicates, shear and float precision loss are advisory only",async ()=>{
  const rotated=points.map(([x,y,z])=>[(x-y)/Math.SQRT2,(x+y)/Math.SQRT2,z]);
  for (const [text,obj] of [[ini,model([...points.slice(0,4),[1,1,1.0001]])],
    [ini+"\nScale=2,1,1",model(rotated)],[ini+"\nPosition=100000000,0,0",model(moved)]]) {
    const {issues,actions}=await check(text,obj);
    assert.equal(issues[0]?.severity,4);
    assert.ok(!actions.some(a=>a.title.startsWith("Reuse")));
  }
});

test("packed reuse requires the reader's exact signature and never requests geometry",async ()=>{
  for (const exact of ["same","different",undefined]) {
    const stock={directory:"game",read:async(kind,name,scope)=>{
      assert.equal(kind,"MeshReuse");
      assert.equal(scope,"packed");
      assert.deepEqual(JSON.parse(name),["PanelA","PanelB"]);
      return {PanelA:{topology:"mesh",exact:"same",triangles:12},PanelB:{topology:"mesh",exact,triangles:12}};
    }} as unknown as StockAssets;
    const {actions}=await check(ini.replace("test.obj","packed"),"",stock);
    assert.equal(actions.some(a=>a.title.startsWith("Reuse")),exact==="same");
  }
});
