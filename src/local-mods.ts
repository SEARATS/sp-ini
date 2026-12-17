import * as fs from "node:fs/promises";
import * as path from "node:path";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {roots,userModsFolder,workshopTitle,type SearchOptions} from "./roots";
import {reserved,modNameError} from "./mod-name";
export {modNameError} from "./mod-name";

export function isModLandingFolder(folder:string,mods=userModsFolder()) {
  return Boolean(mods && !path.relative(mods,folder));
}

export async function localMods(settings:SearchOptions) {
  const content=await roots({gameDirectory:settings.gameDirectory, localModDirectories:settings.localModDirectories,
    search:{workshop:false}});
  const gameFolders=content.filter(r=>r.origin==="game").map(r=>path.dirname(r.dir));
  const seen=new Set<string>();
  const choices=await Promise.all(content.map(async root=>{
    const dir=root.dir;
    if (root.dllOnly || !["installedMods","userMods","localMods"].includes(root.origin) ||
        reserved.test(path.basename(dir)) || /[\\/]workshop[\\/]content[\\/]/i.test(dir)) return;
    const key=process.platform==="win32" ? dir.toLowerCase() : dir;
    if (seen.has(key)) return;
    seen.add(key);
    const info=await fs.readFile(path.join(dir,"_info.ini"),"utf8").catch(()=>undefined);
    if (info===undefined && root.origin==="installedMods") return;
    if (info===undefined && !(await fs.stat(dir).catch(()=>undefined))?.isDirectory()) return;
    return {dir,name:workshopTitle(info ?? "") || path.basename(dir)};
  }));
  return {gameFolders,mods:choices.filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name))};
}

export async function initializeLocalGit(dir:string,binary="git") {
  // The editor may itself have been launched from a Git process in another repository.
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
  await promisify(execFile)(binary,["init","--quiet",dir],{env,windowsHide:true,timeout:15000});
}

export async function createLocalMod(parent:string,name:string) {
  const problem=modNameError(name);
  if (problem) throw new Error(problem);
  const dir=path.join(parent,name);
  try { await fs.mkdir(dir); }
  catch (e) {
    if (e.code==="EEXIST") throw new Error("That folder already exists. Open it or choose another name.");
    throw e;
  }
  try {
    await fs.writeFile(path.join(dir,"_info.ini"),"[Language_en]\r\nName="+name+"\r\nDescription=\r\n",{flag:"wx"});
  } catch (e) {
    await fs.rmdir(dir).catch(()=>{}); // Only remove our empty directory.
    throw e;
  }
  return dir;
}
