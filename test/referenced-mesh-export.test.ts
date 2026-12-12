import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir,mkdtemp,readdir,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {test} from "node:test";
import {promisify} from "node:util";
import {findBlender} from "../src/blend-export";
import {exportReferencedMeshes,referencedMeshNames} from "../src/referenced-mesh-export";

test("collects visual, damage, LOD and collider meshes from INI references", ()=>{
  const names=referencedMeshNames(`[Models]
ResourcesMesh=Hull
LODLevels=1
ResourcesMeshHullCollider=Hull_Collision
[Sub]
Mesh=Dummy
[Colliders]
MeshCollider1=Collision
Collider1=Bounds
[Collision]
Collider=Shape
[Bounds]
Collider=Box
[Engine]
DamagedMesh=broken
#!repeat side=port|starboard
[Shaft_{side}]
Mesh=Shaft_{side}
#!end`);
  assert.deepEqual(names,new Set(["Hull","Hull_lod1","Hull_Collision","Shape","broken","broken_lod1","Shaft_port","Shaft_port_lod1","Shaft_starboard","Shaft_starboard_lod1"]));
  assert.ok(referencedMeshNames("[Part]\nMesh=Hull\n#!repeat x=1").has("Hull"));
});

test("Blender exports only referenced objects with materials and world placement",async t=>{
  const blender=await findBlender().catch(()=>undefined);
  if (process.env.SP_REQUIRE_BLENDER==="1") assert.ok(blender,"Blender is required for this integration job");
  if (!blender) return t.skip("Blender is unavailable");
  const dir=await mkdtemp(join(tmpdir(),"sp-ini-mesh-test-"));
  const source=join(dir,"source.blend"), out=join(dir,"out");
  const run=promisify(execFile);
  const script=resolve("src/export_referenced_meshes.py");
  try {
    await mkdir(out);
    await writeFile(join(dir,"surface.png"),"texture path fixture");
    await run(blender,["-b","--factory-startup","--python-exit-code","1","--python-expr",`import bpy, sys
root=bpy.data.objects["Cube"]
root.name="Unrequested"
root.location.x=4
for name in ["Wheel","Hub"]:
    bpy.ops.mesh.primitive_cube_add()
    obj=bpy.context.object
    obj.name=name
    obj.parent=root
    obj.location.x=3
    mat=bpy.data.materials.new(name+"Mat")
    obj.data.materials.append(mat)
    mat.use_nodes=True
    tex=mat.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image=bpy.data.images.load(sys.argv[-1].replace("source.blend","surface.png"),check_existing=True)
    mat.node_tree.links.new(tex.outputs["Color"], mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"])
    if name=="Hub":
        obj.parent=bpy.data.objects["Wheel"]
bpy.ops.wm.save_as_mainfile(filepath=sys.argv[-1])`,"--",source]);
    const original=await readFile(source);
    for (const format of ["blend","obj"] as const) {
      await exportReferencedMeshes(blender,source,join(out,"combined."+format),format,new Set(["wheel","Hub","Unknown"]),script);
    }
    assert.deepEqual((await readdir(out)).sort(),["combined.blend","combined.mtl","combined.obj"]);
    const obj=await readFile(join(out,"combined.obj"),"utf8");
    assert.deepEqual([...obj.matchAll(/^o ([^\r\n]+)/gm)].map(m=>m[1]).sort(),["Hub","Wheel"]);
    assert.match(obj,/^usemtl WheelMat\s*$/m);
    const xs=[...obj.matchAll(/^v ([-.\d]+)/gm)].map(m=>Number(m[1]));
    assert.ok(Math.abs(Math.min(...xs)-6*0.6881)<0.0001);
    const mtl=await readFile(join(out,"combined.mtl"),"utf8");
    assert.match(mtl,/map_Kd .*surface\.png/i);
    await run(blender,["-b",join(out,"combined.blend"),"--python-exit-code","1","--python-expr",`import bpy,os,sys
objects=bpy.context.scene.objects
assert sorted(o.name for o in objects)==["Hub","Wheel"]
assert objects["Wheel"].matrix_world.translation.x==7
assert objects["Hub"].parent==objects["Wheel"] and objects["Hub"].matrix_world.translation.x==10
assert "WheelMat" in objects["Wheel"].data.materials, list(objects["Wheel"].data.materials)
image=bpy.data.images.get("surface.png")
assert os.path.samefile(bpy.path.abspath(image.filepath),sys.argv[-1]), image.filepath`,"--",join(dir,"surface.png")]);
    await assert.rejects(exportReferencedMeshes(blender,source,source,"blend",new Set(["Hub"]),script),/different file/);
    await assert.rejects(exportReferencedMeshes(blender,source,join(out,"combined.obj"),"obj",new Set(["Absent"]),script),/No mesh names/);
    assert.equal(await readFile(join(out,"combined.obj"),"utf8"),obj);
    assert.equal(await readFile(join(out,"combined.mtl"),"utf8"),mtl);
    assert.deepEqual(await readFile(source),original);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
