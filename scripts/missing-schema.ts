import {readdir,readFile} from "node:fs/promises";
import * as path from "node:path";

export interface MissingSchema {sections:Record<string,string[]>;ignoredAircraft:string[]}

// Require evidence of a fixed section and key. A name in an OBJ or in example data is insufficient.
export async function scanMissingSchema(dir:string,candidates:Map<string,Set<string>>):Promise<MissingSchema> {
  const pairs=new Map<string,Set<string>>(), ignored=new Set<string>();
  async function visit(folder:string) {
    for (const entry of await readdir(folder,{withFileTypes:true})) {
      const file=path.join(folder,entry.name);
      if (entry.isDirectory()) {if (!/Tests|Editor/i.test(entry.name)) await visit(file);continue;}
      if (!entry.name.endsWith(".cs")) continue;
      const source=await readFile(file,"utf8");
      for (const [,section,key] of source.matchAll(/\b(?:readValue(?:<[^>]+>)?|IniValue|doesSectionExist|GetSectionKeyValues|GetAllKeysOfSection|GetAllValuesOfSection)\s*\(\s*"([^"\r\n]+)"\s*(?:,\s*"([^"\r\n]+)"\s*(?=[,)])|(?=\)))/g)) {
        const id=section.toLowerCase(),field=key?.toLowerCase();
        if (!candidates.has(id)) continue;
        const fields=pairs.get(id) ?? new Set<string>();
        if (field && candidates.get(id).has(field)) fields.add(field);
        pairs.set(id,fields);
      }
    }
  }
  await visit(dir);
  // Exclusions from the game's own aircraft editor also apply to names read for other unit types.
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    if (!entry.isDirectory() || !/AircraftEditor$/i.test(entry.name)) continue;
    const source=await readFile(path.join(dir,entry.name,"AircraftKeyCatalog.cs"),"utf8");
    for (const [,section,key] of source.matchAll(/\bDead\("([^"]+)",\s*"([^"]+)"/g)) ignored.add((section+"/"+key).toLowerCase());
  }
  if (!pairs.get("physics")?.has("displacement")) throw Error("Expected Sea Power game source with the vessel Physics reader.");
  return {sections:Object.fromEntries([...pairs.keys()].sort().map(id=>[id,[...pairs.get(id)].sort()])),ignoredAircraft:[...ignored].sort()};
}
