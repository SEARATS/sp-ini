import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createLocalMod,initializeLocalGit,isModLandingFolder,localMods,modNameError} from "../src/local-mods";

test("the launcher prompts only on its landing folder",()=>{
  const mods=join(tmpdir(),"Mods");
  assert.ok(isModLandingFolder(mods,mods));
  assert.ok(!isModLandingFolder(join(mods,"Ferry"),mods));
  assert.ok(!isModLandingFolder(join(tmpdir(),"Unrelated"),mods));
});

test("Git is opt-in, scoped to the new mod and leaves its metadata intact if Git is missing",async t=>{
  const parent=await fs.mkdtemp(join(tmpdir(),"spini-git-"));
  t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  const mod=await createLocalMod(parent,"Harbor Lights");
  assert.deepEqual(await fs.readdir(mod),["_info.ini"]);
  await assert.rejects(initializeLocalGit(mod,join(parent,"missing-git")),{code:"ENOENT"});
  assert.match(await fs.readFile(join(mod,"_info.ini"),"utf8"),/Name=Harbor Lights/);
  await initializeLocalGit(mod);
  assert.ok((await fs.stat(join(mod,".git","HEAD"))).isFile());
  assert.deepEqual(await fs.readdir(parent),["Harbor Lights"]);
});

test("new mods have valid metadata and cannot overwrite folders or escape their parent",async t=>{
  const game=await fs.mkdtemp(join(tmpdir(),"spini-mods-"));
  t.after(()=>fs.rm(game,{recursive:true,force:true}));
  const parent=join(game,"Sea Power_Data","StreamingAssets");
  await fs.mkdir(parent,{recursive:true});
  for (const name of ["original","user","EntityScenes"]) await fs.mkdir(join(parent,name));
  for (const name of ["..","CON","a,b","name.","a\\b","abc/def","bad\nName=oops","original","user","EntityScenes"]) {
    assert.ok(modNameError(name),name);
    await assert.rejects(createLocalMod(parent,name));
  }
  const mod=await createLocalMod(parent,"Harbor Lights");
  await assert.rejects(createLocalMod(parent,"Harbor Lights"),/already exists/);
  const info=join(mod,"_info.ini");
  assert.equal(await fs.readFile(info,"utf8"),"[Language_en]\r\nName=Harbor Lights\r\nDescription=\r\n");
  await fs.writeFile(info,"[Language_en]\nName=Harbor Lights Demo\n");
  const {gameFolders,mods}=await localMods({gameDirectory:game,localModDirectories:[mod]});
  assert.deepEqual(gameFolders,[parent]);
  assert.deepEqual(mods.filter(m=>m.dir.startsWith(parent)),[{dir:mod,name:"Harbor Lights Demo"}]);
});
