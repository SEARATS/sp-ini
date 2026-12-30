import {field,parse,type IniSection} from "./ini";
import {readEntityDefinition} from "./entity-selection";
import {uriKey,type Catalog,type CatalogFile} from "./catalog";
import type {Materials} from "./materials";
import {storeAt,storeTimeline} from "./store-dates";

type Document=ReturnType<typeof parse>;
const value=(s:IniSection,key:string)=>field(s,key.toLowerCase())?.value;
const slots=(s:string,separator:string)=>s?.split(separator).map(x=>x.trim()) ?? [];
const split=(s:string,separator:string)=>slots(s,separator).filter(Boolean);
const hardpoints=(doc:Document)=>doc.sections.filter(s=>/^WeaponSystem\d+$/i.test(s.name) && /^hardpoint$/i.test(value(s,"Type") ?? ""));

export function aircraftLoadouts(doc:Document) {
  const sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
  const stations=hardpoints(doc);
  if (!stations.length) return [];
  const declared=split(value(sections.get("weaponsystems"),"AvailableLoadouts"),",");
  const names=new Map<string,string>();
  for (const id of [...declared,"Default","Empty","Ferry"]) {
    if (stations.some(s=>sections.has((s.name+id).toLowerCase()))) names.set(id.toLowerCase(),id);
  }
  return names.size?[{id:"",label:"Aircraft only"},...[...names.values()].map(id=>({id,label:id}))]:[];
}

export function loadoutInfo(doc:Document,id:string,year?:number) {
  if(!id)return;
  const sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
  const years=new Set<number>();
  const mounts:{system:string;station:string;store:string;rack?:string;count:number}[]=[];
  for(const system of hardpoints(doc)) {
    const variant=sections.get((system.name+id).toLowerCase());
    for(const mount of variant?.keys??[]) {
      if(!/^Station\d+$/i.test(mount.name))continue;
      const [alias,rack]=slots(mount.value,"|");
      if(!alias)continue;
      const options=storeTimeline(value(sections.get("weaponsystems"),alias));
      for(const option of options)if(option.year)years.add(option.year);
      const store=options.length?storeAt(options,year):alias;
      if(!store||/^(none|empty|dummy)$/i.test(store))continue;
      const count=rack?split(value(system,rack+"Positions"),"|").length:1;
      mounts.push({system:system.name,station:mount.name,store,rack,count});
    }
  }
  if(year!==undefined)years.add(year);
  return {years:[...years].sort((a,b)=>a-b),mounts};
}
export type LoadoutInfo=ReturnType<typeof loadoutInfo>;

// One entry per store and loadout, regardless of rack size or repeated stations.
// Unlike a single preview pose, compatibility covers every dated alternative.
export function carriedStores(doc:Document) {
  const stores=new Map<string,Set<string>>();
  const sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
  const stations=hardpoints(doc);
  for (const load of aircraftLoadouts(doc)) {
    if (!load.id) continue;
    for (const station of stations) {
      const variant=sections.get((station.name+load.id).toLowerCase());
      for (const mount of variant?.keys ?? []) {
        if (!/^station\d+$/i.test(mount.name)) continue;
        const alias=mount.value.split("|")[0].trim();
        const dated=value(sections.get("weaponsystems"),alias);
        const alternatives=dated ? storeTimeline(dated).map(item=>item.store) : [alias];
        for (const store of alternatives) {
          if (!store || /^(none|empty|dummy)$/i.test(store)) continue;
          const id=store.toLowerCase();
          if (!stores.has(id)) stores.set(id,new Set());
          stores.get(id).add(load.label);
        }
      }
    }
  }
  return stores;
}

export interface AircraftMatch {aircraft:string;loads:string[];source:string;patch?:string}

export async function weaponAircraft(catalog:Catalog,materials:Materials,cancelled:()=>boolean) {
  const index=new Map<string,AircraftMatch[]>();
  const candidates=new Map<string,{aircraft:string;file:CatalogFile;patch?:string}>();
  for (const [aircraft,refs] of catalog.units) {
    const ref=catalog.ordered(refs.filter(r=>r.kinds.some(k=>/^(aircraft|helicopter|vtol)$/i.test(k))))[0];
    if (ref) candidates.set(ref.file.uri,{aircraft,file:ref.file});
  }
  // Extend/prepend files don't register as new units. Keep their provenance
  // separate from the underlying aircraft and from other mods' patches.
  for (const file of catalog.kitTemplates) {
    if (candidates.has(file.uri)) continue;
    const bases=catalog.symbolFiles.get(uriKey(file.uri))?.bases;
    if (!bases?.some(b=>/(^|\/)aircraft\/[^/]+\.ini$/i.test(b.path))) continue;
    if (cancelled()) return;
    const raw=await materials.readIni(file);
    const target=raw?.modifiers.find(m=>m.name==="extend" || m.name==="prepend")?.args;
    const aircraft=target?.replace(/\\/g,"/").match(/(?:^|\/)aircraft\/([^/]+)\.ini$/i)?.[1];
    if (aircraft) candidates.set(file.uri,{aircraft,file,patch:file.rel});
  }
  for (const {aircraft,file,patch} of candidates.values()) {
    if (cancelled()) return;
    const doc=await readEntityDefinition(file,catalog,materials);
    if (!doc) continue;
    for (const [id,loads] of carriedStores(doc)) {
      if (!index.has(id)) index.set(id,[]);
      index.get(id).push({aircraft,loads:[...loads],source:file.source,patch});
    }
  }
  for (const matches of index.values()) matches.sort((a,b)=>a.aircraft.localeCompare(b.aircraft) || a.source.localeCompare(b.source));
  return index;
}

// Build preview-only sections so station and rack transforms use the same scene
// hierarchy, geometry lookup and handedness as authored aircraft submodels.
export async function applyAircraftLoadout(doc:Document,id:string,catalog:Catalog,materials:Materials,info=loadoutInfo(doc,id)) {
  const warnings=new Set<string>();
  const sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
  const list=sections.get("submodels") ?? sections.get("models");
  if (!id || !list) return [];
  const used=new Set(sections.keys());
  const models=new Map<string,IniSection>();
  function add(label:string,parent:string,keys:Record<string,string>,source:IniSection) {
    let name=label;
    while (used.has(name.toLowerCase())) name+="_";
    used.add(name.toLowerCase());
    const section=parse("["+name+"]\nParent="+parent+"\n"+Object.entries(keys).filter(([,v])=>v).map(([k,v])=>k+"="+v).join("\n")).sections[0];
    section.source=source.source;
    const entry=parse("[List]\nSubModel_"+name+"="+name).sections[0].keys[0];
    list.keys.push({...entry,section:list});
    doc.sections.push(section);
    sections.set(name.toLowerCase(),section);
    return name;
  }
  const hidden=new Set(split(value(sections.get("weaponsystems"),id+"_SubModelsToHide"),",").map(n=>n.toLowerCase()));
  for (const system of doc.sections.filter(s=>/^WeaponSystem\d+$/i.test(s.name))) {
    const variant=sections.get((system.name+id).toLowerCase()) ?? system;
    for (const name of split(value(variant,"SubModelsToHide"),",")) {
      hidden.add(name.toLowerCase());
      hidden.add(name.toLowerCase()+"_d");
    }
  }
  for (const {system,station:mount,rack,store} of info.mounts) {
    const station=sections.get(system.toLowerCase()),variant=sections.get((system+id).toLowerCase());
    const key=store.toLowerCase();
    if (!models.has(key)) {
      const file=catalog.ordered(catalog.paths.get("ammunition/"+key+".ini") ?? [])[0]?.file;
      const definition=file && await readEntityDefinition(file,catalog,materials);
      models.set(key,definition?.sections.find(s=>/^models$/i.test(s.name)));
    }
    const model=models.get(key), mesh=value(model,"ResourcesMesh") ?? value(model,"Mesh");
    const position=value(station,mount);
    if (!mesh || !position) {warnings.add("No preview "+(!mesh?"mesh for "+store:"position for "+mount)+" in "+variant.name);continue;}
    const anchor=add(station.name+" "+mount,value(station,mount+"Parent") || "RootObject",{Mesh:"Dummy",Position:position,Rotation:value(station,mount+"Rotation")},variant);
    const positions=rack?slots(value(station,rack+"Positions"),"|"):["0,0,0"];
    if (!positions.length) {warnings.add("Missing "+rack+"Positions in "+station.name);continue;}
    const rotations=rack?slots(value(station,rack+"Rotations"),"|"):[];
    for (const [i,pos] of positions.entries()) {
      if (!pos) continue;
      add(anchor+" "+store+" "+(i+1),anchor,{Mesh:mesh,Position:pos,Rotation:rotations[i],Scale:value(model,"Scale"),
        ResourcesMeshFolder:value(model,"ResourcesFolder"),RootMesh:value(model,"ResourcesRoot") || mesh,
        ResourcesMaterialFolder:value(model,"ResourcesMaterialFolder") || value(model,"ResourcesFolder"),
        Material:value(model,"ResourcesMaterial"),MaterialTextureDiffuse:value(model,"MaterialTextureDiffuse")},variant);
    }
  }
  // Disabling a Unity object also disables all authored children in its hierarchy.
  for (const part of doc.sections) {
    let node=part;
    const visited=new Set<IniSection>();
    while (node && !visited.has(node)) {
      if (hidden.has(node.name.toLowerCase())) {
        part.keys.unshift({...parse("[Part]\nIsVisible=false").sections[0].keys[0],section:part});
        break;
      }
      visited.add(node);
      node=sections.get(value(node,"Parent")?.toLowerCase());
    }
  }
  return [...warnings];
}
