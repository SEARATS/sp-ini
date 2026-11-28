// pnpm run scan:common <Sea Power_Data/StreamingAssets/original>
import {readdir,readFile,writeFile} from "node:fs/promises";
import * as path from "node:path";
import {family} from "../src/catalog";
import {parse} from "../src/ini";
import {VanillaUsage} from "../src/vanilla-usage";

async function scan(root:string) {
  const usage=new VanillaUsage();
  let files=0;
  async function visit(dir:string) {
    const entries=await readdir(dir,{withFileTypes:true});
    for (const entry of entries.sort((a,b)=>a.name<b.name ? -1 : a.name>b.name ? 1 : 0)) {
      const full=path.join(dir,entry.name);
      if (entry.isDirectory()) await visit(full);
      if (!entry.isFile() || !/\.ini$/i.test(entry.name)) continue;
      const doc=parse((await readFile(full,"utf8")).replace(/^\uFEFF/,""));
      usage.add(family(path.relative(root,full),doc),doc);
      files++;
    }
  }
  await visit(root);
  const profiles=usage.commonProfiles();
  if (!profiles["vessels/vessel"] || !profiles["aircraft/aircraft"]) throw Error("Expected vanilla vessel and aircraft INIs under "+root);
  const rows=Object.entries(profiles).map(([name,[files,sections]])=>
    "  "+JSON.stringify(name)+": ["+files+", [\n"+sections.map(s=>"    "+JSON.stringify(s)).join(",\n")+"\n  ]]");
  await writeFile(path.join(__dirname,"../src/vanilla-common.json"),"{\n"+rows.join(",\n")+"\n}\n");
  console.log(`Scanned ${files} INIs and wrote ${rows.length} vanilla profiles.`);
}
if (!process.argv[2]) throw Error("Pass the vanilla StreamingAssets/original directory.");
scan(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
