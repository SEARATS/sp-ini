import {field,parse,type IniSection} from "./ini";
import {readEntityDefinition} from "./entity-selection";
import type {Catalog} from "./catalog";
import type {Materials} from "./materials";

type Document=ReturnType<typeof parse>;
const value=(s:IniSection,key:string)=>field(s,key.toLowerCase())?.value;
const split=(s:string,separator:string)=>s?.split(separator).map(x=>x.trim()).filter(Boolean) ?? [];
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

// Build preview-only sections so station and rack transforms use the same scene
// hierarchy, geometry lookup and handedness as authored aircraft submodels.
export async function applyAircraftLoadout(doc:Document,id:string,catalog:Catalog,materials:Materials) {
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
    return name;
  }
  for (const station of hardpoints(doc)) {
    const variant=sections.get((station.name+id).toLowerCase());
    if (!variant) continue;
    for (const name of split(value(variant,"SubModelsToHide"),",")) {
      const part=sections.get(name.toLowerCase());
      if (part) part.keys.unshift({...parse("[Part]\nIsVisible=false").sections[0].keys[0],section:part});
    }
    for (const mount of variant.keys.filter(k=>/^Station\d+$/i.test(k.name))) {
      const [alias,rack]=split(mount.value,"|");
      const dated=value(sections.get("weaponsystems"),alias);
      const store=(dated?.split("|")[0].split(",")[1] ?? alias)?.trim();
      if (!store || /^(none|empty|dummy)$/i.test(store)) continue;
      const key=store.toLowerCase();
      if (!models.has(key)) {
        const file=catalog.ordered(catalog.paths.get("ammunition/"+key+".ini") ?? [])[0]?.file;
        const definition=file && await readEntityDefinition(file,catalog,materials);
        models.set(key,definition?.sections.find(s=>/^models$/i.test(s.name)));
      }
      const model=models.get(key), mesh=value(model,"ResourcesMesh") ?? value(model,"Mesh");
      const position=value(station,mount.name);
      if (!mesh || !position) {warnings.add("No preview "+(!mesh?"mesh for "+store:"position for "+mount.name)+" in "+variant.name);continue;}
      const anchor=add(station.name+" "+mount.name,value(station,mount.name+"Parent") || "RootObject",{Mesh:"Dummy",Position:position,Rotation:value(station,mount.name+"Rotation")},variant);
      const positions=rack?split(value(station,rack+"Positions"),"|"):["0,0,0"];
      if (!positions.length) {warnings.add("Missing "+rack+"Positions in "+station.name);continue;}
      const rotations=rack?split(value(station,rack+"Rotations"),"|"):[];
      for (const [i,pos] of positions.entries()) {
        add(anchor+" "+store+" "+(i+1),anchor,{Mesh:mesh,Position:pos,Rotation:rotations[i],Scale:value(model,"Scale"),
          ResourcesMeshFolder:value(model,"ResourcesFolder"),RootMesh:value(model,"ResourcesRoot") || mesh,
          ResourcesMaterialFolder:value(model,"ResourcesMaterialFolder") || value(model,"ResourcesFolder"),
          Material:value(model,"ResourcesMaterial"),MaterialTextureDiffuse:value(model,"MaterialTextureDiffuse")},variant);
      }
    }
  }
  return [...warnings];
}
