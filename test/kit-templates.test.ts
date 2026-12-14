import test from "node:test";
import assert from "node:assert/strict";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {Materials} from "../src/materials";
import {KitTemplates} from "../src/kit-templates";

test("vanilla templates retain cross-source bases and expand remaining donors once on demand",async()=>{
  const index=new Catalog(),reads:string[]=[];
  const sources=new Map<string,ReturnType<typeof parse>>();
  for (const [source,name,text] of [
    ["Mod","base","[Models]\nResourcesRoot=demo.obj\nResourcesMesh=Body"],
    ["Mod","optional","#!copy vessels/base.ini"],
    ["Vanilla","stock","#!copy vessels/base.ini"]
  ]) {
    const rel="vessels/"+name+".ini",uri="file:///"+rel;
    sources.set(uri,parse(text));
    index.add({uri,rel,source,full:rel},sources.get(uri));
  }
  const templates=new KitTemplates(index,new Materials(uri=>{reads.push(uri);return sources.get(uri);}));
  await templates.expand(true,()=>false);
  assert.ok([...index.kitParts.values()].some(p=>p.donor==="stock" && p.mesh==="Body"));
  assert.ok(!reads.includes("file:///vessels/optional.ini"));
  await templates.expand(false,()=>true);
  assert.ok(!reads.includes("file:///vessels/optional.ini"));
  await Promise.all([templates.expand(false,()=>false),templates.expand(false,()=>false)]);
  assert.equal(reads.filter(uri=>uri.endsWith("optional.ini")).length,1);
  assert.equal(reads.filter(uri=>uri.endsWith("stock.ini")).length,1);
});
