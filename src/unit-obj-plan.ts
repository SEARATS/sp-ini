import {posix as path} from "node:path";
import type {Catalog,CatalogFile} from "./catalog";
import {entityParts} from "./entity-model";
import type {entityResourceSources} from "./entity-resources";
import {paintTexture,type Appearance} from "./entity-selection";
import {field,type parse} from "./ini";
import {baseTint} from "./material-color";
import type {Materials} from "./materials";
import type {MeshFiles} from "./meshes";
import {modelResources} from "./model-resources";
import {appearanceFile} from "./part-material";
import {materialFolder} from "./references";

interface Assignment {
  mesh:string;
  name:string;
  tint?:ReturnType<typeof baseTint>;
  texture?:string;
}
export interface UnitObjPlan {
  models:{file:string;assignments:Assignment[]}[];
  notes:string[];
}

// Resolve loose source files in the language server, where the preview's
// catalog, open INIs and selected appearance are available. No unpacking.
export async function unitObjPlan(doc:ReturnType<typeof parse>,uri:string,catalog:Catalog,meshes:MeshFiles,materials:Materials,
    paint:Appearance,sources:Awaited<ReturnType<typeof entityResourceSources>>):Promise<UnitObjPlan> {
  const warnings=new Set<string>(),parts=entityParts(doc,warnings);
  const root=parts[0]?.mesh?.section??doc.sections.find(s=>/^models$/i.test(s.name));
  const models=new Map<string,Assignment[]>(),names=new Map<string,Set<string>>();
  const cache=new Map<string,Awaited<ReturnType<Materials["materialData"]>>>();
  for(const {mesh,material,part} of parts) {
    if(!root||!mesh||part.primitive||part.collider||/^dummy$/i.test(mesh.value))continue;
    let file:CatalogFile;
    for(const resource of modelResources(mesh.section,root)) {
      const selected=sources.choices.find(c=>c.key===resource.key)?.selected;
      const source=sources.groups.get(resource.key)?.find(f=>!selected||selected===f.uri);
      if(!source||!/[.]obj$/i.test(source.full))continue;
      if(!names.has(source.uri)) {
        const model=await meshes.model(source,undefined,true);
        names.set(source.uri,new Set(model?.objects.filter(o=>o.faces.length).map(o=>o.name)));
      }
      if(names.get(source.uri).has(mesh.value)){file=source;break;}
    }
    const label="["+mesh.section.name+"] "+mesh.value;
    if(!file){warnings.add(label+" · No matching face group in a selected loose OBJ.");continue;}
    if(!models.has(file.full))models.set(file.full,[]);
    if(!material?.value){warnings.add(label+" · No unit material.");continue;}
    const mat=materials.materialFile(material,doc,uri,catalog);
    if(mat&&!cache.has(mat.uri))cache.set(mat.uri,await materials.materialData(mat,catalog));
    const data=mat&&cache.get(mat.uri);
    const note=(message:string)=>warnings.add(label+" · "+material.value+" · "+message);
    if(!data?.doc)note("Material unavailable as a loose file.");
    const override=field(mesh.section,"materialtexturediffuse")?.value;
    const appearance=paintTexture(paint,part.id,material.value.toLowerCase()===parts[0].material?.value.toLowerCase());
    let texture:CatalogFile;
    for(const image of [appearance,override&&path.join(materialFolder(mesh.section,root),override)]) {
      if(!image)continue;
      texture=appearanceFile(image,catalog);
      if(texture)break;
      note("Missing override "+image+". Trying the next base color.");
    }
    if(!texture&&data) {
      const main=materials.diffuseMap(data.maps);
      texture=main?.file;
      if(main&&!texture)note("Missing base color "+main.key.value);
    }
    const extra=data?.doc?.sections.filter(s=>/^(textures|properties)$/i.test(s.name))
      .flatMap(s=>s.keys.map(k=>k.name)).filter(k=>!/^_(BaseMap|BaseColorMap|MainTex|Color|BaseColor)$/i.test(k));
    if(extra?.length)note("Skipped shader properties: "+extra.join(", "));
    const assignments=models.get(file.full);
    const existing=assignments.find(a=>a.mesh===mesh.value);
    const assignment={mesh:mesh.value,name:material.value,texture:texture?.full,tint:baseTint(data?.doc)};
    if(!existing)assignments.push(assignment);
    else if(JSON.stringify(assignment)!==JSON.stringify(existing))note("Shared mesh with different paints. Kept the first assignment.");
  }
  return {models:Array.from(models,([file,assignments])=>({file,assignments})),notes:[...warnings]};
}
