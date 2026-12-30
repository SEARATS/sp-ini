import assert from "node:assert/strict";
import test from "node:test";
import { exportRoot, exportCategories, exportRows, objExportHierarchy, planExport } from "../src/export-plan";
import { assignPaths, rebindExport, type ModelNode } from "../src/hierarchy";
import manifest from "../package.json";
import { meshFlagSetting } from "../src/mesh-flags";
import { modelTags } from "../src/model-tags";
import { orderHierarchy } from "../src/mesh-order";
import type { FlightBinding } from "../src/flight-surfaces";
import { field,parse } from "../src/ini";

const all = new Set(exportCategories);
const flags = manifest.contributes.configuration.properties[meshFlagSetting].default;
const node = (name: string, mesh: string, x: number, children: ModelNode[] = []): ModelNode =>
  ({id:name, name, mesh, path:"", position:[x,0,0], children});

test("flight controls resolve the exported section and leave other aircraft meshes alone",()=>{
  const nodes=assignPaths(["a4_aileron_l","a4_aileron_r","stabilator","flap_l","wing"].map(name=>node(name,name,0)));
  const flightControls:FlightBinding[]=[
    {surface:"Aileron",path:nodes[0].path,min:30,max:-30,side:"Left",axis:"X",base:0},
    {surface:"Elevator",path:nodes[2].path},
    {surface:"Aileron",path:nodes[1].path,side:"Right"}
  ];
  const run=(original?:string)=>planExport("a4.obj",nodes,all,new Map(),original,[],[],undefined,{flightControls});
  const {text}=run();
  const doc=parse(text),section=(name:string)=>doc.sections.find(s=>s.name===name);
  const controls=section("FlightControls");
  assert.equal(field(controls,"numberofailerons").value,"2");
  assert.equal(field(controls,"numberofelevators").value,"1");
  for(const [i,key] of ["aileron1","aileron2","elevator1"].entries()) {
    const name=field(controls,key+"_model").value;
    assert.equal(field(section(name),"mesh").value,nodes[i].mesh);
  }
  assert.match(text,/Aileron1_Model=Left_Aileron\nAileron1_RotationAxis=X\nAileron1_Side=Left\nAileron1_MinAngle=30\nAileron1_MaxAngle=-30\nAileron1_BaseAngle=0/);
  assert.ok(section("Left_Flap")&&section("wing"));
  assert.equal(controls.keys.filter(k=>k.name.endsWith("_Model")).length,3);
  const target=run("[Aircraft]\r\n").after;
  assert.equal(run(target).after,target);
  assert.throws(()=>run(target+"\r\nAileron2_BaseAngle=7\r\n"),/already has/);
  assert.throws(()=>run("[FlightControls]\nNumberOfAilerons=1"),/already has/);
  flightControls[2].path=nodes[0].path;
  assert.throws(()=>run(),/already assigned/);
  flightControls[2].path=nodes[1].path;
  flightControls[2].axis="X\nExtra=True";
  assert.throws(()=>run(),/Check the flight control/);
});

test("regeneration keeps donor identity and preserves divider-like mesh names",()=>{
  const roots=objExportHierarchy("o -fin\no -fin",new Map());
  const plan=planExport("a/demo.obj",roots,all,new Map(),"");
  assert.match(plan.note,/Repeated OBJ/);
  assert.match(plan.after,/\[Part_-fin\]\nMesh=-fin/);
  assert.equal(planExport("a/demo.obj",roots,all,new Map(),plan.after).after,plan.after);
  const legacy=planExport("demo.obj",roots,all,new Map(),"").after;
  assert.equal(rebindExport(legacy,"a/demo.obj",exportRoot),plan.after);
  assert.equal(rebindExport(plan.after,"b/demo.obj",exportRoot),undefined);
  assert.throws(()=>planExport("b/demo.obj",objExportHierarchy("o Deck",new Map()),all,new Map(),plan.after));
});

test("stock-style section IDs retain exact FBX mesh references and parent links", () => {
  for (const [unit,parent,child,section,subsection] of [
    ["usn_f-14a","left_wing","left_flaps","Left_Wing","Left_Flap"],
    ["usaf_f-5e","nose_gear","aileron_l","Nose_Gear","Left_Aileron"]
  ]) {
    const part = unit+"_"+parent, nested = unit+"_"+child;
    const roots = assignPaths([node(part,"Geometry",0,[node(nested,"Geometry.001",0)])]);
    const plan = planExport(unit+".fbx",roots,all,new Map(),"[General]\n");
    for (const text of [plan.text,plan.after]) {
      assert.ok(text.includes("SubModel1="+section+"\nSubModel2="+subsection));
      assert.ok(text.includes("["+section+"]\nMesh="+part+"\nParent=VisibleParent"));
      assert.ok(text.includes("["+subsection+"]\nMesh="+nested+"\nParent="+section));
    }
    assert.equal(planExport(unit+".fbx",roots,all,new Map(),plan.after).after,plan.after);
  }
});

test("derived names respect authored sections, other objects and legacy target IDs", () => {
  const roots = assignPaths([node("unit_flap_l","unit_flap_l",0,[node("Attached","Attached",0)]),
    node("Left_Flap","Left_Flap",0)]);
  const run = (target:string) => planExport("unit.obj",roots,all,new Map(),target).after;
  const result = run("[Left_Flap_2]\nCustom=1");
  assert.ok(result.includes("[Left_Flap_3]\nMesh=unit_flap_l"));
  assert.ok(result.includes("[Attached]\nMesh=Attached\nParent=Left_Flap_3"));
  assert.equal(run(result),result);
  const legacy = result.replaceAll("Left_Flap_3","unit_flap_l") + "\n[Animations]\nObject=unit_flap_l";
  assert.equal(run(legacy).match(/\[unit_flap_l\]/g)?.length,1);
  assert.ok(run(legacy).includes("Parent=unit_flap_l"));
});

test("the plan includes all roots and reclassification happens before category filtering", () => {
  const roots = assignPaths([node("Frame","",1,[node("Hull","hull_mesh",2), node("Keel_col","keel",3)]), node("Deck","deck",4)]);
  assert.deepEqual(exportRows(roots).map(r => r.category), ["Helper","Mesh","Collider","Mesh"]);
  const preview = planExport("ship.fbx", roots, all, new Map());
  assert.equal(preview.count, 4);
  assert.match(preview.text, /\[Frame\]\nMesh=Dummy/);
  const roles = new Map([["/Frame/Hull","Collider" as const]]);
  const selected = planExport("ship.fbx",roots,new Set(["Collider"]),roles);
  assert.equal(selected.count, 2);
  assert.match(selected.text, /\[Hull\]\nCollider=Hull\nParent=VisibleParent\nPosition=3,0,0/);
  assert.doesNotMatch(selected.text, /\[Submodels\]|\[Frame\]/);
  assert.equal(planExport("ship.fbx", roots, new Set(),roles).text, "");
  const existing = "[Submodels]\nNumberOfSubmodels=0\nSubModel1=Reserve\n";
  assert.ok(planExport("ship.fbx",roots,new Set(["Collider"]),roles,existing).after.startsWith(existing));
});

test("OBJ and repeat exports keep distinct section names, real mesh references and existing INI entries", () => {
  const tags = new Map([["A", new Map([["Collider",true]])]]);
  const roots = objExportHierarchy("o A\ng A_0\no A\no A_2\n", tags);
  const existing = "[General]\nName=Demo\n[Colliders]\nNumberOfMeshColliders=1\nMeshCollider1=Old\n";
  const plan = planExport("demo.obj",roots,all,new Map(),existing);
  assert.equal(plan.count,3);
  assert.match(plan.after,/MeshCollider1=Old/);
  assert.match(plan.after,/NumberOfMeshColliders=3/);
  assert.match(plan.text,/\[A_3\]\nCollider=A\n/);
  assert.equal(planExport("demo.obj",roots,all,new Map(),plan.after).after,plan.after);
  assert.deepEqual(objExportHierarchy("g A B\ng A\n",tags).map(n=>n.name),["A","B"]);
});

test("tagged variants generate model settings and collider sections without visible duplicate meshes", () => {
  const tags = new Map([["Frame",new Map([["Collider",true]])], ["Hull_col",new Map([["Collider",false]])]]);
  const roots = objExportHierarchy("o Hull\no Hull_lod1\no Hull_lod2\no Hull_d\no Hull_d1\no Hull_d2\no Frame\no Hull_col",tags);
  const rows = exportRows(roots,tags,flags);
  assert.deepEqual(rows.map(r => r.category),["Mesh","LOD","LOD","Damaged","Damaged","Damaged","Collider","Mesh"]);
  const roles = new Map(rows.map(r => [r.path,r.category]));
  const plan = planExport("ship.obj",roots,all,roles,undefined,[1,2.5]);
  assert.match(plan.text,/LODLevels=2\nLOD1Distance=1\nLOD2Distance=2.5/);
  assert.match(plan.text,/DamageModel1=Hull_d1\nDamageModel2=Hull_d2\nNumberOfDamageModels=2/);
  assert.doesNotMatch(plan.text,/Mesh=Hull_(?:lod|d)/);
  const colliders = planExport("ship.obj",roots,new Set(["Collider"]),roles);
  assert.match(colliders.text,/NumberOfMeshColliders=1\nMeshCollider1=Frame/);
  assert.doesNotMatch(colliders.text,/\[Models\]|\[Submodels\]/);
  const target = "[Models]\r\nNumberOfDamageModels=1\r\nDamageModel1=Previous\r\n";
  const merge = (original:string) => planExport("ship.obj",roots,all,roles,original,[1,2.5]).after;
  assert.match(merge(target),/DamageModel3=Hull_d2/);
  assert.equal(merge(merge(target)),merge(target));
  assert.throws(() => planExport("ship.obj",roots,all,roles,undefined,[2,1]),/increase/);
});

test("main hull, damage and collision roles honor names, triangle counts, shared tags and sibling order", () => {
  const names = ["deck","ship","ship_d","ship_coll_hull","ship_coll_hull_1","fittings"];
  const roots = assignPaths(names.map((name,i) => ({...node(name,"Geometry." + i,0),triangles:[20,60,200,30,12,100][i]})));
  const saved = new Map<string,Map<string,boolean>>();
  const classify = (filename:string) => exportRows(roots,modelTags(roots,filename,saved,flags),flags);
  const rows = classify("ship.fbx");
  assert.deepEqual(rows.map(r=>r.category),["Mesh","Primary mesh","Primary damage mesh","Hull collider","Collider","Mesh"]);
  const roles = new Map(rows.map(r=>[r.path,r.category]));
  const output = planExport("ship.fbx",orderHierarchy(roots,["fittings","ship_coll_hull_1","deck"]),all,roles).text;
  assert.match(output,/ResourcesMesh=ship\nResourcesDamagedMesh=ship_d\nResourcesMeshHullCollider=ship_coll_hull/);
  assert.match(output,/SubModel1=fittings\nSubModel2=deck/);
  assert.match(output,/MeshCollider1=ship_coll_hull_1\nMeshCollider2=ship_coll_hull/);
  assert.doesNotMatch(output,/SubModel\d+=ship\b|Geometry\./);
  saved.set("ship",new Map([["Primary mesh",false]]));
  assert.equal(classify("other.fbx").find(r=>r.category==="Primary mesh")?.name,"fittings");
  saved.set("deck",new Map([["Primary mesh",true]]));
  assert.equal(classify("ship.fbx").find(r=>r.category==="Primary mesh")?.name,"deck");
});
