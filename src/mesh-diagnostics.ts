import {type Diagnostic} from "vscode-languageserver";
import {type Catalog,type CatalogFile} from "./catalog";
import {field, type IniSection, type parse} from "./ini";
import {ignoredRules} from "./ini-edits";
import {type MeshFiles} from "./meshes";
import {modelResources, resourceFiles} from "./model-resources";
import {type StockAssets} from "./stock-assets";
import {submodelOrder} from "./submodel-order";
import {posix as path} from "node:path";

async function findObjOwners(catalog:Catalog,meshes:MeshFiles,wanted:Set<string>) {
  const found=new Map<string,string[]>();
  const files:CatalogFile[]=[];
  for (const [rel,refs] of catalog.assets) {
    if (!rel.endsWith(".obj") || /[,#;\r\n]/.test(rel)) continue;
    const file=catalog.ordered(refs)[0]?.file;
    if (file && file.source!=="Unity mirror") files.push(file);
  }
  for (let i=0; i<files.length; i+=6) {
    const batch=files.slice(i,i+6);
    const names=await Promise.all(batch.map(file=>meshes.objNames(file)));
    for (const [j,objects] of names.entries()) {
      if (!objects) continue;
      const file=batch[j];
      const owner=file.source==="Resources" ? file.rel.slice(0,-4) : file.rel;
      for (const name of wanted) if (objects.has(name)) {
        if (!found.has(name)) found.set(name,[]);
        found.get(name).push(owner);
      }
    }
  }
  return found;
}

export async function meshDiagnostics(doc:ReturnType<typeof parse>,catalog:Catalog,meshes:MeshFiles,stock?:StockAssets, skip:ReadonlySet<IniSection>=new Set()) {
  const issues:Diagnostic[]=[], models=doc.sections.find(s=>/^models$/i.test(s.name));
  if (!models || doc.modifiers.some(m=>/^(copy|alias|extend|prepend)$/.test(m.name))) return issues;
  const {registered}=submodelOrder(doc);
  const cache=new Map<string,Promise<Set<string> | undefined>>();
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
      // An explicit loose path selects a single file in content-root order.
      const resolved=r.ext===".obj" && catalog.assets.has(r.key) ? files.slice(0,1) : files;
      for (const {file} of resolved) {
        if (/\.blend$/i.test(file.full)) { missing=false; break; }
        if (!cache.has(file.uri)) cache.set(file.uri,/\.obj$/i.test(file.full) ? meshes.objNames(file) :
          meshes.model(file).then(model=>model && new Set<string>(model.objects.map(o=>o.name))));
        const names=await cache.get(file.uri);
        if (!names || names.has(key.value)) { missing=false; break; }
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
  if (issues.length) {
    const loose=await findObjOwners(catalog,meshes,new Set(issues.map(d=>d.data.name)));
    for (const issue of issues) {
      const {scopes,name}=issue.data;
      const folders=new Set(scopes.map((scope:string)=>path.dirname(scope)));
      const nearby=(owner:string)=>folders.has(path.dirname(owner.toLowerCase()));
      const owners=[...new Set<string>([...loose.get(name) ?? [],...issue.data.owners])]
        .filter(owner=>!scopes.includes(owner.toLowerCase()))
        .sort((a,b)=>Number(nearby(b))-Number(nearby(a)) || a.localeCompare(b));
      issue.data.owners=owners;
      if (owners.length) issue.message+=" Found in "+owners.join(", ")+".";
    }
  }
  return issues;
}
