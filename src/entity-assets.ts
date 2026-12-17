import { posix as path } from "node:path";
import { createHash } from "node:crypto";
import { setImmediate as yieldToIO } from "node:timers/promises";
import { PNG } from "pngjs";
import { Catalog, uriKey } from "./catalog";
import { usesAirbaseRadarAtlas } from "./kitbash-material-key";
import {modelResources,type ModelResource} from "./model-resources";
import { Materials } from "./materials";
import { MeshFiles } from "./meshes";
import {stockPaint} from "./material-paint";
import { materialFolder } from "./references";
import { appearanceTexture, partDiffuse } from "./part-material";
import { StockAssets, stockHierarchies, stockMeshNode } from "./stock-assets";
import {flightSection,type SectionTargets} from "./section-targets";
import { field, entityParts, entityObjects, type EntityScene, type EntityChunk } from "./entity-model";
import { entityResourceSources } from "./entity-resources";
import { type parse } from "./ini";
import { readEntityDefinition, paintTexture, type Appearance } from "./entity-selection";
import { entitySpins } from "./entity-spins";
import { resolveSensorArcs } from "./sensor-arcs";
import { entityParticles } from "./entity-particles";
import { elevatorTravel } from "./elevator-travel";
import { airGroupPerformance } from "./flight-speeds";
import { flightDeckLayout } from "./flight-traffic";
import {silhouettePart} from "./silhouette";

async function previewTexture(image: PNG, opaque: boolean): Promise<EntityScene["textures"][number]> {
  let alpha: "opaque" | "cutout" | "blend" = "opaque";
  if (!opaque) for (let i=3;i<image.data.length;i+=4) {
    const a = image.data[i];
    if (a > 0 && a < 255) { alpha = "blend"; break; }
    if (!a) alpha = "cutout";
  }
  const output = new PNG({width:image.width,height:image.height});
  output.data=image.data;
  const chunks:Buffer[]=[];
  await new Promise<void>((resolve,reject)=>{
    output.on("data",chunk=>chunks.push(chunk)).once("end",resolve).once("error",reject);
    output.pack();
  });
  return {png:Buffer.concat(chunks).toString("base64"),alpha};
}

// Once per unique buffer in this build. Repeated parts already reference its scene index.
export function reusePreviewAsset(chunk:EntityChunk, known:Set<string>):EntityChunk {
  if (chunk.kind==="parts" || !chunk.data) return chunk;
  const hash = createHash("sha256").update(chunk.kind);
  if (chunk.kind==="geometry") {
    hash.update(chunk.data.positions).update("|").update(chunk.data.uvs).update("|").update(chunk.data.normals ?? "");
  } else hash.update(chunk.data.alpha).update(chunk.data.png);
  const digest=hash.digest("hex");
  return {...chunk,digest,...(known.has(digest) ? {data:undefined} : {})};
}

export async function carrierAircraft(doc:ReturnType<typeof parse>,paint:Appearance,catalog:Catalog,materials:Materials,signal:AbortSignal) {
  const variant=paint?.selected ?? paint?.defaults;
  const group=/^true$/i.test(field(variant,"customairgroup")?.value) ? variant : doc.sections.find(s=>/^airgroup$/i.test(s.name));
  const profiles=[];
  for (const key of group?.keys ?? []) {
    if (!key.value.split("|").some(s=>Number(s.split(",")[1])>0)) continue;
    const file=catalog.ordered(catalog.paths.get("aircraft/"+key.name.toLowerCase()+".ini") ?? [])[0]?.file;
    if (!file) continue;
    signal.throwIfAborted();
    const profile=airGroupPerformance(key.name,await readEntityDefinition(file,catalog,materials));
    if (profile) profiles.push(profile);
  }
  return profiles;
}

import {hullPhysics} from "./hull-lift";
import {extent,levels,note,sizeMismatch,worldMatrix} from "./preview-notes";

export async function entityAssets(doc: ReturnType<typeof parse>, uri: string, catalog: Catalog, meshes: MeshFiles, materials: Materials, stock: StockAssets, paint: Appearance, resources: Awaited<ReturnType<typeof entityResourceSources>>, signal:AbortSignal, emit?: (chunk:EntityChunk)=>Promise<void>, watch?:(uri:string)=>void, mode?:SectionTargets|"silhouette"|"kitbash", onGeometry?:(done:number,total:number)=>void, checkLods=false, stage?:(message:string)=>Promise<void>) {
  const hover=typeof mode==="object" ? mode : undefined;
  const warnings = new Set<string>();
  const definitions = entityParts(doc,warnings), models = definitions[0].mesh?.section || doc.sections.find(s=>/^models$/i.test(s.name));
  const scene: EntityScene = {parts:[],geometry:[],textures:[],warnings:[]};
  const physics=doc.sections.find(s=>/^physics$/i.test(s.name));
  if (!mode && (/\/vessels\//i.test(uri) || field(physics,"liftfactor"))) scene.hull=hullPhysics(physics);
  const hoverSection=hover?.id, flightHover=flightSection.test(hoverSection ?? "");
  const parts=definitions.map(d=>d.part);
  const chosenModels = new Map<string,Awaited<ReturnType<typeof chooseModel>>>();
  if (stock?.directory) {
    const hierarchy=stockHierarchies(stock);
    const worldScales=new Map<string,typeof parts[number]["scale"]>();
    for (const {part,mesh} of definitions) {
      signal.throwIfAborted();
      const parent=worldScales.get(part.parent) ?? [1,1,1];
      if (mesh && !part.collider && (part.id==="models" || !field(mesh.section,"scale")) && !/^dummy$/i.test(mesh.value)) {
        const roots=modelResources(mesh.section,models);
        for (const root of roots) {
          if (resources.groups.has(root.key)) {
            // The loose source owns its transforms. Only continue if this name is missing there.
            if (root===roots.at(-1) || await readPart(root,mesh.value)) break;
            continue;
          }
          const node=stockMeshNode(await hierarchy(root.stem),mesh.value);
          if (!node) continue;
          // Instantiated parts retain their scale when Unity parents them. An authored
          // INI Scale instead sets localScale after parenting.
          part.scale=node.scale.map((v,i)=>parent[i] ? v/parent[i] : v) as typeof part.scale;
          break;
        }
      }
      worldScales.set(part.id,part.scale.map((v,i)=>v*parent[i]) as typeof part.scale);
    }
  }
  if (flightHover) scene.elevators=await elevatorTravel(doc,parts,catalog,materials,warnings);
  const paints=new Map<string,EntityScene["parts"][number]["paint"]>();
  const geometry = new Map<string,number | undefined>(), textures = new Map<string,number | undefined>();
  if (resources.needsBlender) warnings.add("Install Blender or set Sea Power INI: Blender Path to preview .blend sources.");
  async function chooseModel(key:string) {
    const choice = resources.choices.find(c=>c.key===key);
    const files = resources.groups.get(key);
    for (const file of choice.selected ? files.filter(f=>f.uri===choice.selected) : files) {
      watch?.(file.uri);
      signal.throwIfAborted();
      const lookup = await meshes.previewSource(file,/\.blend$/i.test(file.full) ? {blender:resources.blender,signal} : undefined);
      if (lookup) return {lookup,obj:/\.obj$/i.test(file.full)};
      warnings.add("Could not read geometry from "+file.rel);
    }
  }
  async function readPart(root:ModelResource,name:string) {
    if (resources.groups.has(root.key)) {
      if (!chosenModels.has(root.key)) chosenModels.set(root.key,await chooseModel(root.key));
      const source=chosenModels.get(root.key);
      return source?.lookup(name,source.obj && root.mirrorObjX);
    }
    return stock?.read("MeshGeometry",name,root.stem);
  }
  const missingDiffuse = new Set<string>();
  const textureNotes=new Map<string,string[]>();
  const lodChecks:(()=>Promise<void>)[]=[];
  await emit?.({kind:"parts",parts:definitions.map(({part})=>({...part}))});
  let textureWork=Promise.resolve(), stopped=false, textureFailure:Error;
  async function loadGeometry(definition:typeof definitions[number]) {
    const {part,mesh,material}=definition;
    signal.throwIfAborted();
    if (mode==="kitbash" && part.collider) return;
    if (mode==="silhouette" && !silhouettePart(part)) return;
    if (hoverSection==="colliders" && !part.collider) return;
    if (hoverSection && part.id!=="models" && !hover.roles.has(part.id) &&
        !(hoverSection==="colliders" && part.collider) && !(flightHover && scene.elevators.some(e=>e.part===part.id))) return;
    if (part.primitive || !mesh || /^dummy$/i.test(mesh.value)) return;
    const roots=modelResources(part.collider ? models : mesh.section,models);
    const key=JSON.stringify([roots,mesh.value]);
    const newGeometry=!geometry.has(key);
    if (newGeometry) {
      let data:EntityScene["geometry"][number];
      for (const root of roots) {
        data=await readPart(root,mesh.value);
        if (data || (roots.length>1 && !resources.groups.has(root.key) && await stock?.read("MeshExists",mesh.value,root.stem))) break;
      }
      if (!data) warnings.add("Missing mesh "+mesh.value);
      geometry.set(key,data ? scene.geometry.push(data)-1 : undefined);
    }
    part.geometry = geometry.get(key);
    if (checkLods && !part.collider && part.geometry!==undefined) {
      const requested=levels(field(models,"lodlevels")?.value,part.name);
      if (requested.length) lodChecks.push(async()=>{
        const world=worldMatrix(part,scene.parts);
        const base=extent(scene.geometry[part.geometry].positions,world);
        for (const level of requested) {
          const name=mesh.value+"_lod"+level;
          let data:EntityScene["geometry"][number];
          for (const root of roots) {
            signal.throwIfAborted();
            data=await readPart(root,name);
            if (data) break;
          }
          if (!data) note(scene,"Missing declared LOD mesh "+name,part,mesh.source);
          else if (sizeMismatch(base,extent(data.positions,world)))
            note(scene,"Check scale of "+name+" against "+mesh.value+" (large change in bounds)",part,mesh.source);
        }
      });
    }
    if (part.geometry!==undefined) await emit?.({kind:"geometry",part:part.id,index:part.geometry,data:newGeometry ? scene.geometry[part.geometry] : undefined});
    if (mode!=="silhouette" && mode!=="kitbash" && !hoverSection && part.geometry !== undefined && material) {
      // One background texture job at a time leaves the mesh lane free and bounds decoded image memory.
      textureWork=textureWork.then(async()=>{
        await yieldToIO();
        if (!stopped && !textureFailure && !signal.aborted) await loadTexture(definition);
      }).catch(error=>{textureFailure=error;});
    }
  }
  async function loadTexture({part,mesh,material}:typeof definitions[number]) {
    const matScope = path.join(materialFolder(mesh.section,models),material.value);
    part.materialName = material.value;
    const usesHullMaterial = material.value.toLowerCase() === definitions[0].material?.value.toLowerCase();
    const override = paintTexture(paint,part.id,usesHullMaterial);
    const donor=catalog.filesByUri.get(uriKey(uri));
    if (!override && donor && usesAirbaseRadarAtlas({source:donor.source,rel:donor.rel,mesh:mesh.value,
        material:material.value,materialFolder:path.dirname(matScope),diffuse:field(mesh.section,"materialtexturediffuse")?.value})) {
      warnings.add("Showing airbase_1_radar untextured because its stock ship atlas does not match the mesh UVs.");
      return;
    }
    const textureKey = JSON.stringify([matScope,override,field(mesh.section,"materialtexturediffuse")?.value]);
    const newTexture = !textures.has(textureKey);
    if (newTexture) {
      const messages:string[]=[];
      textureNotes.set(textureKey,messages);
      const file = materials.materialFile(material,doc,uri,catalog);
      let image;
      if (override) {
        image = await materials.tintAppearance(await appearanceTexture(override,catalog,materials,stock),file,catalog);
        if (!image) messages.push("Missing appearance texture "+override+" for "+matScope);
      }
      if (!image) {
        const effective = await partDiffuse(material,doc,uri,catalog,materials,stock);
        image = effective.image;
        if (effective.missing) messages.push("Missing diffuse texture "+effective.missing+" for "+matScope);
      }
      if (!image) {
        const missingMaterial=!file && (/\.(ini|mat)$/i.test(material.value) ||
          (stock?.directory && !(await stock.read("MaterialDiffuse",material.value,matScope))));
        if (missingMaterial) messages.push("Missing material "+matScope);
        if (missingMaterial || override || (file && (await materials.materialData(file,catalog)).maps.some(m => /^_(maintex|basemap|basecolormap)$/i.test(m.key.name) && m.key.value))) {
          if (!messages.length) messages.push("No diffuse texture for "+matScope);
          missingDiffuse.add(textureKey);
        }
      }
      if (materials.separateTint && image) {
        if (file && /\.ini$/i.test(file.rel)) paints.set(textureKey,{uri:file.uri,color:image.tint ?? "#ffffff"});
        else if (!file && stock && !/\.(ini|mat)$/i.test(material.value)) {
          const refs=stockPaint(await stock.read("MaterialDiffuse",material.value,matScope));
          if (refs) paints.set(textureKey,{color:"#ffffff",stock:refs});
        }
      }
      let texture:EntityScene["textures"][number];
      if (image) {
        const opaque = !!override && usesHullMaterial && !image.cutout;
        const digest = createHash("sha256").update(image.data).digest("hex");
        texture = await meshes.previewCache.textures.get(["texture",image.width,image.height,opaque,digest],async()=>previewTexture(image,opaque));
      }
      textures.set(textureKey,texture ? scene.textures.push(texture)-1 : undefined);
    }
    for (const message of textureNotes.get(textureKey) ?? [])
      note(scene,message,part,(message.startsWith("Missing diffuse") && field(mesh.section,"materialtexturediffuse")?.source) || material.source || part.source);
    if (paints.has(textureKey)) part.paint=paints.get(textureKey);
    part.texture = textures.get(textureKey);
    if (!stopped && !signal.aborted && part.texture!==undefined) await emit?.({kind:"texture",part:part.id,index:part.texture,data:newTexture ? scene.textures[part.texture] : undefined});
    if (missingDiffuse.has(textureKey)) part.missingDiffuse = true;
  }
  try {
    const drawable=({mesh,part}:typeof definitions[number])=>!part.collider && !part.primitive && mesh && !/^dummy$/i.test(mesh.value);
    const total=onGeometry ? definitions.filter(drawable).length : 0;
    let done=0;
    onGeometry?.(done,total);
    // Only change delivery order. The final hierarchy keeps the authored order.
    scene.parts=parts;
    const queue=emit && !mode ? [definitions[0],...definitions.filter(d=>d.part.collider),
      ...definitions.slice(1).filter(d=>!d.part.collider)] : definitions;
    for (const definition of queue) {
      await loadGeometry(definition);
      if (onGeometry && drawable(definition)) onGeometry(++done,total);
    }
    if (mode==="kitbash") {
      scene.parts=scene.parts.filter(part=>!part.collider);
      scene.warnings=[...warnings];
      return scene;
    }
    if (mode==="silhouette") return scene;
    if (hoverSection) {
      if (hoverSection==="particles") {
        scene.particles=await entityParticles(doc,stock,warnings,hover.emitter);
        scene.warnings=[...warnings];
        return scene;
      }
      const objects=entityObjects(doc,scene.parts,scene.elevators);
      scene.objects=flightHover || hoverSection==="colliders" ? objects : objects.filter(o=>hover.roles.has(o.id));
      await resolveSensorArcs(scene.objects,doc,catalog,materials);
      if (flightHover) scene.flightDeck=flightDeckLayout(doc,scene);
      scene.warnings=[...warnings];
      return scene;
    }
    await stage?.("Loading animations and scene objects…");
    if (!mode && /\/aircraft\//i.test(uri)) scene.aircraftClips=[];
    scene.elevators = await elevatorTravel(doc,scene.parts,catalog,materials,warnings,scene.aircraftClips);
    scene.objects = entityObjects(doc,scene.parts,scene.elevators);
    await resolveSensorArcs(scene.objects,doc,catalog,materials);
    scene.flightDeck = flightDeckLayout(doc,scene);
    if (scene.flightDeck) {
      await stage?.("Loading deck aircraft…");
      scene.flightDeck.aircraft=await carrierAircraft(doc,paint,catalog,materials,signal);
    }
    await stage?.("Loading animations and particle effects…");
    scene.spins = await entitySpins(doc,scene.parts,catalog,materials);
    scene.particles = await entityParticles(doc,stock,warnings);
    await stage?.("Finishing materials and textures…");
    await textureWork;
    if (textureFailure) throw textureFailure;
    if (lodChecks.length) await stage?.("Checking LOD meshes…");
    for (const check of lodChecks) await check();
    signal.throwIfAborted();
    scene.warnings = [...warnings];
    return scene;
  } finally { stopped=true; }
}
