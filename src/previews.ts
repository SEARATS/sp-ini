import * as path from "node:path";
import * as fs from "node:fs/promises";
import { roots,type SearchOptions } from "./roots";

export async function referenceRoots(options:SearchOptions) {
  const all=await roots({...options,search:{localMods:false,installedMods:false,userMods:false,resources:false,data:false}});
  return all.filter(r=>r.origin==="game" || r.origin==="workshop");
}

async function referencePatterns(options) {
  const patterns = {};
  for (const { dir, source } of await referenceRoots(options)) {
    const workshop = source.startsWith("Workshop ");
    const base = workshop ? path.dirname(dir) : dir;
    if (!workshop && !(await fs.stat(base).catch(() => null))?.isDirectory()) continue;
    const literal = base.split(path.sep).join("/").replace(/[[\]*?{}]/g, ch => "[" + ch + "]");
    patterns[literal + (workshop ? "/*" : "") + "/**/*.[iI][nN][iI]"] = true;
  }
  return patterns;
}

export { referencePatterns };
