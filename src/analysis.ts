import * as fs from "node:fs/promises";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { buildCatalog, Catalog, excluded } from "./catalog";
import { MeshFiles } from "./meshes";
import { ignoredRules } from "./ini-edits";
import { isMesh, referenceContext } from "./references";
import { unityPropertyDiagnostics } from "./material-properties";
import { diagnostics } from "./features";
import { parse } from "./ini";
import { analysisScope, roots, type ContentRoot, type SearchOptions } from "./roots";
import {MissingEntries,type MissingSettings} from "./missing-entries";
import type { Diagnostic } from "vscode-languageserver";

export async function analysisIndexes(content:ContentRoot[],options:SearchOptions,project?:string,folders:string[]=[]) {
  const scope=analysisScope(options,project,content,folders);
  const filtered=scope.active ? {index:new Catalog(options.dllMods),excludes:scope.excludes} : undefined;
  const full=await buildCatalog(content,options.dllMods,filtered);
  return {full,checked:filtered?.index ?? full,excludes:scope.excludes};
}
type Indexes=Awaited<ReturnType<typeof analysisIndexes>>;

export async function checkIni(doc:ReturnType<typeof parse>,uri:string,index:Indexes,missing:MissingEntries,meshes:MeshFiles) {
  const result=diagnostics(doc,index.checked,uri,missing,index.full);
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
    else if (entry.isDirectory() && !entry.name.startsWith(".") && !excluded.has(entry.name)) yield* analysisFiles(file,excludes);
  }
}

export async function analyze(args: string[], settings: SearchOptions & {missingEntries?:MissingSettings}, report: (file: string, issues: Diagnostic[]) => void,
  cancelled = () => false, workspaceIndex?:Indexes) {
  const vanilla = args.length === 1 && args[0] === "--vanilla";
  if (!vanilla && (!args.length || args.some(a => a.startsWith("--"))))
    throw Error("Usage: pnpm run analyze --vanilla | <project-directory> [...]");
  let directories = vanilla ? [] : args.map(d => path.resolve(d));
  const search = vanilla ? { ...settings, imports:undefined, search: { game:true, installedMods:false, workshop:false, userMods:false, localMods:false } } : settings;
  const content = vanilla || !workspaceIndex ? await roots(search, directories.map(d => ({uri:pathToFileURL(d).href}))) : [];
  if (vanilla) directories = content.filter(r => r.source === "Vanilla").map(r => r.dir);
  if (!directories.length) throw Error("Cannot find the vanilla original directory. Set seapowerIni.gameDirectory in VS Code or SEA_POWER_DIR in the terminal.");
  const index=(!vanilla && workspaceIndex) || await analysisIndexes(content,search,directories[0],directories);
  const meshes=new MeshFiles(), missing=new MissingEntries(settings.missingEntries);
  const seen = new Set<string>(), totals = [0,0,0,0,0];
  let skipped = 0, materials = 0;
  for (const directory of directories) {
    for await (const file of analysisFiles(directory,index.excludes)) {
      if (cancelled()) throw Error("Analysis cancelled.");
      if (seen.has(file)) continue;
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
      const issues = isMaterial ? unityPropertyDiagnostics(text) : await checkIni(parse(text),pathToFileURL(file).href,index,missing,meshes);
      for (const issue of issues) totals[issue.severity]++;
      if (issues.length) report(file, issues);
    }
  }
  return { exitCode:skipped ? 2 : totals[1] ? 1 : 0,
    summary:`Analyzed ${seen.size-skipped-materials} INIs${materials ? " and "+materials+" material files" : ""}: ${totals[1]} errors, ${totals[2]} warnings, ${totals[3]} informational, ${totals[4]} hints. Skipped ${skipped} unreadable files.` };
}
