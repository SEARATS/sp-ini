import {field,type IniSection} from "./ini";
import {systemMeshKey} from "./entity-model";
import type {Catalog} from "./catalog";
import type {KitPart} from "./kitbash-library";

export interface MeshSystem {
  tags:string[];
  names:string[];
  ammo:string[];
}

export function bindMeshSystems(parts:KitPart[],sections:Map<string,IniSection>) {
  const bindings=new Map<string,MeshSystem[]>();
  const magazines=new Set<string>();
  const colliderOwners=new Map<string,string[]>();
  const split=(value:string | undefined)=>(value || "").split(",").map(v=>v.trim().toLowerCase()).filter(Boolean);
  for (const section of sections.values()) {
    for (const id of split(field(section,"associatedmagazine")?.value)) magazines.add(id);
  }
  for (const part of parts) {
    if (part.role==="Body") continue;
    for (const collider of split(field(sections.get(part.section.toLowerCase()),"collider")?.value)) {
      if (!colliderOwners.has(collider)) colliderOwners.set(collider,[]);
      colliderOwners.get(collider).push(part.section.toLowerCase());
    }
  }
  for (const [id,section] of sections) {
    const read=(key:string)=>field(section,key)?.value;
    const magazine=magazines.has(id) || /^magazine\d+$/i.test(id) || /magazine$/i.test(read("moduletype") || "");
    const group=magazine ? "Magazine" : /^(sensor|weapon|decoy|propulsion|rudder|combat)system\d+$/i.exec(section.name)?.[1];
    if (!group) continue;
    const linked=split(read("associatedmagazine"));
    const tag=group[0].toUpperCase()+group.slice(1).toLowerCase();
    const tags=[...new Set([tag,read("type"),read("moduletype"),...(linked.length?["Magazine-fed"]:[])].filter(Boolean))];
    const names=[section.name,read("systemname"),read("systemgroup"),read("name"),...linked].filter(Boolean);
    const ammo=[section,...linked.map(name=>sections.get(name)).filter(Boolean)].flatMap(s=>
      s.keys.filter(k=>/^ammunition(?:\d+)?$/i.test(k.name)).map(k=>k.value));
    const system={tags,names,ammo:[...new Set(ammo)]};
    const targets=section.keys.filter(k=>systemMeshKey.test(k.name)).flatMap(k=>split(k.value));
    for (const collider of split(read("collider"))) targets.push(...(colliderOwners.get(collider) ?? []));
    if (magazine) targets.push(id);
    for (const target of new Set(targets)) {
      if (target==="dummy") continue;
      if (!bindings.has(target)) bindings.set(target,[]);
      bindings.get(target).push(system);
    }
  }
  for (const part of parts) {
    let id=part.section.toLowerCase();
    const seen=new Set<string>(),systems=new Set<MeshSystem>();
    while (id && !seen.has(id)) {
      seen.add(id);
      for (const system of bindings.get(id) ?? []) systems.add(system);
      id=field(sections.get(id),"parent")?.value.toLowerCase();
    }
    if (systems.size) part.systems=[...systems];
  }
}

export function systemSearchLabels(systems:MeshSystem[],index:Catalog,localeFolder:string,localized?:Set<string>) {
  const labels=new Set<string>();
  for (const {names,ammo,tags} of systems) {
    for (const name of [...names,...ammo,...tags]) labels.add(name);
    for (const folder of new Set([localeFolder,"language_en"])) {
      const dictionary=index.cardDictionaries.get(folder+"/systemgroups");
      for (const tag of tags) {
        const type=dictionary?.get("systemtypenames")?.get(tag.toLowerCase());
        if (type) labels.add(type);
      }
      for (const name of names) {
        const fields=dictionary?.get("systemnames")?.get(name.toLowerCase())?.split("|");
        if (!fields) continue;
        // Entries have either name|description or short name|full name|description.
        for (const field of fields.slice(0,fields.length>=3 ? 2 : 1)) {
          const label=field.trim();
          if (label) {labels.add(label);localized?.add(label);}
        }
      }
      for (const id of ammo) {
        const text=index.cardDictionaries.get(folder+"/ammunition_names")?.get("ammunitionnames")?.get(id.toLowerCase());
        for (const value of text?.split(",").slice(0,2) ?? []) if (value.trim()) {labels.add(value.trim());localized?.add(value.trim());}
      }
    }
  }
  return [...labels];
}
