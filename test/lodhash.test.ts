import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {encode as blur,isBlurhashValid} from "blurhash";
import {cardPixels,hintSize,proxyPixels,previewPixels} from "../src/preview-blur";
import {BoxGeometry} from "three";
import {geometryHash} from "../src/resource-registry";
import {hintSurface} from "../src/lodhash";
import {meshHint,previewBudget} from "../scripts/mesh-hint";
import {BrowserCache} from "../src/kitbash-cache";
import {KitAssets} from "../src/kitbash-assets";
import {Materials} from "../src/materials";
import {parse} from "../src/ini";
import {donorMeshes,rawMesh} from "../src/kitbash-library";
import {Catalog,uriKey} from "../src/catalog";
import {MeshFiles} from "../src/meshes";
import {StockAssets} from "../src/stock-assets";
import {PreviewCache} from "../src/preview-cache";
import {ThumbnailQueue} from "../src/thumbnail-queue";

const box=new BoxGeometry(4,2,1).translate(5,2,-3).toNonIndexed();
const encode=(key:string)=>Buffer.from(box.getAttribute(key).array.buffer as ArrayBuffer).toString("base64");
const geometry={positions:encode("position"),uvs:encode("uv")};

test("LodHash restores the mesh pivot, UV chart and scale without embedding triangles",()=>{
  const hint=meshHint(geometry);
  assert.deepEqual(hint.slice(1),[5,2,-3,4]);
  assert.ok(hint[0].startsWith("L2-") && hint[0].length<=256);
  const mesh=hintSurface(hint);
  const xs=mesh.positions.filter((_,i)=>i%3===0);
  assert.equal(Math.min(...xs),3);
  assert.equal(Math.max(...xs),7);
  assert.equal(mesh.uvs.length*3,mesh.positions.length*2);
  assert.ok(mesh.uvs.every(Number.isFinite));
  assert.equal(hintSurface(["invalid",0,0,0,1]),undefined);
  assert.equal(hintSurface([hint[0],Infinity,0,0,1]),undefined);
  assert.equal(meshHint({positions:"",uvs:""}),undefined);
});

test("the projected chart softens atlas boundaries without changing the exact UV pass",()=>{
  const data=Uint8ClampedArray.from({length:16*16*4},(_,i)=>i%4===3 || i%64<32 ? 255 : 0);
  const hash=blur(data,16,16,9,9);
  const range=(pixels:Uint8ClampedArray)=>{
    const red=pixels.filter((_,i)=>i%4===0);
    return Math.max(...red)-Math.min(...red);
  };
  assert.ok(range(proxyPixels(hash))<=32);
  assert.ok(range(previewPixels(hash))>128);
});

test("a preview card avoids all reader requests and never satisfies a geometry request",async t=>{
  const stock=new StockAssets(),catalog=new Catalog(),part=rawMesh("planes/test","wing");
  catalog.kitParts.set(part.id,part);
  t.mock.method(stock,"meshPreview",()=>({hint:meshHint(geometry),scale:[1,1,1]}));
  const reader=t.mock.method(stock,"read",async()=>geometry);
  const assets=new KitAssets(catalog,new MeshFiles(),undefined,stock);
  const card=await assets.get({id:part.id,kind:"lodThumbnail"});
  assert.ok(card.image?.startsWith("data:image/png"));
  assert.ok(isBlurhashValid(card.cardBlur).result);
  assert.equal(card.cardBlur.length,166);
  const alpha=cardPixels(card.cardBlur).filter((_,i)=>i%4===3);
  assert.ok(alpha.every((a,i)=>i>=hintSize && i<alpha.length-hintSize && i%hintSize!==0 &&
    i%hintSize!==hintSize-1 || a===0),"the editor background shows through the padding");
  assert.equal(alpha[(hintSize+1)*(hintSize/2)],255,"the solid center stays visible");
  const dimensions=(image:string)=>{
    const png=Buffer.from(image.split(",")[1],"base64");
    return [png.readUInt32BE(16),png.readUInt32BE(20)];
  };
  assert.deepEqual(dimensions(card.image),[238,154]);
  assert.equal(card.lod.count,1);
  assert.equal(reader.mock.callCount(),0);
  const exact=await assets.get({id:part.id,kind:"geometry"});
  assert.equal(exact.geometry.positions,geometry.positions);
  assert.equal(reader.mock.callCount(),1);
  const model=await assets.get({id:part.id,kind:"thumbnail"});
  assert.deepEqual(dimensions(model.image),[476,308]);
});

test("unit and subassembly cards place visible INI parts from hints alone",async t=>{
  const catalog=new Catalog(),stock=new StockAssets(),materials=new Materials(()=>undefined);
  const file={uri:"file:///vessels/demo.ini",rel:"vessels/demo.ini",source:"Vanilla"};
  const doc=parse(`[Models]
ResourcesFolder=ships/
ResourcesRoot=ship
ResourcesMesh=hull
[Submodels]
SubModel1=Hangar_Door_A
SubModel2=Hangar_Door_B
SubModel3=Hidden
[Hangar_Door_A]
Mesh=left
[Hangar_Door_B]
Mesh=right
Position=2,0,0
[Hidden]
Mesh=extra
IsVisible=False`);
  const parts=donorMeshes(file,doc);
  for (const p of parts) catalog.kitParts.set(p.id,p);
  catalog.filesByUri.set(uriKey(file.uri),file);
  t.mock.method(materials,"readIni",async()=>doc);
  t.mock.method(stock,"meshPreview",()=>({hint:meshHint(geometry),scale:[.5,.5,.5]}));
  t.mock.method(stock,"read",()=>assert.fail("Unexpected archive request"));
  const assets=new KitAssets(catalog,new MeshFiles(),materials,stock);
  const body=parts.find(p=>p.role==="Body"),door=parts.find(p=>p.mesh==="left");
  const card=await assets.get({id:body.id,kind:"lodThumbnail"});
  assert.equal(card.lod?.count,3);
  assert.equal(card.cardBlur,await assets.cardHint(body));
  const group=await assets.get({id:door.id,kind:"lodAssembly"});
  assert.equal(group.lod?.count,2);
  assert.equal(group.cardBlur,await assets.cardHint(door,true));
  assert.notEqual(group.image,card.image);
});

test("preview budgets reward size, geometric complexity and reuse without padding",()=>{
  assert.equal(previewBudget(1,12,1),64);
  assert.equal(previewBudget(200,4096,20),256);
  const base=previewBudget(2,32,1);
  assert.ok(previewBudget(4,32,1)>base);
  assert.ok(previewBudget(2,128,1)>base);
  assert.ok(previewBudget(2,32,5)>base);
  assert.ok(meshHint(geometry,30)[0].length<64);
});

test("a known changed mesh bypasses the stock preview until its exact digest is available",t=>{
  const stock=new StockAssets();
  const seed=geometryHash(geometry),hint=meshHint(geometry);
  // The same flat preview could describe many shapes with different UVs.
  const other={...geometry,uvs:Buffer.alloc(box.getAttribute("uv").array.byteLength).toString("base64")};
  const changed=geometryHash(other);
  assert.notEqual(seed,changed);
  const previews={[seed]:hint};
  Object.assign(stock,{index:{meshes:{ship:{Hull:seed}},previews}});
  stock.previewCache=new PreviewCache();
  assert.equal(stock.meshPreview("Hull","Ship").hint,hint);
  t.mock.method(stock.previewCache.resources,"meshDigest",()=>changed);
  assert.equal(stock.meshPreview("Hull","Ship"),undefined);
  previews[changed]=meshHint(other);
  assert.equal(stock.meshPreview("Hull","Ship").hint,previews[changed]);
});

test("only exact mesh digests persist with their stamp, and tab caches are scoped",async t=>{
  const root=await mkdtemp(join(tmpdir(),"sp-lod-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const {resources}=new PreviewCache(root);
  const release=resources.begin();
  await resources.geometry("a","v1",async()=>geometry);
  assert.equal(resources.meshDigest("a"),geometryHash(geometry));
  release();
  await resources.verify();
  const restored=new PreviewCache(root).resources;
  await restored.ready;
  assert.equal(restored.meshDigest("a"),geometryHash(geometry));
  assert.equal(restored.meshDigest("a","v2"),undefined);

  const cache=new BrowserCache(root,["en",true]);
  await cache.ready;
  const list={donors:[],assemblies:[],rows:[]};
  await cache.write("library",list);
  await cache.write("inventory",{groups:[],metrics:{}});
  cache.remember("id","a".repeat(166),false);
  cache.remember("id","b".repeat(166),true);
  await cache.flush();
  const fresh=new BrowserCache(root,["en",true]);
  await fresh.ready;
  assert.deepEqual(fresh.hashes(),[["id","a".repeat(166)]]);
  assert.deepEqual(await fresh.read("library"),list);
  assert.deepEqual(await fresh.read("inventory"),{groups:[],metrics:{}});
  assert.equal(await new BrowserCache(root,["en",false]).read("library"),undefined);
});

test("missing or late previews never block or overwrite exact geometry and paint",async()=>{
  const calls:string[]=[],renders:string[]=[];
  let finish:(value:{image:string})=>void;
  const held=new Promise<{image:string}>(resolve=>{finish=resolve;});
  const queue=new ThumbnailQueue(async(id,paint)=>{
    calls.push((paint?"paint":"mesh")+id);
    return {image:paint?"paint":"mesh"};
  },(_,image)=>renders.push(image),()=>{},pump,async id=>{
    calls.push("lod"+id);
    return id==="1" ? held : {};
  });
  function pump(){queue.pump(["1","2"],["1","2"],[]);}
  pump();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,["lod1","mesh1","lod2","mesh2","paint1","paint2"]);
  assert.equal(queue.images.get("1"),"paint");
  finish({image:"stale"});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(!renders.includes("stale"));
  assert.equal(queue.previews.size,0);
});

test("a preview advances to geometry while failed paint leaves the exact mesh visible",async()=>{
  const renders:string[]=[];
  let finish:(value:{image:string})=>void;
  const held=new Promise<{image:string}>(resolve=>{finish=resolve;});
  const queue=new ThumbnailQueue(async(_,paint)=>paint ? {} : held,
    (_,image)=>renders.push(image),()=>{},pump,async()=>({image:"approximate"}));
  function pump(){queue.pump(["1"],["1"],[]);}
  pump();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(renders,["approximate"]);
  finish({image:"geometry"});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(queue.images.get("1"),"geometry");
  assert.equal(queue.painted.get("1"),false);
  assert.deepEqual(renders,["approximate","geometry","geometry"]);
});
