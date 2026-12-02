import {type Diagnostic} from "vscode-languageserver";
import {type Catalog} from "./catalog";
import {field, type IniSection, type parse} from "./ini";
import {ignoredRules} from "./ini-edits";
import {type MeshFiles, type parseObj} from "./meshes";
import {modelResources, resourceFiles} from "./model-resources";
import {type StockAssets} from "./stock-assets";
import {submodelOrder} from "./submodel-order";

export async function meshDiagnostics(doc:ReturnType<typeof parse>,catalog:Catalog,meshes:MeshFiles,stock?:StockAssets, skip:ReadonlySet<IniSection>=new Set()) {
  const issues:Diagnostic[]=[], models=doc.sections.find(s=>/^models$/i.test(s.name));
  if (!models || doc.modifiers.some(m=>/^(copy|alias|extend|prepend)$/.test(m.name))) return issues;
  const {registered}=submodelOrder(doc);
  const cache=new Map<string,Promise<ReturnType<typeof parseObj>>>();
  for (const section of doc.sections) {
    if (skip.has(section)) continue;
    const root=section===models;
    if (!root && !registered.has(section.name.toLowerCase())) continue;
    const key=field(section,root ? "resourcesmesh" : "mesh");
    if (!key?.value || key.repeated || /[{}]/.test(key.value) || /^dummy$/i.test(key.value) ||
        ignoredRules(doc.lines[key.line]).includes("missing-prefab-mesh")) continue;
    const roots=modelResources(section,models);
    if (!roots.length) continue;
    let missing=true;
    for (const r of roots) {
      const files=resourceFiles(catalog,r);
      for (const {file} of files) {
        if (/\.blend$/i.test(file.full)) { missing=false; break; }
        if (!cache.has(file.uri)) cache.set(file.uri,meshes.model(file));
        const model=await cache.get(file.uri);
        if (!model || model.objects.some(o=>o.name===key.value)) { missing=false; break; }
      }
      if (!missing) break;
      if (r.ext===".obj" ? !files.length : (await stock?.read("MeshExists",key.value,r.stem))!==false) {
        missing=false; break;
      }
    }
    if (!missing) continue;
    const scopes=roots.map(r=>r.key), owners=await stock?.read("MeshOwners",key.value,"");
    issues.push({code:"missing-prefab-mesh",severity:1,source:"Sea Power INI",
      range:{start:{line:key.line,character:key.valueStart},end:{line:key.line,character:key.valueStart+key.value.length}},
      message:"Mesh '"+key.value+"' was not found in "+scopes.join(" or ")+".",
      data:{name:key.value,section:section.name,scopes,owners:owners ?? []}});
  }
  return issues;
}
