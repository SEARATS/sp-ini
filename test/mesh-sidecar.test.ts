import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assignMeshMaterials, meshSidecar, moveMesh, readMeshOverrides, readMeshTags, trackSectionNames, writeMeshTags, writeExportPreference } from "../src/mesh-sidecar";
import { objExportHierarchy, planExport } from "../src/export-plan";
import { colliderType } from "../src/mesh-names";
import { meshFlagMatcher } from "../src/mesh-flags";

test("smart renames default on and only the model's opt-out is persisted", t => {
  const dir = mkdtempSync(join(tmpdir(),"sp-smart-renames-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,"unit.obj"), sidecar = meshSidecar(file);
  const roots = objExportHierarchy("o unit_flap_l\nf 1 2 3",new Map());
  const render = () => planExport("unit.obj",roots,new Set(["Mesh"]),new Map(),"",[],[],4,readMeshOverrides(file));
  writeExportPreference(file,"smartRenames",true);
  assert.equal(existsSync(sidecar),false);
  assert.match(render().text,/\[Left_Flap\]/);
  writeExportPreference(file,"smartRenames",false);
  assert.match(readFileSync(sidecar,"utf8"),/^smartRenames: false/m);
  writeMeshTags(file,"unit_flap_l",new Map([["Painted",true]]));
  assert.match(render().after,/\[unit_flap_l\]\nMesh=unit_flap_l/);
  writeExportPreference(file,"smartRenames",true);
  assert.doesNotMatch(readFileSync(sidecar,"utf8"),/smartRenames/);
  assert.match(render().after,/\[Left_Flap\]\nMesh=unit_flap_l/);
  assert.equal(readMeshTags(file).get("unit_flap_l").get("Painted"),true);
});

test("tracking records the final section ID by path and honors edits on the next export", t => {
  const dir = mkdtempSync(join(tmpdir(),"sp-rename-map-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,"unit.obj"), sidecar = meshSidecar(file);
  const roots = objExportHierarchy("o unit_flap_l\nf 1 2 3",new Map());
  const run = () => {
    const saved = readMeshOverrides(file);
    const nodes = assignMeshMaterials(roots,saved.materials,saved.sectionNames);
    return planExport("unit.obj",nodes,new Set(["Mesh"]),new Map(),"[Left_Flap]\n",[],[],4,saved);
  };
  const names = run().renames;
  assert.deepEqual([...names],[["/unit_flap_l","Left_Flap_2"]]);
  trackSectionNames(file,names);
  assert.equal(existsSync(sidecar),false);
  trackSectionNames(file,names,true);
  assert.deepEqual(readMeshOverrides(file).sectionNames,names);
  writeFileSync(sidecar,readFileSync(sidecar,"utf8").replace("Left_Flap_2","Port_Flap"));
  trackSectionNames(file,names);
  assert.match(run().after,/\[Port_Flap\]\nMesh=unit_flap_l/);
  trackSectionNames(file,new Map(),false);
  trackSectionNames(file,new Map([["/other","Other"]]));
  assert.deepEqual([...readMeshOverrides(file).sectionNames],[["/unit_flap_l","Port_Flap"]]);
  writeExportPreference(file,"smartRenames",false);
  assert.match(run().text,/\[unit_flap_l\]/);
  writeExportPreference(file,"smartRenames",true);
  assert.match(run().text,/\[Port_Flap\]/);
});

test("empty key mode persists per model and changes generated entries only", t => {
  const dir = mkdtempSync(join(tmpdir(),"sp-empty-keys-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,"unit.obj"), sidecar = meshSidecar(file);
  const roots = objExportHierarchy("o Blank\nf 1 2 3\no Painted\nf 1 2 3",new Map());
  roots[1].material = {Material:"paint.ini",MaterialTextureDiffuse:""};
  const original = "[Custom]\nMaterial=\n";
  let target = original;
  for (const mode of ["comment","direct","disabled","comment"] as const) {
    writeExportPreference(file,"emptyKeys",mode);
    const saved = readMeshOverrides(file);
    assert.equal(saved.emptyKeys,mode);
    const plan = planExport("unit.obj",roots,new Set(["Mesh"]),new Map(),target,[],[],4,saved);
    assert.ok(plan.after.startsWith(original));
    target = plan.after;
    for (const body of [plan.text,plan.after.slice(original.length)]) {
      assert.ok(body.includes("Material=paint.ini"));
      for (const key of ["Material","MaterialTextureDiffuse"]) {
        assert.equal(body.split("\n").includes(";"+key+"="),mode==="comment");
        assert.equal(body.split("\n").includes(key+"="),mode==="direct");
      }
    }
    if (mode !== "comment") assert.match(readFileSync(sidecar,"utf8"),new RegExp("emptyKeys: "+mode));
  }
  assert.doesNotMatch(readFileSync(sidecar,"utf8"),/emptyKeys/);
});

test("mesh assignments survive tag edits and regenerate only the visual material fields", t => {
  const dir = mkdtempSync(join(tmpdir(),"sp-materials-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,"ship.obj");
  writeFileSync(meshSidecar(file),"meshes:\n  Port:\n    Material: paint\n    ResourcesMaterialFolder: ships/\n    MaterialTextureDiffuse: red\n  Starboard:\n    Material: paint\n    MaterialTextureDiffuse: blue\n");
  writeMeshTags(file,"Port",new Map([["Painted",true]]));
  const parts = ["Port","Starboard","Blank","Hull_col"].map(n=>"o "+n+"\nf 1 2 3").join("\n");
  const roots = objExportHierarchy("v 0 0 0\nv 1 0 0\nv 0 1 0\n"+parts,new Map());
  const assigned = assignMeshMaterials(roots,readMeshOverrides(file).materials);
  const run = (before:string) => planExport("ship.obj",assigned,new Set(["Mesh","Collider"]),new Map(),before);
  const {text,after} = run("[Authored]\nMaterialTextureDiffuse=original");
  assert.match(text,/\[Port\][^\[]*Material=paint\nResourcesMaterialFolder=ships\/\nMaterialTextureDiffuse=red/);
  assert.match(text,/\[Starboard\][^\[]*MaterialTextureDiffuse=blue/);
  assert.match(text,/\[Blank\][^\[]*Material=\n/);
  assert.doesNotMatch(text.split("[Hull_col]")[1],/Material=/);
  assert.equal(run(after).after,after);
  assert.ok(after.includes("[Authored]\nMaterialTextureDiffuse=original"));
});

test("all model formats share exact-name tag edits while other models keep their defaults", t => {
  const dir = mkdtempSync(join(tmpdir(), "sp-ini-tags-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const files = ["fbx","OBJ","blend"].map(ext => join(dir, "ship.v2." + ext));
  const sidecar = meshSidecar(files[0]);
  assert.equal(sidecar, join(dir, "ship.v2.meshes.yaml"));
  assert.equal(readMeshTags(files[1]).size, 0);
  writeMeshTags(files[0], "Hull_col", new Map([["Collider", false], ["Painted", true]]));
  for (const file of files) {
    const tags = readMeshTags(file);
    assert.equal(colliderType(tags, "Hull_col"), false);
    assert.equal(colliderType(tags, "Other_col"), true);
    assert.deepEqual(meshFlagMatcher([], tags)("Hull_col").map(f => f.label), ["Painted"]);
  }
  writeFileSync(sidecar, "# author note\n" + readFileSync(sidecar, "utf8"));
  writeMeshTags(files[2], "Keel", new Map([["Collider", true]]));
  writeMeshTags(files[1], "Hull_col", new Map([["Painted", false], ["Damaged", false]]));
  const tags = readMeshTags(files[0]);
  assert.equal(colliderType(tags, "Keel"), true);
  assert.equal(colliderType(tags, "Hull_col", "Keel"), false);
  assert.deepEqual(meshFlagMatcher([{label:"Damaged", substrings:["Hull"]}], tags)("Hull_col"), []);
  assert.match(readFileSync(sidecar, "utf8"), /# author note/);
  moveMesh(files[0],["A","B","C"],"C",-1);
  moveMesh(files[2],["C","A","B"],"C",-1);
  assert.deepEqual(readMeshOverrides(files[1]).order,["C","A","B"]);
  assert.equal(readMeshTags(files[2]).get("Keel").get("Collider"),true);
  assert.equal(readMeshTags(join(dir, "different.obj")).size, 0);
  const bad = "meshes:\n  Keel:\n    add: Wrong\n";
  writeFileSync(sidecar, bad);
  assert.throws(() => writeMeshTags(files[2], "Keel", new Map([["Glass", true]])), /Keel.add/);
  assert.equal(readFileSync(sidecar, "utf8"), bad);
});
