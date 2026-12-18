import test, {type TestContext} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readdir,readFile,rm,writeFile,appendFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {decode,encode} from "blurhash";
import {decodePreview,previewPixels} from "../src/preview-blur";
import {PNG} from "pngjs";
import {LoadingManager,Mesh} from "three";
import {geometryHash,pixelHash,previewBlur} from "../src/resource-registry";
import {PreviewCache} from "../src/preview-cache";
import {EntityStream} from "../src/entity-stream";
import {MeshFiles} from "../src/meshes";
import {Materials} from "../src/materials";
import {parse} from "../src/ini";
import {buildCatalog} from "../src/catalog";
import {entityResourceSources} from "../src/entity-resources";
import {entityAssets} from "../src/entity-assets";
import type {EntityChunk} from "../src/entity-model";

async function setup(t:TestContext) {
  const dir=await mkdtemp(join(tmpdir(),"sp-alias-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
const mesh={positions:"AAAA",uvs:"BBBB",normals:"CCCC"};
const changed={...mesh,uvs:"ABCD"};
const pixels=(alpha:number)=>({width:1,height:1,data:Buffer.from([80,122,184,alpha])});

test("two predicted paths share one cold read, then verify only after all concurrent previews end",async t=>{
  const dir=await setup(t), cache=new PreviewCache(dir), index=cache.resources;
  const finish=index.begin(), finishOther=index.begin();
  let reads=0,invalidated=false;
  const hash=geometryHash(mesh);
  const [first,second]=await Promise.all([
    index.geometry("a","1",async()=>{reads++;return mesh;},hash),
    index.geometry("b","1",async()=>{reads++;return changed;},hash,()=>invalidated=true)
  ]);
  assert.strictEqual(first,second);
  assert.equal(reads,1);
  finish();
  await index.verify();
  assert.equal(reads,1);
  finishOther();
  await index.verify();
  assert.equal(reads,2);
  assert.equal(invalidated,true);
  const reopened=new PreviewCache(dir).resources;
  const done=reopened.begin();
  assert.deepEqual(await reopened.geometry("b","1",async()=>changed,hash),changed);
  assert.deepEqual(await reopened.geometry("a","1",async()=>assert.fail("original lost")),mesh);
  done();
  await reopened.verify();
  assert.equal((await readdir(join(dir,"meshes"))).length,2);
});

test("a persisted alias survives restart, repairs a stale mapping and ignores a damaged registry line",async t=>{
  const dir=await setup(t), index=new PreviewCache(dir).resources;
  const a=await index.geometry("a","1",async()=>mesh);
  const b=await index.geometry("b","1",async()=>({...mesh}));
  assert.strictEqual(a,b);
  assert.equal((await readdir(join(dir,"meshes"))).length,1);
  const file=join(dir,"resource-hashes-v1.jsonl");
  const journal=await readFile(file,"utf8");
  assert.ok(!journal.includes(mesh.positions));
  await appendFile(file,'\n["bad",{"sta');
  let reads=0;
  const warm=new PreviewCache(dir).resources;
  const finish=warm.begin();
  assert.deepEqual(await warm.geometry("b","1",async()=>{reads++;return changed;}),mesh);
  assert.equal(reads,0);
  finish();
  await warm.verify();
  assert.equal(reads,1);
  assert.deepEqual(await warm.geometry("b","1",async()=>assert.fail("repeat verification")),changed);
  assert.deepEqual(await warm.geometry("b","2",async()=>mesh),mesh);
  assert.equal((await readdir(join(dir,"meshes"))).length,2);
});

test("the fast 9×9 decoder matches the reference, with legacy sizes still readable",()=>{
  const rgba=new Uint8ClampedArray(16*16*4);
  for (const n of [0,1,41,83,127,255]) {
    for (let i=0;i<rgba.length;i++) rgba[i]=(i*n+Math.floor(i/17)*n)%256;
    for (const [x,y] of [[9,9],[4,3],[1,1]]) {
      const hash=encode(rgba,16,16,x,y);
      assert.deepEqual(decodePreview(hash),decode(hash,16,16));
    }
  }
  const hash=encode(rgba,16,16,9,9);
  assert.throws(()=>decodePreview(hash.slice(0,-1)));
  assert.throws(()=>decodePreview(hash.slice(0,-1)+"!"));
});

test("4×3 candidate matches never share a PNG when alpha differs, even during parallel loads",async t=>{
  const dir=await setup(t),registry=new PreviewCache(dir).resources;
  const image=pixels(255),transparent=pixels(0);
  const collision=encode(new Uint8ClampedArray(16*16*4).fill(70),16,16,4,3);
  const blur=previewBlur(image);
  const first={name:"a",hash:pixelHash(image),blur,collision};
  const other={...first,name:"b",hash:pixelHash(transparent)};
  const png=(source:ReturnType<typeof pixels>)=>PNG.sync.write(source as PNG).toString("base64");
  const a={name:"a",png:png(image)},b={name:"b",png:png(transparent)};
  let release:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  const one=registry.stock("a","1",async()=>{await held;return a;},first);
  try {
    const two=await registry.stock("b","1",async()=>b,other);
    assert.deepEqual(two,b);
  } finally {release();}
  assert.deepEqual(await one,a);
  assert.equal((await readdir(join(dir,"textures"))).length,2);
  const records=(await readFile(join(dir,"resource-hashes-v1.jsonl"),"utf8")).trim().split("\n");
  assert.equal(records.length,2);
  for (const row of records) {
    const ref=JSON.parse(row)[1].refs[0];
    assert.equal(ref.collision,collision);
    assert.equal(ref.blur.length,166);
  }
});

test("baked display colors survive a warm lookup and stop applying when the underlying pixels change",async t=>{
  const dir=await setup(t),registry=new PreviewCache(dir).resources;
  const rgba=pixels(255),hash=pixelHash(rgba);
  const hint={hash,blur:previewBlur({...rgba,data:Buffer.from([220,45,120,255])}),
    collision:encode(new Uint8ClampedArray(rgba.data),1,1,4,3)};
  const stockImage=async(source:typeof rgba)=>({name:"test",png:PNG.sync.write(source as PNG).toString("base64")});
  assert.equal(registry.blur("image",hint),hint.blur);
  await registry.stock("image","1",()=>stockImage(rgba));
  assert.notEqual(registry.blur("image"),hint.blur);
  assert.equal(registry.blur("image",hint),hint.blur);
  const changed={...rgba,data:Buffer.from([0,0,0,255])};
  await registry.stock("image","2",()=>stockImage(changed),{...hint,name:"test"});
  assert.equal(registry.blur("image",hint),previewBlur(changed));
});

test("local BlurHash averages atlas blocks instead of sampling alternating seam colors",()=>{
  const stripes=Buffer.alloc(32*32*4),flat=Buffer.alloc(16*16*4);
  for (let i=0;i<32*32;i++) stripes.writeUInt32BE(i%2 ? 0xe04020ff : 0x2040e0ff,i*4);
  for (let i=0;i<16*16;i++) flat.writeUInt32BE(0x804080ff,i*4);
  assert.equal(previewBlur({width:32,height:32,data:stripes}),previewBlur({width:16,height:16,data:flat}));
});

test("temporary maps increase muted color separation and preserve neutral values and alpha",()=>{
  const solid=(r:number,g:number,b:number)=>encode(new Uint8ClampedArray([r,g,b,255]),1,1,1,1);
  for (const gray of [0,12,128,244,255]) {
    const hash=solid(gray,gray,gray);
    assert.deepEqual(previewPixels(hash),decode(hash,16,16));
  }
  const hash=solid(115,85,75),before=decode(hash,16,16),after=previewPixels(hash);
  assert.ok(after[0]-after[2]>before[0]-before[2]);
  assert.equal(after[3],255);
  const gradient=new Uint8ClampedArray(16*16*4);
  for (let i=0;i<256;i++) {const g=60+6*(i%16);gradient.set([g,g,g,255],i*4);}
  const ramp=encode(gradient,16,16,3,1),raw=decode(ramp,16,16),graded=previewPixels(ramp);
  assert.ok(graded[60]-graded[0]>raw[60]-raw[0]);
  assert.equal(graded[0],graded[1]);
});

test("name-free pixel identity includes alpha and dimensions, even when the BlurHash collides",async t=>{
  const dir=await setup(t), registry=new PreviewCache(dir).resources;
  const one=pixels(255),two=pixels(0);
  assert.equal(previewBlur(one),previewBlur(two));
  assert.equal(previewBlur(one).length,166);
  assert.notEqual(pixelHash(one),pixelHash(two));
  const a=await registry.pixels("red","1",async()=>one);
  const b=await registry.pixels("blue","1",async()=>pixels(255));
  const c=await registry.pixels("green","1",async()=>two);
  assert.strictEqual(a,b);
  assert.notStrictEqual(a,c);
  assert.equal(registry.blur("red"),registry.blur("green"));
  const rows=(await readFile(join(dir,"resource-hashes-v1.jsonl"),"utf8")).trim().split("\n");
  const candidates=rows.map(row=>JSON.parse(row)[1].refs[0].collision);
  assert.equal(candidates[0].length,28);
  assert.equal(new Set(candidates).size,1);
  assert.equal((await readdir(join(dir,"textures"))).length,2);
  const data=Buffer.concat([one.data,two.data]);
  assert.notEqual(pixelHash({width:1,height:2,data}),pixelHash({width:2,height:1,data}));
});

test("PNG encoding, filenames, material slots and submesh counts are independent of the shared payload",async t=>{
  const dir=await setup(t), registry=new PreviewCache(dir).resources;
  const img=new PNG({width:8,height:8});
  img.data.fill(255);
  const a={name:"first",png:PNG.sync.write(img,{deflateLevel:0}).toString("base64")};
  const b={name:"other",png:PNG.sync.write(img,{deflateLevel:9}).toString("base64")};
  assert.notEqual(a.png,b.png);
  await registry.stock("direct","1",async()=>a);
  const surface={images:[null,b],counts:[15,9]};
  const material={maps:{_MainTex:b},shader:"different"};
  assert.deepEqual(await registry.stock("surface","1",async()=>surface),{...surface,images:[null,{...b,png:a.png}]});
  assert.deepEqual(await registry.stock("material","1",async()=>material),{...material,maps:{_MainTex:{...b,png:a.png}}});
  assert.equal((await readdir(join(dir,"textures"))).length,1);
  assert.ok(!(await readFile(join(dir,"resource-hashes-v1.jsonl"),"utf8")).includes(a.png));
});

test("a multi-object model shares one scene buffer while preserving names and provisional texture lifetime",async t=>{
  const dir=await setup(t), uri=pathToFileURL(join(dir,"unit.ini")).href;
  await writeFile(join(dir,"pair.obj"),"o Left\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\no Right\nf 1 2 3");
  const doc=parse("[Models]\nResourcesRoot=pair.obj\nResourcesMesh=Left\n[Submodels]\nSubModel1=Second\n[Second]\nMesh=Right");
  const catalog=await buildCatalog([{dir,source:"Workspace"}]);
  const meshes=new MeshFiles(), chunks:EntityChunk[]=[];
  meshes.previewCache=new PreviewCache(join(dir,"cache"));
  const sources=await entityResourceSources(doc,uri,catalog);
  const scene=await entityAssets(doc,uri,catalog,meshes,new Materials(()=>undefined),undefined,{},sources,
    new AbortController().signal,async chunk=>{chunks.push(chunk);});
  assert.equal(scene.geometry.length,1);
  assert.deepEqual(scene.parts.map(p=>p.geometry),[0,0]);
  const stream=new EntityStream(scene.parts,true,new LoadingManager());
  const settings={meshes:true,colliders:true,meshWireframe:false,colliderWireframe:true};
  const geo=chunks.filter(c=>c.kind==="geometry");
  assert.equal(geo.length,2);
  assert.ok(!geo[1].data);
  for (const chunk of geo) stream.append({...chunk,blurHash:previewBlur(pixels(255))},settings,new Set());
  const shapes:Mesh[]=[];
  stream.group.traverse(o=>{if (o instanceof Mesh) shapes.push(o);});
  assert.equal(shapes.length,2);
  assert.strictEqual(shapes[0].geometry,shapes[1].geometry);
  const map=(shapes[0].material as import("three").MeshPhongMaterial).map;
  assert.ok(map);
  assert.equal(stream.textures.length,0);
  let disposed=0;
  map.addEventListener("dispose",()=>disposed++);
  stream.dispose(true);
  assert.equal(disposed,1);
  // Let the deferred preview journal finish before removing the cache directory.
  await meshes.previewCache.resources.verify();
  const file=catalog.assets.get("pair.obj")[0].file;
  const hint=await meshes.previewHint(file,"Left",true);
  assert.ok(hint);
  assert.deepEqual(hint,await meshes.previewHint(file,"Right",true));
});

test("a late old decode cannot replace a newer fingerprint",async t=>{
  const dir=await setup(t), registry=new PreviewCache(dir).resources;
  let complete:(value:typeof mesh)=>void;
  const pending=new Promise<typeof mesh>(resolve=>{complete=resolve;});
  const slow=registry.geometry("ship","1",()=>pending);
  assert.equal(await registry.geometry("ship","2",async()=>changed),changed);
  complete(mesh);
  await slow;
  const next=new PreviewCache(dir).resources;
  assert.deepEqual(await next.geometry("ship","2",async()=>assert.fail("stale overwrite")),changed);
});

test("deferred verification yields to another loading scene and resumes automatically",async t=>{
  const dir=await setup(t), registry=new PreviewCache(dir).resources;
  const end=registry.begin(), hash=geometryHash(mesh);
  await registry.geometry("original","1",async()=>mesh);
  let release:()=>void;
  let resolveFirst:()=>void,resolveLast:()=>void;
  const first=new Promise<void>(resolve=>resolveFirst=resolve);
  const last=new Promise<void>(resolve=>resolveLast=resolve);
  const order:string[]=[];
  await registry.geometry("one","1",async()=>{
    order.push("one"); release=registry.begin();resolveFirst();return mesh;
  },hash);
  await registry.geometry("two","1",async()=>{
    order.push("two");resolveLast();return mesh;
  },hash);
  const keepAlive=setTimeout(()=>{},3000);
  t.after(()=>clearTimeout(keepAlive));
  end();
  await first;
  await registry.verify();
  assert.deepEqual(order,["one"]);
  release();
  await last;
  await registry.verify();
  assert.deepEqual(order,["one","two"]);
});

test("stock PNG, loose pixels and final preview share one blob across sessions",async t=>{
  const dir=await setup(t), registry=new PreviewCache(dir).resources;
  const image=pixels(255), hash=pixelHash(image);
  const png=await registry.png(image,hash);
  await registry.stock("stock","1",async()=>({name:"native",png}));
  assert.deepEqual((await registry.pixels("loose","1",async()=>image)).data,image.data);
  const reopened=new PreviewCache(dir).resources;
  const done=reopened.begin();
  const result=await reopened.pixels("loose","1",async()=>image);
  assert.equal(pixelHash(result),hash);
  assert.equal(await reopened.png(result,hash),png);
  done();
  await reopened.verify();
  assert.equal((await readdir(join(dir,"textures"))).length,1);
});

test("no writes when disabled and no aliasing of different mesh attributes",async t=>{
  const dir=await setup(t), registry=new PreviewCache(dir,{meshMiB:0,textureMiB:0}).resources;
  assert.notEqual(geometryHash(mesh),geometryHash({...mesh,normals:undefined}));
  assert.notEqual(geometryHash(mesh),geometryHash(changed));
  await registry.geometry("a","1",async()=>mesh);
  await registry.pixels("b","1",async()=>pixels(255));
  assert.deepEqual(await readdir(dir),[]);
});

test("journal compaction keeps the last complete record and preserves a cache hit",async t=>{
  const dir=await setup(t), cache=new PreviewCache(dir);
  await cache.resources.geometry("a","1",async()=>mesh);
  const path=join(dir,"resource-hashes-v1.jsonl");
  const line=await readFile(path,"utf8");
  await writeFile(path,line.repeat(520));
  const next=new PreviewCache(dir);
  assert.deepEqual(await next.resources.geometry("a","1",async()=>assert.fail("lost mapping")),mesh);
  assert.equal((await readFile(path,"utf8")).trim(),line.trim());
});
