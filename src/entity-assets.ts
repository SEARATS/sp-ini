import { posix as path } from "node:path";
import { createHash } from "node:crypto";
import { geometryHash, pixelHash } from "./resource-registry";
import { setImmediate as yieldToIO } from "node:timers/promises";
import { PNG } from "pngjs";
import { Catalog, uriKey } from "./catalog";
import { usesAirbaseRadarAtlas } from "./kitbash-material-key";
import {modelResources,type ModelResource} from "./model-resources";
import {cutGeometry,meshCutout} from "./mesh-cutout";
import { Materials } from "./materials";
import { MeshFiles } from "./meshes";
import {stockPaint} from "./material-paint";
import { materialFolder } from "./references";
import { appearanceTexture, partDiffuse } from "./part-material";
import { StockAssets, stockHierarchies, stockMeshNode, localMeshScale } from "./stock-assets";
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

function textureAlpha(image: PNG, opaque: boolean) {
  let alpha: "opaque" | "cutout" | "blend" = "opaque";
  if (!opaque) for (let i=3;i<image.data.length;i+=4) {
    const a = image.data[i];
    if (a > 0 && a < 255) { alpha = "blend"; break; }
    if (!a) alpha = "cutout";
  }
  return alpha;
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

export async function entityAssets(...args:Parameters<typeof buildEntity>) {
  const finish=args[3].previewCache.resources.begin();
  try {return await buildEntity(...args);}
  finally {finish();}
}

async function buildEntity(doc: ReturnType<typeof parse>, uri: string, catalog: Catalog, meshes: MeshFiles, materials: Materials, stock: StockAssets, paint: Appearance, resources: Awaited<ReturnType<typeof entityResourceSources>>, signal:AbortSignal, emit?: (chunk:EntityChunk)=>Promise<void>, watch?:(uri:string)=>void, mode?:SectionTargets|"silhouette"|"kitbash"|"scenario", onGeometry?:(done:number,total:number,scene:EntityScene)=>void, checkLods=false, stage?:(message:string)=>Promise<void>) {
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
          part.scale=localMeshScale(node.scale,parent);
          break;
        }
      }
      worldScales.set(part.id,part.scale.map((v,i)=>v*parent[i]) as typeof part.scale);
    }
  }
  if (flightHover) scene.elevators=await elevatorTravel(doc,parts,catalog,materials,warnings);
  const paints=new Map<string,EntityScene["parts"][number]["paint"]>();
  const geometry = new Map<string,number | undefined>(), textures = new Map<string,number | undefined>();
  const buffers=new Map<string,number>(), maps=new Map<string,number>();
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
    if (mode==="scenario" && (part.collider || part.visible===false)) return;
    if (mode==="silhouette" && !silhouettePart(part)) return;
    if (hoverSection==="colliders" && !part.collider) return;
    if (hoverSection && part.id!=="models" && !hover.roles.has(part.id) &&
        !(hoverSection==="colliders" && part.collider) && !(flightHover && scene.elevators.some(e=>e.part===part.id))) return;
    if (part.primitive || !mesh || /^dummy$/i.test(mesh.value)) return;
    const roots=modelResources(part.collider ? models : mesh.section,models);
    const cut=part.collider ? undefined : meshCutout(mesh.section,warnings);
    const key=JSON.stringify([roots,mesh.value,cut]);
    let newGeometry=false;
    if (!geometry.has(key)) {
      let data:EntityScene["geometry"][number];
      for (const root of roots) {
        data=await readPart(root,mesh.value);
        if (data || (roots.length>1 && !resources.groups.has(root.key) && await stock?.read("MeshExists",mesh.value,root.stem))) break;
      }
      if (!data) warnings.add("Missing mesh "+mesh.value);
      if (data && cut) {
        try {
          const mask=await readPart(cut.root,cut.name);
          signal.throwIfAborted();
          if (!mask) throw Error("missing "+cut.name+" in "+cut.root.key);
          data=cutGeometry(data,mask,cut);
        } catch (error) {
          signal.throwIfAborted();
          warnings.add("CutOutMesh skipped in ["+mesh.section.name+"]: "+(error instanceof Error ? error.message : error));
        }
      }
      if (data) {
        const digest=geometryHash(data);
        newGeometry=!buffers.has(digest);
        if (newGeometry) buffers.set(digest,scene.geometry.push(data)-1);
        geometry.set(key,buffers.get(digest));
      } else geometry.set(key,undefined);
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
    if (emit && part.geometry!==undefined) {
      let blurHash:string;
      if (!part.collider && !mode && material && stock?.placeholder) {
        const folder=materialFolder(mesh.section,models);
        const diffuse=field(mesh.section,"materialtexturediffuse")?.value;
        const override=paintTexture(paint,part.id,material.value.toLowerCase()===definitions[0].material?.value.toLowerCase());
        const texture=override || (diffuse && path.join(folder,diffuse));
        if (texture) blurHash=stock.placeholder("Texture2D",path.parse(texture).name,texture.replace(/\.(png|jpe?g|tga|dds)$/i,""));
        else if (!materials.materialFile(material,doc,uri,catalog))
          blurHash=stock.placeholder("MaterialDiffuse",material.value,path.join(folder,material.value));
      }
      await emit({kind:"geometry",part:part.id,index:part.geometry,data:newGeometry ? scene.geometry[part.geometry] : undefined,blurHash});
    }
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
    let newTexture=false;
    if (!textures.has(textureKey)) {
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
      if (image) {
        const opaque = !!override && usesHullMaterial && !image.cutout;
        const hash=pixelHash(image), alpha=textureAlpha(image,opaque);
        const digest=hash+":"+alpha;
        newTexture=!maps.has(digest);
        if (newTexture) {
          const texture={png:await meshes.previewCache.resources.png(image,hash),alpha};
          maps.set(digest,scene.textures.push(texture)-1);
        }
        textures.set(textureKey,maps.get(digest));
      } else textures.set(textureKey,undefined);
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
    scene.parts=parts;
    onGeometry?.(done,total,scene);
    // Only change delivery order. The final hierarchy keeps the authored order.
    const queue=emit && !mode ? [definitions[0],...definitions.filter(d=>d.part.collider),
      ...definitions.slice(1).filter(d=>!d.part.collider)] : definitions;
    for (const definition of queue) {
      await loadGeometry(definition);
      if (onGeometry && drawable(definition)) onGeometry(++done,total,scene);
    }
    // Small 3D viewers need the painted model hierarchy but no simulation overlays.
    if (mode==="scenario") {
      await textureWork;
      signal.throwIfAborted();
      if(textureFailure)throw textureFailure;
      scene.parts=parts.filter(p=>!p.collider);
      return scene;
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
