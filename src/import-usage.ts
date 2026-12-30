import * as path from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {family,normalize,uriKey,type Catalog,type CatalogFile} from "./catalog";
import type {Materials} from "./materials";
import type {MeshFiles} from "./meshes";
import {isMesh,reference,referenceContext,tokens} from "./references";

interface ImportExample {
  kind:"direct"|"indirect"|"ambiguous";
  steps:{uri:string;label:string;line:number}[];
  value:string;
}
export interface ImportUsage {direct:number; indirect:number; ambiguous:number; examples:ImportExample[]}

function projectOwner(project:string,donors:string[]) {
  const key=(p:string)=>process.platform==="win32" ? p.toLowerCase() : p;
  const owners=new Map([project,...donors].map(dir=>[key(path.resolve(dir)),dir]));
  return (file:string)=>{
    for (let dir=path.dirname(file);;dir=path.dirname(dir)) {
      const match=owners.get(key(dir));
      if (match) return match;
      if (dir===path.dirname(dir)) return;
    }
  };
}

export function importData(project:string,donors:string[],catalog:Catalog) {
  const owner=projectOwner(project,donors), listed=new Set(donors),available=new Set<string>();
  for (const file of catalog.filesByUri.values()) {
    const dir=owner(file.full);
    if (!listed.has(dir) || available.has(dir)) continue;
    const name=path.basename(file.full).toLowerCase();
    if (name.endsWith(".ini")) {
      if (name==="_info.ini") continue;
      const symbols=catalog.symbolFiles.get(uriKey(file.uri));
      if (!symbols || !(symbols.headers.length || symbols.bases.length || symbols.words.size)) continue;
    } else if (path.dirname(file.rel)==="." && /^(?:readme(?:[._ -].*)?|enabled\.txt|(?:thumbnail|preview|workshop_preview|cover)\.(?:jpg|jpeg|png)|sp-ini-models\.json)$/i.test(name)) continue;
    available.add(dir);
  }
  for (const file of catalog.dllMods.files.keys()) {
    const dir=owner(file);
    if (listed.has(dir)) available.add(dir);
  }
  return [...available];
}

export async function importUsage(project:string,donors:string[],catalog:Catalog,materials:Materials,meshes:MeshFiles,
  opened:Iterable<string>,cancelled:()=>boolean) {
  const usage=new Map<string,ImportUsage>(),owner=projectOwner(project,donors);
  const queue:CatalogFile[]=[],seen=new Set<string>();
  // First visit is a shortest definite trail from the project. Keep one parent per INI.
  type Origin={file:CatalogFile;line:number};
  const parent=new Map<string,Origin>();
  function enqueue(file:CatalogFile,via?:Origin) {
    const id=uriKey(file.uri);
    if (/\.ini$/i.test(file.rel) && !seen.has(id)) {
      seen.add(id);
      if (via) parent.set(id,via);
      queue.push(file);
    }
  }
  function trail(origin:Origin) {
    const steps:ImportExample["steps"]=[];
    for (let step=origin;step;step=parent.get(uriKey(step.file.uri))) {
      const {file,line}=step,dir=owner(file.full);
      const label=path.relative(dir===project ? project : path.dirname(dir),file.full);
      steps.push({uri:file.uri,line,label});
    }
    return steps.reverse();
  }
  for (const file of catalog.filesByUri.values()) if (/\.ini$/i.test(file.rel) && owner(file.full)===project) enqueue(file);
  for (const uri of opened) if (uri.startsWith("file:")) {
    const full=fileURLToPath(uri);
    if (owner(full)===project) enqueue({uri,full,rel:path.relative(project,full),source:"Workspace"});
  }
  for (const file of queue) {
    if (cancelled()) break;
    const doc=await materials.readIni(file);
    if (!doc) continue;
    const from=owner(file.full),ctx=referenceContext(doc,file.uri,catalog),models=new Map(),group=family(file.rel,doc);
    function record(refs, line:number, value:string) {
      const matches=catalog.preferred(refs);
      const targets=new Set<string>();
      for (const ref of matches) targets.add(ref.file.full ? owner(ref.file.full) : from);
      for (const dir of targets) {
        if (!dir || dir===from || dir===project) continue;
        const used:ImportUsage=usage.get(dir) ?? {direct:0,indirect:0,ambiguous:0,examples:[]};
        const kind=targets.size>1 ? "ambiguous" : from===project ? "direct" : "indirect";
        used[kind]++;
        // Keep at least one of each kind even when the first four matches were direct.
        const examples=used.examples;
        if (examples.length<4) examples.push({kind,steps:trail({file,line}),value});
        else if (!examples.some(e=>e.kind===kind)) {
          const duplicate=examples.findIndex((e,i)=>examples.findIndex(other=>other.kind===e.kind)!==i);
          examples[duplicate]={kind,steps:trail({file,line}),value};
        }
        usage.set(dir,used);
      }
      // Follow definite INI dependencies once, including links between files in a donor.
      if (matches.length && matches.every(ref=>ref.file.uri===matches[0].file.uri) && matches[0].file.full && owner(matches[0].file.full))
        enqueue(matches[0].file,{file,line});
    }
    for (const mod of doc.modifiers.filter(m=>/^(alias|copy|extend|prepend)$/.test(m.name))) {
      for (const t of tokens(mod.args,mod.argsStart)) {
        const rel=normalize(t.name);
        const refs=catalog.paths.get(rel) ?? catalog.paths.get(path.posix.join(ctx.folder,rel)) ?? [];
        record(refs.filter(ref=>uriKey(ref.file.uri)!==uriKey(file.uri)),mod.line,t.name);
      }
    }
    for (const entry of doc.entries) {
      if (cancelled()) return Object.fromEntries(usage);
      const mod=entry.section && catalog.dllMods.key(group,entry.section.name,entry.name.toLowerCase(),entry.section);
      if (mod && catalog.dllMods.enabled(mod.profile)) {
        const providers=[...catalog.dllMods.files].filter(([,profile])=>profile===mod.profile).map(([full])=>({
          file:{uri:pathToFileURL(full).href,full,source:"DLL",rel:path.basename(full)}}));
        record(providers,entry.line,entry.name);
      }
      if (/[{}]/.test(entry.value)) continue;
      if (isMesh(entry,ctx.meshColliders) && !/\.(obj|fbx)$/i.test(entry.value)) {
        // Local meshes cannot introduce an import. Avoid reading geometry for those.
        if (meshes.candidates(doc,entry,ctx).some(ref=>ref.file.full && owner(ref.file.full)!==from)) {
          record(await meshes.resolve(doc,file.uri,entry,catalog,ctx,models),entry.line,entry.value);
        }
      } else for (const t of tokens(entry.value,entry.valueStart)) record(reference(entry,t.name,ctx).refs,entry.line,t.name);
    }
  }
  return Object.fromEntries(usage);
}
