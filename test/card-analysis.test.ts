import test from "node:test";
import assert from "node:assert/strict";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {Materials} from "../src/materials";
import {CardReferences} from "../src/card-references";

test("entry analysis counts effective keys and follows edits in inherited documents",async()=>{
  const catalog=new Catalog(), docs=new Map<string,ReturnType<typeof parse>>();
  const add=(name:string,text:string)=>{
    const rel="ammunition/"+name+".ini",uri="file:///demo/"+rel,doc=parse(text);
    docs.set(uri,doc);
    catalog.add({uri,rel,source:"Workspace"},doc);
    return uri;
  };
  const base=add("base","[General]\nType=Missile\nTitle=Base\n[Display]\nColor=Blue");
  const local=add("demo","#!copy ammunition/base.ini\n[General]\nTitle=Demo");
  add("other","[General]\nType=Other");
  const read=async(name:string)=>{
    const refs=new CardReferences(catalog,new Materials(uri=>docs.get(uri)));
    const item=refs.item("ammunition",name,name);
    await refs.resolve();
    return refs.topics[item.topic].analysis;
  };
  const a=await read("demo");
  assert.deepEqual(a.files.map(f=>[f.uri,f.count]),[[local,1],[base,2]]);
  assert.deepEqual([a.sections,a.properties,a.inherited],[2,3,2]);
  docs.set(base,parse("[General]\nType=Missile\nTitle=Test"));
  assert.equal((await read("demo")).inherited,1);
  assert.equal((await read("other")),undefined);
});

test("definition analysis follows nested copies and flags an unresolved base",async()=>{
  const catalog=new Catalog(), docs=new Map<string,ReturnType<typeof parse>>();
  for(const [name,text] of [
    ["base","[General]\nType=Missile\nTitle=Base"],
    ["middle","#!copy ammunition/base.ini\n[General]\nTitle=Override"],
    ["local","#!copy ammunition/middle.ini\n[Guidance]\nMaxLaunchRange=4"],
    ["missing","#!copy ammunition/nope.ini\n[General]\nType=Missile"]
  ]){
    const rel="ammunition/"+name+".ini",uri="file:///demo/"+rel,doc=parse(text);
    docs.set(uri,doc);catalog.add({uri,rel,source:"Workspace"},doc);
  }
  const refs=new CardReferences(catalog,new Materials(uri=>docs.get(uri)));
  const local=refs.item("ammunition","local","Local"), missing=refs.item("ammunition","missing","Missing");
  await refs.resolve();
  const result=refs.topics[local.topic].analysis;
  assert.equal(result.incomplete,false);
  assert.deepEqual(result.files.map(f=>[f.label,f.count]),[["ammunition/local.ini",1],["ammunition/middle.ini",1],["ammunition/base.ini",1]]);
  assert.equal(refs.topics[missing.topic].analysis.incomplete,true);
});
