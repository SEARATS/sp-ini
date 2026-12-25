import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
import {contentChange,watchRoots} from "../src/content-files";
import {roots} from "../src/roots";

test("watch the installed mod parent even before its first mod or workspace exists",async t=>{
  const game=await mkdtemp(join(tmpdir(),"sp-watch-"));
  t.after(()=>rm(game,{recursive:true,force:true}));
  const assets=join(game,"Sea Power_Data","StreamingAssets");
  await mkdir(assets,{recursive:true});
  const parents=new Set<string>();
  const search={workshop:false,userMods:false};
  const content=await roots({gameDirectory:game,search},[],[],parents);
  assert.equal(content.length,0);
  assert.deepEqual([...parents],[assets]);
  const mod=join(assets,"Ural Replacement Pack");
  await mkdir(mod);
  const folders=[{uri:pathToFileURL(join(mod,"land_units")).href}];
  const imports=join(game,"imported");
  const local=join(game,"local");
  const updated=await roots({gameDirectory:game,search,localModDirectories:[local],imports:{projects:[imports]}},folders,[],parents);
  const watched=watchRoots([...parents,...updated.map(root=>root.dir)]);
  assert.deepEqual(new Set(watched),new Set([assets,imports,local]));
  parents.clear();
  const isolated=await roots({gameDirectory:game,imports:{onlyProject:true,projects:[imports]}},folders,[],parents);
  assert.equal(parents.size,0);
  assert.deepEqual(watchRoots(isolated.map(root=>root.dir)),[join(mod,"land_units")]);
});

test("classify loose references and collapse nested watches without matching sibling prefixes",()=>{
  const base=join(tmpdir(),"pack");
  assert.deepEqual(watchRoots([join(base,"assets"),base,base+"2",base]),[base,base+"2"]);
  for (const name of ["a.OBJ","a.ini","a.FBX","a.blend","a.prefab","a.PNG.meta","a.dll","vessel_names.json"])
    assert.equal(contentChange("mod/assets/"+name,"change"),"file",name);
  for (const name of ["a.MAT","a.mtl","a.DDS","a.jpg","a.jpeg","a.tga","a.png"]) {
    assert.equal(contentChange(name,"change"),"paint");
    assert.equal(contentChange(name,"create"),"file");
    assert.equal(contentChange(name,"delete"),"file");
  }
  for (const name of ["../other/file.ini","mod/.git/config.ini","mod/node_modules/code.json","a.tmp"])
    assert.equal(contentChange(name,"change"),undefined);
  assert.equal(contentChange("mod/assets/obj/boat.obj","create"),"file");
  assert.equal(contentChange("mod/build/obj/generated.ini","change"),undefined);
  assert.equal(contentChange("Ural Pack v1.2","create"),"tree");
  assert.equal(contentChange("art/title.webp","change"),"paint");
  assert.equal(contentChange("mod/assets/models","create"),"tree");
  assert.equal(contentChange("mod/assets/models","delete"),"tree");
});
