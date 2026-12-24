import * as fs from "node:fs/promises";
import * as path from "node:path";
import {campaignResource} from "./event-xml";
import {within} from "./roots";

// Only creation is constrained to this campaign. Links can still point at imports.
export async function newStoryPath(dir:string,base:string,file:string) {
  const normalized=file.trim().replaceAll("\\","/");
  const rel=normalized.slice(base.length+1);
  if (!normalized.startsWith(base+"/") || campaignResource(normalized)!==normalized ||
      !/\.x(?:a)?ml$/i.test(rel) || /[,|]/.test(rel) ||
      rel.split("/").some(p=>/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p)))
    throw Error("Choose a new XML or XAML file inside this campaign.");
  const target=path.resolve(dir,rel);
  if (!within(dir,target)) throw Error("Choose a path inside this campaign.");
  let current=dir;
  for (const part of rel.split("/")) {
    current=path.join(current,part);
    const stat=await fs.lstat(current).catch(e=>{
      if (e.code!=="ENOENT") throw e;
      return undefined;
    });
    if (!stat) break;
    if (current===target) throw Error("That file already exists. Choose a new name or link the existing page.");
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error("Choose a folder inside the campaign without links.");
  }
  return target;
}
