import * as fs from "node:fs/promises";
import * as path from "node:path";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {roots,userModsFolder,workshopTitle,type SearchOptions} from "./roots";
import {starterFiles} from "./project-starters";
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

export async function createLocalMod(parent:string,name:string,preset="empty") {
  const problem=modNameError(name);
  if (problem) throw new Error(problem);
  const files=starterFiles(name,preset);
  const dir=path.join(parent,name);
  try { await fs.mkdir(dir); }
  catch (e) {
    if (e.code==="EEXIST") throw new Error("That folder already exists. Open it or choose another name.");
    throw e;
  }
  const folders=new Set([dir]),created:string[]=[];
  try {
    for (const [relative,content] of files) {
      const parts=relative.split("/");
      const file=parts.pop();
      let folder=dir;
      for(const part of parts){
        folder=path.join(folder,part);
        if(!folders.has(folder)){
          await fs.mkdir(folder);
          folders.add(folder);
        }
      }
      const target=path.join(folder,file);
      const handle=await fs.open(target,"wx");
      created.push(target);
      try {await handle.writeFile(content.replace(/\r?\n/g,"\r\n"));}
      finally {await handle.close();}
    }
  } catch (e) {
    // A sync client or another editor may have added files in the meantime.
    for(const file of created)await fs.unlink(file).catch(()=>{});
    for(const folder of [...folders].reverse())await fs.rmdir(folder).catch(()=>{});
    throw e;
  }
  return dir;
}
