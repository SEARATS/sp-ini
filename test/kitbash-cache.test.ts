import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {BoxGeometry} from "three";
import {geometryHash} from "../src/resource-registry";
import {BrowserCache} from "../src/kitbash-cache";
import {PreviewCache} from "../src/preview-cache";
import {ThumbnailQueue} from "../src/thumbnail-queue";

const box=new BoxGeometry(4,2,1).translate(5,2,-3).toNonIndexed();
const encode=(key:string)=>Buffer.from(box.getAttribute(key).array.buffer as ArrayBuffer).toString("base64");
const geometry={positions:encode("position"),uvs:encode("uv")};

test("only exact mesh digests persist with their stamp, and tab caches are scoped",async t=>{
  const root=await mkdtemp(join(tmpdir(),"sp-kit-cache-"));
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
  const preview:import("../src/preview-blur").CardBlur=["a".repeat(166),-24,501,432,1130,501];
  cache.remember("id",preview,false);
  cache.remember("id",["b".repeat(166),0,500,500,999,999],true);
  await cache.flush();
  const fresh=new BrowserCache(root,["en",true]);
  await fresh.ready;
  assert.deepEqual(fresh.hashes(),[["id",preview]]);
  assert.deepEqual(await fresh.read("library"),list);
  assert.deepEqual(await fresh.read("inventory"),{groups:[],metrics:{}});
  assert.equal(await new BrowserCache(root,["en",false]).read("library"),undefined);
});

test("card loading finishes both mesh and paint without waiting for other cards",async()=>{
  const rendered:string[]=[];
  let complete:(value:{image:string})=>void;
  const slow=new Promise<{image:string}>(resolve=>{complete=resolve;});
  const queue=new ThumbnailQueue(async (id,paint)=>{
    if (id==="slow" && !paint) return slow;
    if (id==="slow") throw Error("missing texture");
    return {image:paint?"textured":"geometry"};
  },(_,image)=>rendered.push(image),()=>{},pump);
  function pump() {queue.pump(["slow","fast"],["slow","fast"],[]);}
  pump();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(rendered,["geometry","textured"]);
  assert.equal(queue.painted.get("fast"),true);
  complete({image:"delayed geometry"});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(queue.images.get("slow"),"delayed geometry");
  assert.equal(queue.painted.get("slow"),false);
  assert.match(queue.paintErrors.get("slow"),/missing texture/);
  assert.equal(queue.painting,"");
});
