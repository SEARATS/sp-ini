import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { PNG } from "pngjs";
import { buildCatalog } from "../src/catalog";
import { entityAssets } from "../src/entity-assets";
import { entityResourceSources } from "../src/entity-resources";
import { parse } from "../src/ini";
import { Materials } from "../src/materials";
import { MeshFiles } from "../src/meshes";
import { StockAssets } from "../src/stock-assets";
import { exportUnitObj } from "../src/unit-obj-export";

test("relocatable OBJ retains the selected unit's materials and reports a missing override",async t=>{
  const dir = await mkdtemp(join(tmpdir(),"sp-unit-obj-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const uri = pathToFileURL(join(dir,"unit.ini")).href;
  const obj = "v 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\no Hull\nf 1/1 2/2 3/3\no Door\nf 3/3 2/2 1/1\n";
  await writeFile(join(dir,"shared.obj"),obj);
  await writeFile(join(dir,"paint.ini"),"[Textures]\n_MainTex=red.png");
  for (const [name,color] of [["red",0xff0000ff],["blue",0x0000ffff]] as const) {
    const png = new PNG({width:1,height:1}); png.data.writeUInt32BE(color);
    await writeFile(join(dir,name+".png"),PNG.sync.write(png));
  }
  const catalog = await buildCatalog([{dir,source:"Workspace"}]), stock = new StockAssets();
  t.after(()=>stock.close());
  async function exportUnit(texture:string) {
    const doc=parse("[Models]\nResourcesRoot=shared.obj\nResourcesMesh=Hull\nResourcesMaterial=paint.ini\n[Submodels]\nSubModel1=Door\n[Door]\nMesh=Door\nMaterial=paint.ini\nMaterialTextureDiffuse="+texture);
    const sources = await entityResourceSources(doc,uri,catalog);
    const scene = await entityAssets(doc,uri,catalog,new MeshFiles(),new Materials(()=>undefined),stock,{},sources,new AbortController().signal);
    return exportUnitObj(dir,"unit",scene);
  }
  const first = await exportUnit("blue");
  const moved = join(dir,"moved export");
  await rename(first.folder,moved);
  const mtl = await readFile(join(moved,"model.mtl"),"utf8");
  const colors = [];
  for (const [,name,texture] of mtl.matchAll(/^newmtl (.+)\nKd 1 1 1\nmap_Kd (.+)$/gm)) {
    const ini = parse(await readFile(join(moved,name+".ini"),"utf8"));
    assert.ok(ini.entries.some(e=>e.section.name==="Shader" && e.name==="Path" && e.value==="Marmoset/Bumped Specular IBL"));
    assert.ok(ini.entries.some(e=>e.section.name==="Textures" && e.name==="_MainTex" && e.value===texture));
  }
  for (const match of mtl.matchAll(/^map_Kd (.+)$/gm)) colors.push(PNG.sync.read(await readFile(join(moved,match[1]))).data.readUInt32BE(0));
  assert.deepEqual(colors,[0xff0000ff,0x0000ffff]);
  const model = await readFile(join(moved,"model.obj"),"utf8");
  assert.match(model,/^mtllib model.mtl$/m);
  assert.equal(new Set([...model.matchAll(/^usemtl (.+)$/gm)].map(m=>m[1])).size,2);
  const second = await exportUnit("missing");
  assert.ok(second.warnings.some(s=>s.includes("missing") && s.includes("paint.ini")));
  assert.equal(await readFile(join(dir,"shared.obj"),"utf8"),obj);
  if (process.env.SP_BPY_PYTHON) {
    execFileSync(process.env.SP_BPY_PYTHON,["-c",[
      "import bpy, os, sys",
      "bpy.ops.wm.read_factory_settings(use_empty=True)",
      "bpy.ops.wm.obj_import(filepath=sys.argv[1])",
      "objects = list(bpy.context.scene.objects)",
      "assert len(objects) == 2",
      "images = [next(n.image for n in o.active_material.node_tree.nodes if n.type == 'TEX_IMAGE') for o in objects]",
      "assert all(os.path.isfile(bpy.path.abspath(i.filepath)) for i in images)",
      "assert sorted(tuple(round(x) for x in i.pixels[:3]) for i in images) == [(0,0,1),(1,0,0)]"
    ].join("\n"),join(moved,"model.obj")],{stdio:"inherit"});
  }
});

test("OBJ exports visible parts with stable unique names and only used materials",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"sp-unit-visibility-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const long="x".repeat(80);
  const scene:import("../src/entity-model").EntityScene={
    warnings:[], textures:[], geometry:[{positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64"),uvs:""}],
    parts:["door.a","door a","door_a_2",long+"a",long+"b","hidden","child"].map((name,i)=>({
      id:String(i),name,parent:i===6?"5":undefined,visible:i!==5,materialName:name,
      collider:false,geometry:0,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]
    }))
  };
  const names=async(hidden?:Set<string>)=>{
    const {folder}=await exportUnitObj(dir,"test",scene,undefined,hidden);
    const obj=await readFile(join(folder,"model.obj"),"utf8");
    const mtl=await readFile(join(folder,"model.mtl"),"utf8");
    assert.equal(mtl.match(/^newmtl /gm)?.length,obj.match(/^o /gm)?.length);
    return [...obj.matchAll(/^o (.+)$/gm)].map(m=>m[1]);
  };
  assert.deepEqual(await names(),["door_a","door_a_3","door_a_2",long,long.slice(2)+"_2"]);
  assert.deepEqual(await names(new Set(["0","1","2","3","4"])),["hidden","child"]);
  assert.deepEqual(await names(new Set(["0","1","2","3","4","5"])),["child"]);
  await assert.rejects(names(new Set(scene.parts.map(p=>p.id))),/no resolved visual meshes/);
});
