// pnpm run scan:common <Sea Power_Data/StreamingAssets/original> [ILSpy project directory]
import {readdir,readFile,writeFile} from "node:fs/promises";
import * as path from "node:path";
import {family} from "../src/catalog";
import {parse} from "../src/ini";
import {scanMissingSchema,type MissingSchema} from "./missing-schema";
import {VanillaUsage} from "../src/vanilla-usage";

// Keep the defaults visible in VS Code Settings and available to standalone clients.
async function writeMissingSettings(profiles:ReturnType<VanillaUsage["commonProfiles"]>) {
  const file=path.join(__dirname,"../package.json");
  const manifest=(await readFile(file,"utf8")).replaceAll("\r\n","\n");
  const evidenceFile=path.join(__dirname,"missing-schema.json");
  const candidates=new Map<string,Set<string>>();
  for (const [profile,[,rows]] of Object.entries(profiles)) {
    if (!/^(aircraft|biologic|vessels|land_units)(\/|$)/.test(profile)) continue;
    for (const [name,,keys] of rows) {
      const id=name.toLowerCase(),fields=candidates.get(id) ?? new Set<string>();
      for (const key of Object.keys(keys)) fields.add(key.toLowerCase());
      candidates.set(id,fields);
    }
  }
  let schema:MissingSchema;
  if (process.argv[3]) {
    schema=await scanMissingSchema(process.argv[3],candidates);
    await writeFile(evidenceFile,JSON.stringify(schema,null,2)+"\n");
  } else schema=JSON.parse(await readFile(evidenceFile,"utf8"));
  const previous=JSON.parse(manifest).contributes.configuration.properties;
  const levels=["off","hint","information","warning","error"];
  const generated=[];
  for (const [profile,[files,rows]] of Object.entries(profiles)) {
    const [family,type="untyped"]=profile.split("/");
    if (!["aircraft","vessels","land_units","biologic"].includes(family)) continue;
    const sections:string[]=[],properties:string[]=[];
    for (const [section,count,keys] of rows) {
      const verified=schema.sections[section.toLowerCase()];
      if (!verified || count<20 || /[\d{}]/.test(section)) continue;
      if (count/files>=0.98) sections.push(section);
      for (const [name,total] of Object.entries(keys))
        if (total/count>=0.98 && verified.includes(name.toLowerCase()) && !/[\d{}]/.test(name) &&
            !(family==="aircraft" && schema.ignoredAircraft.includes((section+"/"+name).toLowerCase()))) properties.push(section+"/"+name);
    }
    for (const [kind,names] of Object.entries({sections,properties})) {
      const key=`seapowerIni.missingEntries.${family}.${type}.${kind}`;
      const entries=Object.fromEntries(names.map(name=>[name,"warning"]));
      // Keep curated severities for rules that still have stock and reader evidence.
      for (const [name,level] of Object.entries(previous[key]?.default ?? {}))
        if (Object.hasOwn(entries,name) && typeof level==="string" && levels.includes(level)) entries[name]=level;
      const group=type==="untyped" ? `${family} files without UnitType` : `${type} units`;
      const example=kind==="sections" ? "Physics" : "Physics/Displacement";
      const schema={type:"object",scope:"window",markdownDeprecationMessage:"Manage these rules in [Missing Entry Rules](command:seapower-ini.missingRules). Existing values are still used.",description:`Severity for missing ${kind} in ${group}. Edit or add a rule by name, for example ${example}. Choose off to disable it.`,
        additionalProperties:{type:"string",enum:levels},default:entries};
      generated.push("        "+JSON.stringify(key)+": "+JSON.stringify(schema,null,2).replaceAll("\n","\n        ")+",\n");
    }
  }
  const anchor='        "seapowerIni.unitHints.enabled":';
  if (!manifest.includes(anchor)) throw Error("Cannot locate INI settings in package.json.");
  const clean=manifest.replace(/^        "seapowerIni\.missingEntries\.[^"]+": \{\n[\s\S]*?^        \},\n/gm,"");
  await writeFile(file,clean.replace(anchor,()=>generated.join("")+anchor));
}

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
  await writeMissingSettings(profiles);
  console.log(`Scanned ${files} INIs and wrote ${rows.length} vanilla profiles.`);
}
if (!process.argv[2]) throw Error("Pass the vanilla StreamingAssets/original directory.");
scan(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
