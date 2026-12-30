import {steering,telegraphKnots} from "./scenario-speeds";
import {MissionLoadouts} from "./mission-loadouts";
import {missionPresets} from "./scenario-presets";
import {excluded,excludedDirectory,contentFile} from "./content-files";
import type {CatalogCache} from "./catalog-cache";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { isColliderDeclaration, parse, sectionGroup, tokens } from "./ini";
import { children, within, type ContentRoot } from "./roots";
import { VanillaUsage } from "./vanilla-usage";
import {isLinearCampaign} from "./campaign-fields";
import { scalarType } from "./values";
import {DllMods,type DllSettings} from "./dll-mods";
import { MaterialFolders } from "./material-folders";
import { modelResourcePath } from "./model-resource-path";
import {donorNations,donorMeshes,type KitPart} from "./kitbash-library";

const unitFolders = { aircraft: ["aircraft", "helicopter"], vessels: ["vessel", "submarine"], land_units: ["landunit"], biologic: ["biologic"] };

const normalize = value => value.replaceAll("\\", "/").toLowerCase();
export interface CatalogFile {uri:string;rel:string;source:string;full?:string}
export interface IndexedRef {name:string;line:number;start:number;file:CatalogFile}
function uriKey(uri) {
  if (!uri.startsWith("file:")) return uri;
  const url = new URL(uri);
  const key = url.host + "/" + decodeURIComponent(url.pathname);
  return process.platform === "win32" ? key.toLowerCase() : key;
}
const unitFolder = rel => normalize(rel).split("/").at(-2);
const vesselDictionary = /(?:^|\/)(language_\w+\/vessel_names)(?:(?:_ext)?\.ini|\.json|\/[^/]+\.(?:ini|json))$/i;

function vesselJsonSections(text:string) {
  const object = (value:unknown): value is Record<string,unknown> => !!value && typeof value==="object" && !Array.isArray(value);
  const data:unknown=JSON.parse(text.replace(/^\uFEFF/, ""));
  if (!object(data)) return [];
  return Object.entries(data).filter(([,section])=>object(section)).map(([name,section])=>({
    name, keys:Object.entries(section).map(([name,raw])=>{
      const fields=/^type$/i.test(name) ? ["Abbr","Full"] : ["Name","Class"];
      const value=object(raw) ? fields.map(f=>String(raw[f] ?? "")).join(",").replace(/,+$/,"") : String(raw ?? "");
      return {name,value};
    })
  }));
}

function family(rel, doc) {
  const target = doc.modifiers.find(m => ["extend", "prepend", "copy", "alias"].includes(m.name))?.args.split(",")[0].trim();
  let file = normalize(target || rel);
  if (target && !file.includes("/")) file = path.posix.join(path.posix.dirname(normalize(rel)), file);
  const parts = file.split("/");
  const name = parts.pop();
  if (isLinearCampaign(name,doc)) return "linear campaign";
  if (name === "_info.ini") return "mod metadata";
  if (doc.sections.some(s => s.name.toLowerCase() === "mission") || parts.includes("missions")) return "mission";
  if (name.endsWith("_variants.ini")) return "variants";
  if (name.endsWith("_squadrons.ini")) return "squadrons";
  const folder = parts.at(-1);
  if (Object.hasOwn(unitFolders, folder) || folder === "ammunition" || folder === "animations") return folder;
  const unitType = doc.sections.find(s => s.name.toLowerCase() === "general")?.keys.find(k => k.name.toLowerCase() === "unittype");
  if (unitType) {
    for (const [dir, types] of Object.entries(unitFolders)) {
      if (types.includes(unitType.value.toLowerCase())) return dir;
    }
  }
  if (doc.sections.some(s => /^animations$/i.test(s.name) &&
    s.keys.some(k => /^(?:NumberOfAnimations|Animation[1-9]\d*)$/i.test(k.name)))) return "animations";
  return name;
}

function getOrCreate(map, key, make) {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
}

class Catalog {
  readonly loadouts=new MissionLoadouts();
  readonly presets:ReturnType<typeof missionPresets>=[];
  readonly vanillaUsage = new VanillaUsage();
  readonly dllMods:DllMods;
  constructor(settings?:DllSettings) { this.dllMods=new DllMods(settings); }
  readonly materialFolders = new MaterialFolders();
  sourceRanks = new Map<string,number>();
  rank(source?: string) { return this.sourceRanks.get(source) ?? Number.MAX_SAFE_INTEGER; }
  preferred(refs) {
    if (refs.length < 2) return refs;
    const first = refs.reduce((best,ref)=>Math.min(best,this.rank(ref.file?.source)),Infinity);
    return refs.filter(ref=>this.rank(ref.file?.source) === first);
  }
  ordered(refs) {
    const seen = new Set();
    return refs.filter(r => !seen.has(r.file.uri) && seen.add(r.file.uri)).sort((a,b)=>this.rank(a.file.source)-this.rank(b.file.source));
  }
  async withPacked<T>(file: {source:string} | undefined, loose: () => Promise<T>, packed: () => Promise<T>): Promise<T> {
    if (!file) return packed();
    return this.rank("Vanilla") < this.rank(file.source) ? await packed() ?? loose() : await loose() ?? packed();
  }
  mirrorModels = new Map();
  mirrorMeshes = new Map();
  private readonly unityTextures = new Map<string, {full:string; rel:string; uri:string; source:string}[]>();
  addTextureGuid(guid: string, file) {
    const files = getOrCreate(this.unityTextures, guid.toLowerCase(), () => []);
    if (!files.some(f => f.uri === file.uri)) files.push(file);
  }
  textureByGuid(guid: string, materialPath?: string) {
    const files = this.unityTextures.get(guid.toLowerCase()) ?? [];
    const project = materialPath && /^(.*[\/\\]Assets)[\/\\]/i.exec(materialPath)?.[1];
    const local = project ? files.filter(f => within(project, f.full)) : [];
    return (local.length ? local : files).reduce((best,f) => !best || this.rank(f.source) < this.rank(best.source) ? f : best, undefined);
  }
  modelParts = new Map();
  kitParts = new Map<string,KitPart>();
  kitTemplates:CatalogFile[]=[];
  kitNations=new Map<string,string[]>();
  colliderSections = new Map();
  symbolFiles = new Map<string,{file:CatalogFile;headers:{name:string;line:number;start:number}[];words:Set<string>;
    bases:{path:string;line:number;start:number}[]}>();
  deckSections = new Map();
  objOwners = new Map();
  sections = new Map();
  units = new Map();
  paths = new Map();
  assets = new Map();
  filesByUri = new Map();
  readonly mapFiles:{uri:string;rel:string;source:string;full:string}[]=[];
  references = new Map();
  cardDictionaries = new Map<string, Map<string, Map<string,string>>>();
  counts = new Map();
  skipped = 0;

  addDictionary(fileKey:string, sections:{name:string;keys:{name:string;value:string}[]}[]) {
    const dictionary=getOrCreate(this.cardDictionaries,fileKey,()=>new Map());
    for (const section of sections) {
      if (fileKey.startsWith("ui/") && section.name.toLowerCase()!=="nationflags") continue;
      const values=getOrCreate(dictionary,section.name.toLowerCase(),()=>new Map());
      for (const entry of section.keys) {
        const key=entry.name.toLowerCase();
        if (!values.has(key)) values.set(key,entry.value);
      }
    }
  }

  add(file, doc, shadowedDictionary=false) {
    const template=doc.modifiers.some(m=>/^(copy|alias|extend|prepend|repeat)$/.test(m.name));
    if (template && (doc.sections.some(s=>/^models$/i.test(s.name)) ||
      /(?:^|\/)(vessels|aircraft|land_units|biologic|ammunition)\/(?![^/]*_(variants|squadrons)\.ini$)[^/]+\.ini$/i.test(file.rel))) {
      this.kitTemplates.push(file);
    } else for (const part of donorMeshes(file,doc)) this.kitParts.set(part.id,part);
    if (/_(variants|squadrons)\.ini$/i.test(file.rel)) this.kitNations.set(uriKey(file.uri),donorNations(doc));
    const group = family(file.rel, doc);
    if(group==="mission"&&doc.sections.some(s=>/^mission$/i.test(s.name)))
      this.presets.push(...missionPresets(doc,file.source+" / "+file.rel));
    if (file.source === "Vanilla") this.vanillaUsage.add(group, doc);
    const words = new Set<string>();
    for (const entry of doc.entries) for (const field of entry.value.split(/[,|]/)) {
      const word=field.trim().toLowerCase();
      if (word) {
        words.add(word);
        if (/[\\/]/.test(word)) words.add(path.posix.basename(normalize(word)));
      }
    }
    const bases=doc.modifiers.filter(m=>/^(alias|copy|extend|prepend)$/.test(m.name)).flatMap(m=>
      tokens(m.args,m.argsStart).map(t=>({path:normalize(t.name),line:m.line,start:t.start})));
    this.symbolFiles.set(uriKey(file.uri),{file,headers:doc.sections.map(({name,line,start})=>({name,line,start})),words,bases});
    const ref = (name, line, start = 0) => ({ name, line, start, file });
    for (const s of doc.sections) if (/^(?:Elevator|LaunchPoint|RecoveryPoint|TaxiPoint)\d+$/i.test(s.name)) {
      getOrCreate(this.deckSections,normalize(file.rel),()=>[]).push(ref(s.name,s.line,s.start));
    }
    const colliderNames=new Set(doc.entries.filter(isColliderDeclaration).map(e=>e.value.toLowerCase()));
    if (colliderNames.size) getOrCreate(this.colliderSections,normalize(file.rel),()=>[]).push(
      ...doc.sections.filter(s=>colliderNames.has(s.name.toLowerCase())).map(s=>ref(s.name,s.line,s.start)));
    const names = submodelNames(doc);
    const models = doc.entries.filter(e=>/^(resourcesroot|rootmesh)$/i.test(e.name)).map(e=>modelResourcePath(e.value).file);
    for (const name of new Set(models.filter(file=>/\.obj$/i.test(file)).map(file=>path.posix.basename(normalize(file))))) {
      getOrCreate(this.objOwners, name, () => []).push(file);
    }
    if (names.size) getOrCreate(this.modelParts, normalize(file.rel), () => []).push(
      ...doc.sections.filter(s => names.has(s.name.toLowerCase())).map(s => ref(s.name, s.line, s.start)));
    const addPath = rel => getOrCreate(this.paths, normalize(rel), () => []).push(ref(rel, 0));
    addPath(file.rel);
    this.filesByUri.set(uriKey(file.uri), file);
    const target = doc.modifiers.find(m => ["extend", "prepend"].includes(m.name));
    if(/^(_info|config)\.ini$/i.test(file.rel)||/^config\.ini$/i.test(target?.args)||
      (/^campaigns\/[^/]+\.ini$/i.test(file.rel)||/^[/\\]?campaigns[/\\]/i.test(target?.args))&&
        (doc.entries.some(k=>/^Location$/i.test(k.name))||/(?:cities|ports|airports|installations|scenery|sea_links|patrol_areas)\.ini$/i.test(target?.args??file.rel)||
          doc.entries.some(k=>/^StartPoint$/i.test(k.name)||/^Role$/i.test(k.name)&&/^Fishing$/i.test(k.value))))
      this.mapFiles.push(file);
    const targets = target ? target.args.split(",").map(s => normalize(s.trim())) : [normalize(file.rel)];
    this.loadouts.add(this.rank(file.source),normalize(file.rel),targets,doc);
    for (const rel of targets) {
      const vessel=vesselDictionary.exec(target && !rel.includes("/") ? path.posix.join(path.posix.dirname(normalize(file.rel)),rel) : rel);
      if (vessel) {
        if (!shadowedDictionary || target) this.addDictionary(vessel[1], doc.sections);
        continue;
      }
      const dictionary=/(?:^|\/)(language_\w+\/(?:aircraft_names|land_units_names|biologic_names|ammunition_names|systemgroups|nations)(?:\/[^/]+)?|ui\/default\/settings_ui_general)\.ini$/.exec(rel);
      if (!dictionary) continue;
      const fileKey=dictionary[1].replace(/(language_\w+\/\w+_names)\/.+$/,"$1");
      this.addDictionary(fileKey,doc.sections);
    }
    const addRef = (domain, item) => {
      const names = getOrCreate(this.references, domain, () => new Map());
      getOrCreate(names, item.name.toLowerCase(), () => []).push(item);
    };
    for (const rel of targets) {
      const dir = unitFolder(rel), stem = path.posix.basename(rel, ".ini");
      if (dir === "ammunition" || (["animations", "optical_views"].includes(dir) && !target)) addRef(dir, ref(stem, 0));
      if (dir === "systems" || /_(variants|squadrons)$/.test(stem)) {
        const domain = dir === "systems" ? stem : dir + "/" + stem;
        for (const s of doc.sections) addRef(domain, ref(s.name, s.line, s.start));
      }
      if (stem === "nations_reference") for (const k of doc.entries) {
        if (k.name.toLowerCase() === "nationname") addRef("nations", ref(k.value, k.line, k.valueStart));
      }
      if (stem === "nations" || stem === "layout") for (const k of doc.entries) {
        if (/^nations$/i.test(k.section?.name || "")) addRef("nations", ref(k.name, k.line, k.start));
      }
    }
    const parent = unitFolder(file.rel);
    const filename = path.basename(file.rel);
    if (Object.hasOwn(unitFolders, parent) && !/_(?:variants|squadrons)\.ini$/i.test(filename) && filename.toLowerCase() !== "_info.ini" &&
        !doc.modifiers.some(m => ["extend", "prepend"].includes(m.name))) {
      const id = filename.slice(0, -4);
      const general = doc.sections.find(s => s.name.toLowerCase() === "general");
      const type = general?.keys.find(k => k.name.toLowerCase() === "unittype");
      const kind = type?.value.toLowerCase();
      const kinds = kind === "vtol" ? ["aircraft"] : kind ? [kind] : unitFolders[parent];
      const flightDeck=doc.sections.some(s=>/^flightdeck$/i.test(s.name)&&s.keys.some(k=>/^aircraftcapacity$/i.test(k.name)&&Number(k.value)>0));
      getOrCreate(this.units, id.toLowerCase(), () => []).push({ ...ref(id, type?.line || 0), kinds,flightDeck,
        speeds:telegraphKnots(doc,kinds[0]),steering:steering(doc),
        length:Number(general?.keys.find(k=>/^length$/i.test(k.name))?.value)||undefined,
        beam:Number(general?.keys.find(k=>/^beam$/i.test(k.name))?.value)||undefined });
    }
    for (const section of doc.sections) {
      const groups = getOrCreate(this.sections, sectionGroup(section.name), () => new Map());
      const schema = getOrCreate(groups, group, () => ({ ...ref(section.name, section.line, section.start), keys: new Map() }));
      for (const key of section.keys) {
        const item = getOrCreate(schema.keys, key.name.toLowerCase(), () => ({
          ...ref(key.name, key.line, key.start), example: key.value.slice(0, 100)
        }));
        if (file.source==="Vanilla" && !item.comment) {
          const tail=doc.lines[key.line].slice(key.valueStart+key.value.length);
          const note=/^\s*(?:\/\/|;|#)\s*(.+?)\s*$/.exec(tail)?.[1];
          if (note) item.comment=note.slice(0,320);
        }
        if (file.source === "Vanilla" && item.stock?.type !== "text") {
          const type = scalarType(key.value);
          if (!item.stock) item.stock = { type, first: file, multiple: false };
          else {
            if (item.stock.type !== type) item.stock.type = "text";
            if (item.stock.first !== file) item.stock.multiple = true;
          }
        }
      }
    }
    this.counts.set(file.source, (this.counts.get(file.source) || 0) + 1);
  }

  schemas(name, group) {
    const groups = this.sections.get(sectionGroup(name));
    return groups?.has(group) ? [groups.get(group)] : [...(groups?.values() || [])];
  }
}

export type IndexProgress=(label:string,done?:number,total?:number)=>void;

async function buildCatalog(roots: ContentRoot[],dllSettings?:DllSettings,analysis?:{index:Catalog;excludes:(file:string)=>boolean},cache?:CatalogCache,progress?:IndexProgress) {
  const catalog = new Catalog(dllSettings), seen = new Set();
  const originRanks = new Map([...new Set(roots.map(r=>r.origin || r.source))].map((origin,i)=>[origin,i]));
  const resourceRoots = roots.filter(r=>r.source === "Resources");
  const useResources = (await Promise.all(resourceRoots.map(r=>fs.stat(r.dir).then(s=>s.isDirectory(),()=>false)))).some(Boolean);
  const files = [], textureMeta = new Map();
  const jsonDictionaries = new Set<string>();
  const manifestGuids = new Map<string,string>();
  const manifests = new Map();
  function detectDll(dir:string,name:string) {
    const file=path.join(dir,name);
    catalog.dllMods.detect(name,file);
    if (analysis && !analysis.excludes(file)) analysis.index.dllMods.detect(name,file);
  }
  for (const {dir,source} of roots) {
    if (source !== "Unity mirror" && source !== "Workspace" || manifests.has(dir)) continue;
    manifests.set(dir,await fs.readFile(path.join(dir,"sp-ini-models.json"),"utf8").then(JSON.parse).catch(()=>null));
  }
  for (const {dir,source} of roots) {
    if (source !== "Unity mirror") continue;
    for (const [guid,rel] of Object.entries(manifests.get(dir)?.textures || {})) {
      if (typeof rel === "string" && rel.startsWith("Assets/") && !rel.split(/[\\/]/).includes(".."))
        manifestGuids.set(path.join(dir,rel),guid);
    }
  }
  async function walk(dir, base, source, omit: string[] = []) {
    if (omit.some(root => within(root,dir))) return;
    const childrenHere = await children(dir);
    const meta = new Set(childrenHere.filter(e=>e.name.endsWith(".meta")).map(e=>e.name));
    if ((source === "Workspace" || source === "Data") && childrenHere.some(e => e.name.toLowerCase() === "_info.ini")) base = dir;
    if (dir !== base && (!useResources || source === "Resources"))
      catalog.materialFolders.add(path.relative(base,dir),source,catalog.rank(source));
    // The first value indexed wins. Sea Power overlays split dictionaries on _ext, and _ext on the base.
    const dictionaryOrder = (name:string) => /^vessel_names$/i.test(name) ? 2 : /^vessel_names_ext\.ini$/i.test(name) ? 1 : 0;
    const languageDir=/^language_\w+$/i.test(path.basename(dir));
    for (const entry of childrenHere.sort((a,b)=>(languageDir && dictionaryOrder(b.name)-dictionaryOrder(a.name)) || a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && /\.dll$/i.test(entry.name) && !["Vanilla","Resources","Unity mirror"].includes(source)) detectDll(dir,entry.name);
      if (entry.isDirectory() && !excludedDirectory(entry.name,full)) await walk(full, base, source, omit);
      else if (entry.isFile() && contentFile.test(entry.name) && !seen.has(full)) {
        seen.add(full);
        const file = { full, rel: path.relative(base, full).replaceAll("\\", "/"), uri: pathToFileURL(full).href, source };
        if (entry.name.toLowerCase().endsWith(".ini")) files.push(file);
        else {
          if (/\.json$/i.test(file.rel) && vesselDictionary.test(file.rel)) {
            files.push(file);
            jsonDictionaries.add(normalize(full));
          }
          catalog.filesByUri.set(uriKey(file.uri), file);
          getOrCreate(catalog.assets, normalize(file.rel), () => []).push({ file, name: file.rel, line: 0, start: 0 });
          if (/\.(png|jpe?g|tga|dds)$/i.test(entry.name)) {
            const guid = manifestGuids.get(full);
            if (meta.has(entry.name+".meta") || guid) textureMeta.set(full,file);
          }
        }
      }
    }
  }
  async function detectPlugins(dir:string,omit:string[]) {
    if (omit.some(root=>within(root,dir))) return;
    for (const item of await children(dir)) {
      if (item.isFile()) detectDll(dir,item.name);
      else if (item.isDirectory()) await detectPlugins(path.join(dir,item.name),omit);
    }
  }
  for (const { dir, source, origin, omit = [],dllOnly } of roots) {
    progress?.("Finding files in "+source);
    if (dllOnly) { await detectPlugins(dir,omit); continue; }
    catalog.sourceRanks.set(source,originRanks.get(origin || source));
    const mirrorOnly = source === "Unity mirror";
    const manifest = manifests.get(dir);
    if (mirrorOnly && !manifest) continue;
    if (source === "Workspace" && Array.isArray(manifest?.materials)) {
      await walk(dir,dir,source,[...omit,path.join(dir,"Assets")]);
    } else if (mirrorOnly && Array.isArray(manifest?.materials)) {
      // Generated Unity projects contain thousands of prefab, shader and metadata files.
      // The manifest already names the loose assets that an INI can reference.
      for (const rel of new Set([...Object.keys(manifest.models || {}), ...Object.keys(manifest.standalone || {}),
          ...Object.values(manifest.textures || {}), ...manifest.materials])) {
        if (typeof rel !== "string" || !rel.startsWith("Assets/") || rel.split(/[\\/]/).includes("..") || rel.includes("\\")) continue;
        const full = path.join(dir,rel), file = {full,rel,uri:pathToFileURL(full).href,source};
        if (omit.some(root => within(root,full))) continue;
        catalog.filesByUri.set(uriKey(file.uri),file);
        getOrCreate(catalog.assets, normalize(rel), ()=>[]).push({file,name:rel,line:0,start:0});
      }
    } else if (source === "Data") {
      const entries = await children(dir);
      const original = entries.find(e => e.isDirectory() && e.name.toLowerCase() === "original");
      if (original) {
        const stockDir = path.join(dir,original.name);
        const stockFolders = new Set((await children(stockDir)).filter(e=>e.isDirectory()).map(e=>e.name.toLowerCase()));
        const packs = entries.filter(e=>e.isDirectory() && !e.name.startsWith(".") && !stockFolders.has(e.name.toLowerCase()))
          .map(e=>path.join(dir,e.name)).filter(p=>p!==stockDir).sort();
        await walk(dir,dir,source,[...omit,stockDir,...packs]);
        for (const pack of packs) await walk(pack,pack,source,omit);
        await walk(stockDir,stockDir,source,omit);
      } else await walk(dir,dir,source,omit);
    } else if (!mirrorOnly) {
      await walk(dir, dir, source, omit);
    }
    if (!mirrorOnly) continue;
    for (const [rel,name] of Object.entries(manifest.models || {})) {
      const refs = catalog.assets.get(normalize(rel))?.filter(r=>r.file.full===path.join(dir,rel));
      if (!refs || typeof name !== "string") continue;
      const candidates=manifest.resourceCandidates?.[rel];
      const keys=new Set([name,...(Array.isArray(candidates) ? candidates.filter(key=>typeof key==="string") : [])].map(normalize));
      for (const key of keys) getOrCreate(catalog.mirrorModels,key,()=>[]).push(...refs);
    }
    for (const [rel,mesh] of Object.entries<{name:string}>(manifest.standalone || {})) {
      const refs = catalog.assets.get(normalize(rel))?.filter(r=>r.file.full===path.join(dir,rel));
      if (refs && typeof mesh?.name==="string") getOrCreate(catalog.mirrorMeshes,normalize(mesh.name),()=>[]).push(...refs);
    }
    for (const rel of Object.values(manifest.textures || {})) {
      if (typeof rel === "string" && rel.startsWith("Assets/") && !rel.split(/[\\/]/).includes("..")) {
        const full = path.resolve(dir,rel);
        const file = catalog.filesByUri.get(uriKey(pathToFileURL(full).href));
        if (file) textureMeta.set(full,file);
      }
    }
  }
  const textures = [...textureMeta.values()];
  for (let pos = 0; pos < textures.length; pos += 32) {
    progress?.("Reading texture metadata",pos,textures.length);
    const batch = textures.slice(pos,pos+32);
    const metas = await Promise.all(batch.map(file=>fs.readFile(file.full+".meta","utf8").catch(()=>"")));
    metas.forEach((text,i)=>{
      const guid = /^guid:\s*([\da-f]+)\s*$/im.exec(text)?.[1] ?? manifestGuids.get(batch[i].full);
      if (guid) catalog.addTextureGuid(guid,batch[i]);
    });
  }
  if (analysis) analysis.index.sourceRanks=catalog.sourceRanks;
  progress?.("Loading cached documents");
  await cache?.begin(new Set(files.map(file=>file.full)));
  for (let pos = 0; pos < files.length; pos += 24) {
    progress?.("Reading "+files[pos].source,pos,files.length);
    const batch = files.slice(pos, pos + 24);
    const docs = await Promise.all(batch.map(file => /\.json$/i.test(file.rel) ?
      fs.readFile(file.full,"utf8").then(vesselJsonSections).catch(()=>undefined) : cache ? cache.read(file.full) :
      fs.readFile(file.full,"utf8").then(parse,()=>undefined)));
    docs.forEach((doc, i) => {
      if (!doc) catalog.skipped++;
      else {
        const file = batch[i];
        const checked=analysis && !analysis.excludes(file.full) ? analysis.index : undefined;
        if (Array.isArray(doc)) {
          const key=vesselDictionary.exec(normalize(file.rel))[1];
          catalog.addDictionary(key,doc);
          checked?.addDictionary(key,doc);
          return;
        }
        const shadowed=jsonDictionaries.has(normalize(file.full).replace(/\.ini$/,".json"));
        catalog.add(file,doc,shadowed);
        checked?.add(file,doc,shadowed);
        if (!useResources) for (const entry of doc.entries) {
          if (/^resourcesmaterialfolder$/i.test(entry.name)) catalog.materialFolders.add(entry.value,file.source,catalog.rank(file.source));
        }
      }
    });
  }
  progress?.("Resolving references",files.length,files.length);
  if (analysis) {
    const target=analysis.index;
    for (const [key,file] of catalog.filesByUri) if (!analysis.excludes(file.full)) target.filesByUri.set(key,file);
    for (const map of ["assets","mirrorModels","mirrorMeshes"] as const) {
      for (const [key,refs] of catalog[map]) {
        const allowed=refs.filter(ref=>target.filesByUri.has(uriKey(ref.file.uri)));
        if (allowed.length) target[map].set(key,allowed);
      }
    }
  }
  return catalog;
}

function submodelNames(doc: ReturnType<typeof parse>) {
  const list = doc.sections.find(s => /^submodels$/i.test(s.name));
  const entries = list?.keys ?? doc.sections.find(s => /^models$/i.test(s.name))?.keys.filter(k => /^submodel\d+$/i.test(k.name));
  return new Set((entries || []).map(k => k.value.toLowerCase()));
}

export { Catalog, buildCatalog, excluded, family, normalize, submodelNames, uriKey };
