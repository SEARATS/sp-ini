import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { PNG } from "pngjs";
import { buildCatalog } from "../src/catalog";
import { entityAssets, reusePreviewAsset } from "../src/entity-assets";
import { entityResourceSources } from "../src/entity-resources";
import { expandEntityIni, localColliderParts, type EntityChunk } from "../src/entity-model";
import {EntityStream} from "../src/entity-stream";
import {LoadingManager,Mesh,Vector3} from "three";
import {previewLayer} from "../src/preview-display";
import { parse } from "../src/ini";
import { Materials } from "../src/materials";
import { StockAssets } from "../src/stock-assets";
import { MeshFiles } from "../src/meshes";
import { PreviewCache } from "../src/preview-cache";

test("primitive colliders draw before assets with parent transforms and independent lifetimes",()=>{
  const text="[Models]\nMesh=Body\n[Submodels]\nSubModel1=Deck\n[Deck]\nPosition=0,2,0\n"+
    "[Colliders]\nCollider1=Box1\nCollider2=Ball\nCollider3=Hull\n[Box1]\nParent=Deck\nPosition=0,1,0\n"+
    "[Ball]\nCollider=Sphere\n[Hull]\nCollider=Mesh1";
  assert.equal(localColliderParts("#!copy base.ini\n"+text),undefined);
  const parts=localColliderParts(text);
  const stream=new EntityStream(parts,true,new LoadingManager());
  const settings={meshes:true,colliders:true,meshWireframe:false,colliderWireframe:true};
  assert.equal(stream.showPrimitives(settings,new Set(["ball"])),1);
  assert.equal(stream.buffers.length,0);
  const shapes:Mesh[]=[];
  stream.group.traverse(o=>{if (o instanceof Mesh) shapes.push(o);});
  assert.deepEqual(shapes.map(m=>m.geometry.type),["BoxGeometry","OctahedronGeometry"]);
  assert.equal(shapes[0].getWorldPosition(new Vector3()).y,3);
  assert.ok(shapes.every(m=>m.layers.isEnabled(previewLayer.collider)));
  let released=0;
  for (const mesh of shapes) mesh.geometry.addEventListener("dispose",()=>released++);
  stream.dispose(true);
  assert.equal(released,2);
  const refresh=new EntityStream(parts,false,new LoadingManager());
  assert.equal(refresh.showPrimitives(settings,new Set()),0);
});

test("streamed collider geometry follows the base mesh without reordering scene parts",async t=>{
  const root=await mkdtemp(join(tmpdir(),"sp-stream-order-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const uri=pathToFileURL(join(root,"unit.ini")).href;
  const doc=parse("[Models]\nResourcesRoot=body.obj\nResourcesMesh=Body\n[Submodels]\nSubModel1=Door\n[Door]\nMesh=Door\n"+
    "[Colliders]\nCollider1=Shape\nCollider2=Box1\n[Shape]\nCollider=Frame\n[Box1]\nCollider=Box");
  await writeFile(join(root,"body.obj"),"o Body\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\no Door\nf 1 2 3\no Frame\nf 1 2 3");
  const catalog=await buildCatalog([{dir:root,source:"Workspace"}]);
  const sources=await entityResourceSources(doc,uri,catalog);
  const order:string[]=[];
  const scene=await entityAssets(doc,uri,catalog,new MeshFiles(),new Materials(()=>undefined),undefined,{},sources,
    new AbortController().signal,async chunk=>{order.push(chunk.kind==="parts"?chunk.kind:chunk.part);});
  assert.deepEqual(order,["parts","models","shape","door"]);
  assert.deepEqual(scene.parts.map(p=>p.id),["models","door","shape","box1"]);
});

test("scenario previews keep the painted model and omit hidden geometry, colliders and overlays",async t=>{
  const root=await mkdtemp(join(tmpdir(),"sp-scenario-unit-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const uri=pathToFileURL(join(root,"ship.ini")).href;
  const doc=parse("[Models]\nResourcesRoot=body.obj\nResourcesMesh=Body\nResourcesMaterial=hull.ini\n"+
    "[Submodels]\nSubModel1=Door\n[Door]\nMesh=Door\nIsVisible=False\n[Colliders]\nCollider1=Shape\n[Shape]\nCollider=Frame");
  await writeFile(join(root,"body.obj"),"o Body\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\no Door\nf 3 2 1\no Frame\nf 2 3 1");
  await writeFile(join(root,"hull.ini"),"[Shader]\nPath=Diffuse");
  const paint=new PNG({width:1,height:1});
  paint.data.set([200,100,50,255]);
  await writeFile(join(root,"paint.png"),PNG.sync.write(paint));
  const catalog=await buildCatalog([{dir:root,source:"Workspace"}]);
  const sources=await entityResourceSources(doc,uri,catalog);
  const selected=parse("[Variant2]\nLiveryTexture=paint.png").sections[0];
  const scene=await entityAssets(doc,uri,catalog,new MeshFiles(),new Materials(()=>undefined),undefined,{selected},sources,
    new AbortController().signal,undefined,undefined,"scenario");
  assert.deepEqual(scene.parts.map(p=>p.id),["models","door"]);
  assert.equal(scene.parts[1].geometry,undefined);
  assert.equal(scene.geometry.length,1);
  assert.equal(scene.parts[0].texture,0);
  assert.deepEqual(PNG.sync.read(Buffer.from(scene.textures[0].png,"base64")).data,paint.data);
  assert.equal(scene.objects,undefined);
});

test("explicit cutout liveries keep their alpha test without warning about transparency",async t=>{
  const root=await mkdtemp(join(tmpdir(),"sp-livery-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const uri=pathToFileURL(join(root,"unit.ini")).href;
  const doc=parse("[Models]\nResourcesRoot=body.obj\nResourcesMesh=Body\nResourcesMaterial=hull.ini");
  await writeFile(join(root,"body.obj"),"o Body\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3");
  await writeFile(join(root,"hull.ini"),"[Shader]\nPath=Marmoset/Transparent/Cutout/Diffuse IBL");
  const bitmap=new PNG({width:1,height:1});
  bitmap.data.set([200,100,50,64]);
  await writeFile(join(root,"paint.png"),PNG.sync.write(bitmap));
  const catalog=await buildCatalog([{dir:root,source:"Workspace"}]);
  const sources=await entityResourceSources(doc,uri,catalog);
  const selected=parse("[Variant1]\nLiveryTexture=paint.png").sections[0];
  const scene=await entityAssets(doc,uri,catalog,new MeshFiles(),new Materials(()=>undefined),undefined,{selected},sources,new AbortController().signal);
  assert.equal(scene.textures[0].alpha,"cutout");
  assert.deepEqual(scene.notes ?? [],[]);
  assert.deepEqual(scene.warnings,[]);
});

test("preview checks separate shared material overrides and only inspect LODs on demand",async t=>{
  const root=await mkdtemp(join(tmpdir(),"sp-notes-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const uri=pathToFileURL(join(root,"test.ini")).href;
  const text=["[Models]","ResourcesRoot=body.obj","ResourcesMesh=Body","LODLevels=1",
    "ResourcesMaterial=solid.ini","[Submodels]","A=Left","B=Right",
    "[Left]","Mesh=Window","Material=glass.ini","MaterialTextureDiffuse=missing.png",
    "[Right]","Mesh=Window","Material=glass.ini","MaterialTextureDiffuse=clear.png"].join("\n");
  const doc=expandEntityIni(text,uri);
  await writeFile(join(root,"body.obj"),"o Body\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\no Body_lod1\nf 3 2 1\no Window\nf 1 2 3");
  await writeFile(join(root,"solid.ini"),"[Shader]\nPath=Unlit/Color");
  await writeFile(join(root,"glass.ini"),"[Properties]\n_Color=Color,{*}FFFFFF");
  const image=new PNG({width:1,height:1});
  image.data.fill(255);
  await writeFile(join(root,"clear.png"),PNG.sync.write(image));
  const catalog=await buildCatalog([{dir:root,source:"Workspace"}]);
  const sources=await entityResourceSources(doc,uri,catalog);
  const render=(check:boolean)=>entityAssets(doc,uri,catalog,new MeshFiles(),new Materials(()=>undefined),
    new StockAssets(),{},sources,new AbortController().signal,undefined,undefined,undefined,undefined,check);
  const scene=await render(false);
  assert.equal(scene.notes.length,1);
  assert.match(scene.notes[0].message,/missing.png.*glass.ini/);
  assert.deepEqual(scene.notes[0].links.map(l=>l.source.property.name),["MaterialTextureDiffuse"]);
  assert.equal(scene.notes[0].links[0].name,"Left");
  const checked=await render(true);
  const lod=checked.notes.filter(n=>n.message.includes("LOD"));
  assert.equal(lod.length,1);
  assert.match(lod[0].message,/Window_lod1/);
  assert.deepEqual(lod[0].links.map(l=>l.name),["Left","Right"]);
});

test("a slow texture lets later meshes through; reloads reuse unchanged assets", {timeout:8000}, async t=>{
  const root=await mkdtemp(join(tmpdir(),"sp-preview-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const uri=pathToFileURL(join(root,"unit.ini")).href;
  const doc=parse("[Models]\nResourcesRoot=ship.obj\nResourcesMesh=Hull\nResourcesMaterial=hull.ini\n[Submodels]\nSubModel1=Mount\n[Mount]\nMesh=Mount");
  const model="o Hull\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\no Mount\nf 3 2 1";
  const obj=join(root,"ship.obj"), png=join(root,"hull.png");
  await writeFile(obj,model);
  await writeFile(join(root,"hull.ini"),"[Textures]\n_MainTex=hull.png");
  const bitmap=new PNG({width:1,height:1});
  const color=async(r:number)=>{bitmap.data.set([r,25,0,255]);await writeFile(png,PNG.sync.write(bitmap));};
  await color(100);
  const catalog=await buildCatalog([{dir:root,source:"Workspace"}]);
  const sources=await entityResourceSources(doc,uri,catalog);
  let release:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const watched=new Set<string>(), known=new Set<string>();
  async function render(wait=false) {
    const meshes=new MeshFiles(), cache=meshes.previewCache=new PreviewCache(join(root,"cache"));
    const material=new Materials(()=>undefined).forPreview(uri=>watched.add(uri),cache);
    const texture=material.texture.bind(material), model=meshes.model.bind(meshes);
    let parses=0;
    material.texture=async(file,max)=>{if (wait) await gate;return texture(file,max);};
    meshes.model=async(file,blend)=>{parses++;return model(file,blend);};
    const chunks:EntityChunk[]=[];
    const scene=await entityAssets(doc,uri,catalog,meshes,material,undefined,{},sources,new AbortController().signal,async chunk=>{
      chunks.push(reusePreviewAsset(chunk,known));
      if (chunk.kind==="geometry" && chunk.part==="mount") release();
    },uri=>watched.add(uri));
    // Finish deferred verification before reopening or removing this cache.
    await cache.resources.verify();
    return {parses,chunks,scene};
  }
  const first=await render(true);
  assert.equal(first.parses,1);
  assert.deepEqual(first.chunks.map(c=>c.kind),["parts","geometry","geometry","texture"]);
  for (const c of first.chunks) if (c.kind!=="parts") known.add(c.digest);
  assert.deepEqual([...watched].map(u=>u.split("/").pop()).sort(),["hull.ini","hull.png","ship.obj"]);
  const warm=await render();
  assert.equal(warm.parses,0);
  assert.deepEqual(warm.scene,first.scene);
  assert.ok(warm.chunks.every(c=>c.kind==="parts" || !c.data));
  await color(200);
  const changed=await render();
  assert.equal(changed.parses,0);
  assert.deepEqual(changed.chunks.filter(c=>c.kind!=="parts" && c.data).map(c=>c.kind),["texture"]);
  await writeFile(obj,model.replace("v 1","v 2"));
  assert.equal((await render()).parses,1);
});

test("entity materials apply solid colors and tint diffuse overrides independently",async t=>{
  const root=await mkdtemp(join(tmpdir(),"sp-color-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const uri=pathToFileURL(join(root,"unit.ini")).href;
  const doc=parse("[Models]\nResourcesRoot=ship.obj\nResourcesMesh=Hull\nResourcesMaterial=hull.ini\n[Submodels]\nSubModel1=Cabin\n[Cabin]\nMesh=Cabin\nMaterial=paint.ini\nMaterialTextureDiffuse=panel.png");
  await writeFile(join(root,"ship.obj"),"o Hull\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\no Cabin\nf 3 2 1");
  await writeFile(join(root,"hull.ini"),"[Properties]\n_Color=Color,{*}708090");
  await writeFile(join(root,"paint.ini"),"[Properties]\n_Color=Color,{*}80FF00");
  const bitmap=new PNG({width:1,height:1});
  bitmap.data.set([200,100,50,255]);
  await writeFile(join(root,"panel.png"),PNG.sync.write(bitmap));
  const catalog=await buildCatalog([{dir:root,source:"Workspace"}]);
  const sources=await entityResourceSources(doc,uri,catalog);
  const scene=await entityAssets(doc,uri,catalog,new MeshFiles(),new Materials(()=>undefined),undefined,{},sources,new AbortController().signal);
  const colors=scene.parts.map(part=>[...PNG.sync.read(Buffer.from(scene.textures[part.texture].png,"base64")).data]);
  assert.deepEqual(colors,[[112,128,144,255],[100,100,0,255]]);
});

test("a tinted INI resolves a packed texture by resource path on reload",async t=>{
  const root=await mkdtemp(join(tmpdir(),"sp-tint-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const uri=pathToFileURL(join(root,"unit.ini")).href;
  const doc=parse("[Models]\nResourcesRoot=ship.obj\nResourcesMesh=Hull\nResourcesMaterial=tint.ini");
  await writeFile(join(root,"ship.obj"),"o Hull\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3");
  await writeFile(join(root,"tint.ini"),"[Textures]\n_MainTex=ships/paint\n[Properties]\n_Color=Color,{*}00FF00");
  const catalog=await buildCatalog([{dir:root,source:"Workspace"}]);
  const sources=await entityResourceSources(doc,uri,catalog);
  const stock=new StockAssets(),bitmap=new PNG({width:1,height:1});
  bitmap.data.set([200,100,50,255]);
  stock.read=async(kind,name,scope):Promise<any>=>{
    assert.deepEqual([kind,name,scope],["ResourceTexture","paint","ships/paint"]);
    return {name,png:PNG.sync.write(bitmap).toString("base64")};
  };
  const meshes=new MeshFiles();
  for(const separate of [false,true]){
    const materials=new Materials(()=>undefined,stock).forPreview(()=>{},meshes.previewCache,separate);
    const scene=await entityAssets(doc,uri,catalog,meshes,materials,stock,{},sources,new AbortController().signal);
    assert.equal(scene.parts[0].paint?.color,separate ? "#00ff00" : undefined);
    const pixels=PNG.sync.read(Buffer.from(scene.textures[0].png,"base64")).data;
    assert.deepEqual([...pixels],separate ? [200,100,50,255] : [0,100,0,255]);
  }
});
