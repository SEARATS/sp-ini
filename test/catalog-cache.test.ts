import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm,rename,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {CatalogCache} from "../src/catalog-cache";
import {buildCatalog,Catalog} from "../src/catalog";

test("persistent documents survive restarts and replay in current source order and scope",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"sp-index-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const roots=["Vanilla","Mod"].map(source=>({dir:join(dir,source),source}));
  const files=roots.map(root=>join(root.dir,"vessels","test.ini"));
  for (const [i,root] of roots.entries()) {
    await mkdir(join(root.dir,"vessels"),{recursive:true});
    await writeFile(files[i],"[General]\nUnitType=Vessel\n[Models]\nResourcesRoot=x\nResourcesMesh=Part"+i);
  }
  let cache=new CatalogCache(dir);
  const build=()=>buildCatalog(roots,undefined,undefined,cache);
  await build();
  assert.equal(cache.misses,2);
  await cache.save();
  cache=new CatalogCache(dir);
  roots.reverse();
  const index=new Catalog();
  const restored=await buildCatalog(roots,undefined,{index,excludes:file=>file===files[0]},cache);
  assert.equal(cache.hits,2);
  assert.deepEqual(restored,await buildCatalog(roots));
  assert.deepEqual([...index.kitParts.values()].map(p=>p.mesh),["Part1"]);
  await writeFile(files[1],"[General]\nUnitType=Vessel\n[Models]\nResourcesRoot=x\nResourcesMesh=Changed");
  assert.deepEqual(await build(),await buildCatalog(roots));
  assert.equal(cache.misses,1);
  await rename(files[1],files[1]+".ini");
  await rm(files[0]);
  assert.deepEqual(await build(),await buildCatalog(roots));
  assert.equal(cache.misses,1);
  await writeFile(join(dir,"ini-docs-v1.gz"),"corrupt");
  cache=new CatalogCache(dir);
  assert.deepEqual(await build(),await buildCatalog(roots));
  assert.equal(cache.misses,1);
});
