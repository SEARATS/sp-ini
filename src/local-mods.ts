import * as fs from "node:fs/promises";
import * as path from "node:path";
import {roots,userModsFolder,workshopTitle,type SearchOptions} from "./roots";

export function isModLandingFolder(folder:string,mods=userModsFolder()) {
  return Boolean(mods && !path.relative(mods,folder));
}

// Sea Power's FileManager ignores these suffixes when enumerating StreamingAssets.
const reserved=/(?:original|user|EntityScenes)$/i;

export function modNameError(name:string) {
  if (!name.trim()) return "Enter a mod name.";
  if (name!==name.trim() || name.endsWith(".") || name.length>100 ||
      /[\x00-\x1f<>:"/\\|?*#,;=]/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name))
    return "Use a Windows folder name of up to 100 characters without INI separators or commas.";
  if (reserved.test(name)) return "Sea Power skips folders ending in original, user or EntityScenes.";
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
