import {campaignProblems} from "./campaign-problems";
import {launchWings} from "./scenario-systems";
import type {CatalogCache} from "./catalog-cache";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import {excludedDirectory} from "./content-files";
import { buildCatalog, Catalog, family,submodelNames, type IndexProgress } from "./catalog";
import {entityDocument,readEntityDefinition} from "./entity-selection";
import {Materials} from "./materials";
import {sensorAxes} from "./sensor-arcs";
import { MeshFiles } from "./meshes";
import { ignoredRules } from "./ini-edits";
import { isMesh, referenceContext } from "./references";
import { unityPropertyDiagnostics } from "./material-properties";
import { diagnostics } from "./features";
import {meshDiagnostics} from "./mesh-diagnostics";
import {colliderDiagnostics} from "./collider-diagnostics";
import {meshReuse} from "./mesh-reuse";
import {reuseDiagnostics} from "./mesh-reuse-actions";
import {StockAssets} from "./stock-assets";
import {looseObjCode,modelResources,resourceFiles} from "./model-resources";
import {modelResourcePath} from "./model-resource-path";
import {field,parse} from "./ini";
import { analysisScope, roots, type ContentRoot, type SearchOptions } from "./roots";
import {MissingEntries,type MissingSettings} from "./missing-entries";
import type { Diagnostic } from "vscode-languageserver";

export async function analysisIndexes(content:ContentRoot[],options:SearchOptions,project?:string,folders:string[]=[],cache?:CatalogCache,progress?:IndexProgress) {
  const scope=analysisScope(options,project,content,folders);
  const filtered=scope.active ? {index:new Catalog(options.dllMods),excludes:scope.excludes} : undefined;
  const full=await buildCatalog(content,options.dllMods,filtered,cache,progress);
  return {full,checked:filtered?.index ?? full,excludes:scope.excludes};
}
type Indexes=Awaited<ReturnType<typeof analysisIndexes>>;

async function looseObjDiagnostics(doc:ReturnType<typeof parse>,catalog:Catalog,meshes:MeshFiles,stock?:StockAssets) {
  const issues:Diagnostic[]=[], models=doc.sections.find(s=>/^models$/i.test(s.name));
  if (!models) return issues;
  const parts=submodelNames(doc);
  for (const section of doc.sections) {
    const main=section===models;
    const key=field(section,main?"resourcesroot":"rootmesh"), mesh=field(section,main?"resourcesmesh":"mesh");
    if (!key || key.repeated || !mesh || (!main && !parts.has(section.name.toLowerCase())) ||
        ignoredRules(doc.lines[key.line]).includes(looseObjCode)) continue;
    const roots=modelResources(section,models),target=roots.at(-1);
    if (!target || (!main && !field(section,"resourcesmeshfolder")?.value) || target.ext) continue;
    const obj=catalog.ordered(catalog.assets.get(target.key+".obj") ?? [])[0];
    if (!obj || resourceFiles(catalog,target).length) continue;
    if (!((await meshes.model(obj.file))?.objects.some(o=>o.name===mesh.value))) continue;
    if (await stock?.read("MeshExists",mesh.value,target.stem)) continue;
    if (!main && roots.length>1) {
      const primary=roots[0],files=resourceFiles(catalog,primary);
      let found=false;
      for (const {file} of files) {
        const model=await meshes.model(file);
        // An unreadable primary model can't establish that this fallback is needed.
        if (!model || model.objects.some(o=>o.name===mesh.value)) {found=true;break;}
      }
      if (found || (!files.length && await stock?.read("MeshExists",mesh.value,primary.stem))) continue;
    }
    const {file}=modelResourcePath(key.value);
    issues.push({code:looseObjCode,severity:1,source:"Sea Power INI",
      message:"Sea Power requires the .obj extension to load the loose model "+file+".obj for mesh '"+mesh.value+"'.",
      range:{start:{line:key.line,character:key.valueStart},end:{line:key.line,character:key.valueStart+file.length}}});
  }
  return issues;
}

async function searchArcDiagnostics(doc:ReturnType<typeof parse>,uri:string,catalog:Catalog,materials:Materials) {
  const code="search-radar-view-arcs";
  const entries=doc.entries.filter(e=>/^viewarcs$/i.test(e.name) && sensorAxes(e.value).some(Boolean) &&
    !ignoredRules(doc.lines[e.line]).includes(code));
  const issues:Diagnostic[]=[];
  if (!entries.length) return issues;
  const definitions=family(uri,doc)==="sensors.ini";
  const effective=doc.modifiers.length ? await entityDocument(doc.lines.join("\n"),uri,catalog,materials).catch(()=>doc) : doc;
  const files=new Map<string,Awaited<ReturnType<typeof readEntityDefinition>>>();
  for (const key of entries) {
    const section=effective.sections.find(s=>s.name.toLowerCase()===key.section?.name.toLowerCase());
    let type=field(section,"type")?.value;
    if (!definitions) {
      if (!/^sensorsystem\d+$/i.test(section?.name ?? "") || !/^radar$/i.test(type ?? "")) continue;
      const name=field(section,"systemname")?.value.toLowerCase();
      const file=catalog.ordered(catalog.references.get("sensors")?.get(name) ?? [])[0]?.file;
      if (!file) continue;
      if (!files.has(file.uri)) files.set(file.uri,await readEntityDefinition(file,catalog,materials));
      type=field(files.get(file.uri)?.sections.find(s=>s.name.toLowerCase()===name),"type")?.value;
    }
    if (/^search$/i.test(type ?? "")) issues.push({code,severity:2,source:"Sea Power INI",
      range:{start:{line:key.line,character:key.start},end:{line:key.line,character:key.start+key.name.length}},
      message:"ViewArcs restricts this Search radar to its mount’s field of view at each contact check. A narrow sector can sweep past contacts between checks."});
  }
  return issues;
}

// Batch analysis includes geometry. The editor schedules the same checks
// after normal diagnostics, and discards stale results between stages.
export async function checkGeometry(doc:ReturnType<typeof parse>,uri:string,index:Indexes,meshes:MeshFiles,
    stock:StockAssets|undefined,append:(issues:Diagnostic[])=>void,current=()=>true,warn:(message:string)=>void=()=>{}) {
  if (!doc.sections.some(s=>/^models$/i.test(s.name))) return;
  const packed=stock?.directory && !index.excludes(path.join(stock.directory,"StreamingAssets","original")) ? stock : undefined;
  try {
    if (current()) append(reuseDiagnostics(uri,doc,await meshReuse(doc,index.checked,meshes,packed)));
  } catch (error) {warn("Mesh reuse analysis skipped. "+String(error));}
  try {
    if (current()) append(await colliderDiagnostics(doc,index.checked,meshes,packed,current));
  } catch (error) {warn("Collider analysis skipped. "+String(error));}
}

export async function checkIni(doc:ReturnType<typeof parse>,uri:string,index:Indexes,missing:MissingEntries,meshes:MeshFiles,
    stock?:StockAssets,precision?:number,materials=new Materials(()=>undefined),geometry:"include"|"defer"="include") {
  const group=family(uri,doc);
  const wings=group==="mission"&&!doc.modifiers.length?await launchWings(doc,index.checked,materials):undefined;
  const result=diagnostics(doc,index.checked,uri,missing,index.full,precision,wings);
  if(group==="linear campaign") {
    const problems=await campaignProblems(doc,uri,index.checked,file=>materials.readIni(file));
    result.push(...problems.map(p=>p.issue));
  }
  result.push(...await searchArcDiagnostics(doc,uri,index.checked,materials));
  const packed=stock?.directory && !index.excludes(path.join(stock.directory,"StreamingAssets","original")) ? stock : undefined;
  const loose=await looseObjDiagnostics(doc,index.checked,meshes,packed);
  result.push(...loose);
  const looseLines=new Set(loose.map(d=>d.range.start.line));
  const looseSections=new Set(doc.entries.filter(k=>looseLines.has(k.line)).map(k=>k.section));
  result.push(...await meshDiagnostics(doc,index.checked,meshes,packed,looseSections));
  if (geometry==="include") await checkGeometry(doc,uri,index,meshes,stock,extra=>result.push(...extra));
  if (index.checked===index.full) return result;
  const ctx=referenceContext(doc,uri,index.full), allowed=referenceContext(doc,uri,index.checked);
  const models=new Map();
  for (const entry of doc.entries) {
    if (!isMesh(entry,ctx.meshColliders) || /[{}]/.test(entry.value) || ignoredRules(doc.lines[entry.line]).includes("missing-reference")) continue;
    const files=meshes.candidates(doc,entry,ctx);
    if (!files.some(ref=>ref.file.full && index.excludes(ref.file.full))) continue;
    if (!(await meshes.resolve(doc,uri,entry,index.full,ctx,models)).length ||
        (await meshes.resolve(doc,uri,entry,index.checked,allowed,models)).length) continue;
    result.push({code:"missing-reference",severity:3,source:"Sea Power INI",
      message:"Mesh '"+entry.value+"' was found only in imports excluded from static analysis.",
      range:{start:{line:entry.line,character:entry.valueStart},end:{line:entry.line,character:entry.valueStart+entry.value.length}}});
  }
  return result;
}

async function* analysisFiles(directory: string,excludes:(dir:string)=>boolean): AsyncGenerator<string> {
  if (excludes(directory)) return;
  const entries = await fs.readdir(directory, { withFileTypes: true });
  for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name);
    if (entry.isFile() && /\.(ini|mat)$/i.test(entry.name)) yield file;
    else if (entry.isDirectory() && !excludedDirectory(entry.name,file)) yield* analysisFiles(file,excludes);
  }
}

export async function analyze(args: string[], settings: SearchOptions & {missingEntries?:MissingSettings; exportPrecision?:number}, report: (file: string, issues: Diagnostic[]) => void,
  cancelled = () => false, workspaceIndex?:Indexes,stockReader?:StockAssets,progress?:IndexProgress) {
  const vanilla = args.length === 1 && args[0] === "--vanilla";
  if (!vanilla && (!args.length || args.some(a => a.startsWith("--"))))
    throw Error("Usage: pnpm run analyze --vanilla | <project-directory> [...]");
  let directories = vanilla ? [] : args.map(d => path.resolve(d));
  const search = vanilla ? { ...settings, imports:undefined, search: { game:true, installedMods:false, workshop:false, userMods:false, localMods:false } } : settings;
  const content = vanilla || !workspaceIndex ? await roots(search, directories.map(d => ({uri:pathToFileURL(d).href}))) : [];
  if (vanilla) directories = content.filter(r => r.source === "Vanilla").map(r => r.dir);
  if (!directories.length) throw Error("Cannot find the vanilla original directory. Set seapowerIni.gameDirectory in VS Code or SEA_POWER_DIR in the terminal.");
  const index=(!vanilla && workspaceIndex) || await analysisIndexes(content,search,directories[0],directories,undefined,progress);
  const resolver=new Materials(()=>undefined);
  const meshes=new MeshFiles(), missing=new MissingEntries(settings.missingEntries);
  const seen = new Set<string>(), totals = [0,0,0,0,0];
  let skipped = 0, materials = 0;
  const stock=stockReader ?? new StockAssets();
  const original=content.find(r=>r.source==="Vanilla");
  if (!stockReader && original) stock.directory=path.resolve(original.dir,"../..");
  try {
    for (const directory of directories) {
      for await (const file of analysisFiles(directory,index.excludes)) {
        if (cancelled()) throw Error("Analysis cancelled.");
        if (seen.has(file)) continue;
        progress?.(path.basename(file),seen.size);
        seen.add(file);
        let text: string;
        try { text = await fs.readFile(file, "utf8"); }
        catch (error) {
          skipped++;
          report(file,[{ range:{start:{line:0,character:0},end:{line:0,character:0}}, severity:1, code:"read-file", source:"Sea Power INI", message:error.message }]);
          continue;
        }
        const isMaterial = /\.mat$/i.test(file);
        if (isMaterial) materials++;
        const issues = isMaterial ? unityPropertyDiagnostics(text) : await checkIni(parse(text),pathToFileURL(file).href,index,missing,meshes,stock,settings.exportPrecision,resolver);
        for (const issue of issues) totals[issue.severity]++;
        // Keep totals exact. Batch analysis of vanilla reference tables can
        // otherwise emit tens of thousands of identical hints for one file.
        const precision=vanilla && issues.filter(d=>d.code==="export-precision");
        if (precision && precision.length>1) {
          report(file,[...issues.filter(d=>d.code!=="export-precision"),{
            ...precision[0],code:"export-precision-summary",
            message:precision.length+" values exceed export precision. Open this file to inspect individual values."
          }]);
        } else if (issues.length) report(file, issues);
      }
    }
  } finally { if (!stockReader) stock.close(); }
  return { exitCode:skipped ? 2 : totals[1] ? 1 : 0,
    summary:`Analyzed ${seen.size-skipped-materials} INIs${materials ? " and "+materials+" material files" : ""}: ${totals[1]} errors, ${totals[2]} warnings, ${totals[3]} informational, ${totals[4]} hints. Skipped ${skipped} unreadable files.` };
}
