import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rename,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {PNG} from "pngjs";
import {buildCatalog} from "../src/catalog";
import {expandEntityIni} from "../src/entity-model";
import {entityResourceSources} from "../src/entity-resources";
import {Materials} from "../src/materials";
import {MeshFiles} from "../src/meshes";
import {unitObjPlan} from "../src/unit-obj-plan";
import {exportUnitObj} from "../src/unit-obj-export";

test("moved OBJ bundles retain unit-specific paint, submodel overrides and original indices",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"sp-bundle-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const source="mtllib original.mtl\no Body\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl original\nf 1 2 3\ng Stripe\nf -3 -1 -2\ng Body\nf 3 2 1";
  await writeFile(join(dir,"body.obj"),source);
  for(const color of ["red","blue"]) {
    const image=new PNG({width:1,height:1});
    image.data.set(color==="red"?[255,0,0,255]:[0,0,255,255]);
    await writeFile(join(dir,color+".png"),PNG.sync.write(image));
    await writeFile(join(dir,color+".ini"),"[Textures]\n_MainTex="+color+".png\n[Properties]\n_Gloss=0.5");
  }
  const catalog=await buildCatalog([{dir,source:"Workspace"}]),materials=new Materials(()=>undefined),meshes=new MeshFiles();
  async function prepare(color:string,other:string){
    const uri=pathToFileURL(join(dir,color+"-ship.ini")).href;
    const doc=expandEntityIni("[Models]\nResourcesRoot=body.obj\nResourcesMesh=Body\nResourcesMaterial="+color+".ini\n"+
      "[Submodels]\nSubModel1=Deck\n[Deck]\nMesh=Stripe\nMaterial="+color+".ini\nMaterialTextureDiffuse="+other+".png",uri);
    return unitObjPlan(doc,uri,catalog,meshes,materials,{},await entityResourceSources(doc,uri,catalog));
  }
  for(const [color,other] of [["red","blue"],["blue","red"]]) {
    const plan=await prepare(color,other);
    const bundle=await exportUnitObj(plan,dir);
    const moved=join(dir,color+" unit");
    await rename(bundle.folder,moved);
    const obj=await readFile(join(moved,"1_body.obj"),"utf8"),mtl=await readFile(join(moved,"1_body.mtl"),"utf8");
    assert.match(obj,/^mtllib 1_body\.mtl/);
    assert.doesNotMatch(obj,/original/);
    assert.ok(obj.includes("usemtl m2_"+color+"\nf -3 -1 -2\ng Body\nusemtl m1_"+color));
    assert.ok(bundle.notes.some(n=>n.includes("_Gloss")));
    assert.deepEqual([...mtl.matchAll(/map_Kd (.+)/g)].map(m=>m[1]),["base_1.png","base_2.png"]);
    for(const [i,image] of [color,other].entries())
      assert.deepEqual(await readFile(join(moved,"base_"+(i+1)+".png")),await readFile(join(dir,image+".png")));
  }
  const plan=await prepare("blue","red");
  await rm(join(dir,"red.png"));
  const bundle=await exportUnitObj(plan,dir);
  assert.match(bundle.notes.join("\n"),/Stripe.*blue.ini.*red.png/);
  assert.equal(bundle.textures,1);
  assert.equal(await readFile(join(dir,"body.obj"),"utf8"),source);
});
