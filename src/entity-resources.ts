import * as fs from "node:fs/promises";
import { basename, dirname, join, posix as path } from "node:path";
import { pathToFileURL } from "node:url";
import { Catalog,type CatalogFile } from "./catalog";
import { findBlender } from "./blend-export";
import { entityParts } from "./entity-model";
import type { parse } from "./ini";
import {cutoutResource,modelResources,resourceFiles,type ModelResource} from "./model-resources";

const formats = [".fbx",".obj",".blend"];
interface SourceFile {uri:string; rel:string; full:string; source:string}
export interface ModelSourceChoice {key:string; files:{id:string;label:string}[]; selected:string}

export async function siblingModels(anchor: CatalogFile) {
  const dir = dirname(anchor.full), stem = path.parse(basename(anchor.full)).name.toLowerCase();
  const entries = await fs.readdir(dir,{withFileTypes:true}).catch(()=>[]);
  return formats.flatMap(ext => entries.filter(e=>e.isFile() && e.name.toLowerCase()===stem+ext).map(e=>{
    const full = join(dir,e.name);
    return {full,rel:path.join(path.dirname(anchor.rel),e.name),uri:pathToFileURL(full).href,source:anchor.source};
  }));
}

export async function entityResourceSources(doc: ReturnType<typeof parse>, _uri:string, catalog:Catalog, overrides:Record<string,string> = {}, blenderPath?:string) {
  const models = doc.sections.find(s=>/^models$/i.test(s.name));
  const groups = new Map<string,SourceFile[]>(), choices:ModelSourceChoice[] = [];
  let blender: string | undefined, needsBlender = false;
  const targets = new Map<string,ModelResource>();
  if (models) for (const {mesh,part} of entityParts(doc,new Set())) {
    if (!mesh || part.primitive || /^dummy$/i.test(mesh.value)) continue;
    for (const resource of modelResources(mesh.section,models)) targets.set(resource.key,resource);
    const cutter=!part.collider && cutoutResource(mesh.section);
    if (cutter) targets.set(cutter.key,cutter);
  }
  for (const resource of targets.values()) {
    const refs=resourceFiles(catalog,resource);
    const checked = new Set<string>();
    for (const {file} of refs) {
      if (!file.full) continue;
      const directoryStem = join(dirname(file.full),path.parse(basename(file.full)).name);
      if (checked.has(directoryStem)) continue;
      checked.add(directoryStem);
      const files = await siblingModels(file);
      if (!files.length) continue;
      if (blender === undefined && files.some(f=>/\.blend$/i.test(f.full))) blender = await findBlender(blenderPath).catch(()=>"");
      const usable = files.filter(f=>blender || !/\.blend$/i.test(f.full));
      if (!usable.length) { needsBlender = true; continue; }
      groups.set(resource.key,usable);
      const selected=overrides[resource.key] ?? overrides[resource.stem];
      choices.push({key:resource.key,selected:usable.length>1 && usable.some(f=>f.uri===selected) ? selected : "",
        files:usable.map(f=>({id:f.uri,label:basename(f.full)}))});
      break;
    }
  }
  return {groups,choices,blender,needsBlender};
}
