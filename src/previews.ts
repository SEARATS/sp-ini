import * as path from "node:path";
import { roots,type SearchOptions } from "./roots";

export function referenceOrigin(full:string, workshopDirectories:string[] = []) {
  for (let dir=path.resolve(full);dir!==path.dirname(dir);dir=path.dirname(dir)) {
    const parent=path.dirname(dir);
    if (path.basename(dir).toLowerCase()==="original" && path.basename(parent).toLowerCase()==="streamingassets" &&
        path.basename(path.dirname(parent)).toLowerCase()==="sea power_data") return {dir,type:"Game" as const};
    if (/^\d+$/.test(path.basename(dir)) && (/[\\/]workshop[\\/]content[\\/]1286220$/i.test(parent) ||
        workshopDirectories.some(root=>path.isAbsolute(root) && path.relative(root,parent)===""))) return {dir,type:"Workshop" as const};
  }
}

export function referenceGlob(dir:string) {
  return dir.split(path.sep).join("/").replace(/[[\]*?{}]/g,c=>"["+c+"]")+"/**";
}
export function isReferenceLocked(full:string,workshopDirectories:string[],exceptions:Record<string,boolean>={}) {
  const origin=referenceOrigin(full,workshopDirectories);
  if (!origin) return false;
  const glob=referenceGlob(origin.dir);
  return !Object.keys(exceptions).some(key=>exceptions[key] && (key===glob || process.platform==="win32" && key.toLowerCase()===glob.toLowerCase()));
}

export async function referenceRoots(options:SearchOptions) {
  const all=await roots({...options,imports:undefined,search:{localMods:false,installedMods:false,userMods:false,resources:false,data:false}});
  return all.filter(r=>r.origin==="game" || r.origin==="workshop");
}

async function referencePatterns(options) {
  const patterns = {};
  for (const { dir } of await referenceRoots(options)) {
    patterns[referenceGlob(dir)] = true;
  }
  return patterns;
}

export { referencePatterns };
