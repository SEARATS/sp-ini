import * as fs from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { roots } from "./roots";
import {analysisIndexes,checkIni} from "./analysis";
import {defaultMissingEntries} from "./missing-entries";
import {StockAssets} from "./stock-assets";
import { parse } from "./ini";
import { exact, inspect } from "./features";
import { tokens, isMesh, meshColliderSections } from "./references";
import { MeshFiles } from "./meshes";

async function modDirectory(file) {
  const parent = path.dirname(file);
  for (let dir = parent; dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if ((await fs.stat(path.join(dir, "_info.ini")).catch(() => null))?.isFile()) return dir;
  }
  return parent;
}

async function main(args) {
  const [input, lineText, workspace] = args;
  if (!input || args.length > 3 || (lineText !== undefined && !/^[1-9]\d*$/.test(lineText)))
    throw Error("Usage: node pspad.js <file.ini> [line-number [mod-folder]]");
  const file = path.resolve(input), uri = pathToFileURL(file).href;
  const doc = parse(await fs.readFile(file, "utf8"));
  const dir = workspace ? path.resolve(workspace) : await modDirectory(file);
  const content=await roots({}, [{ uri: pathToFileURL(dir).href }]);
  const index=await analysisIndexes(content,{},dir,[dir]);
  const catalog=index.full, meshes=new MeshFiles();
  const line = Number(lineText) - 1;
  const entry = doc.entries.find(k => k.line === line);
  const directive = doc.modifiers.find(m => m.line === line);
  const items = entry ? tokens(entry.value, entry.valueStart) : directive ? tokens(directive.args, directive.argsStart) : [];
  const emit = (name, row, col, message) => console.log(name + "|" + (row + 1) + "|" + (col + 1) + "| " + message);
  for (const token of items) {
    const refs = entry && isMesh(entry, meshColliderSections(doc)) ? await meshes.resolve(doc, uri, entry, catalog) :
      exact(inspect(doc, uri, { line, character: token.start }, catalog));
    for (const ref of refs) {
      if (ref.file) emit(fileURLToPath(ref.file.uri), ref.line, ref.start, "Definition of " + token.name);
    }
  }
  // PSPad reads saved files and uses the default editor settings.
  const stock=new StockAssets();
  const vanilla=content.find(root=>root.source==="Vanilla");
  if (vanilla) stock.directory=path.resolve(vanilla.dir,"../..");
  const issues=await checkIni(doc,uri,index,defaultMissingEntries,meshes,stock).finally(()=>stock.close());
  const labels = ["", "Error", "Warning", "Information", "Hint"];
  for (const issue of issues) emit(file, issue.range.start.line, issue.range.start.character, labels[issue.severity] + ": " + issue.message);
  console.log(issues.length + " diagnostics.");
  return issues.some(issue => issue.severity === 1) ? 1 : 0;
}
main(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(error => {
  console.error(error.message);
  process.exitCode = 2;
});
