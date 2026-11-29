import {systemMeshKey} from "./entity-model";
import type {IniSection, parse} from "./ini";

export const flightSection = /^(?:flightdeck|(?:elevator|launchpoint|recoverypoint|taxipoint|taxipath)\d+)$/i;
const systemSection = /^(?:(?:rudder|propulsion|weapon|sensor|decoy|combat)system\d+|controlsystem|mainpowersystem)$/i;
const association = /^associated(sensors?|magazines?)(?:_?\d+)?$/i;
type Role = "selected" | "sensor" | "magazine";
export interface SectionTargets {
  emitter?:string;
  id: string;
  roles: Map<string,Role>;
}

export function hasSectionPreview(section:IniSection) {
  return flightSection.test(section.name) || systemSection.test(section.name) || /^(models|colliders|particles)$/i.test(section.name) ||
    section.keys.some(k=>/^mesh$/i.test(k.name) || (/^moduletype$/i.test(k.name) && /magazine$/i.test(k.value)));
}

export function sectionTargets(doc:ReturnType<typeof parse>, section:IniSection):SectionTargets {
  const roles=new Map<string,Role>(), id=section.name.toLowerCase();
  const sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
  function add(key:string,role:Role) {
    if (!roles.has(key)) roles.set(key,role);
  }
  function include(s:IniSection,role:Role) {
    const name=s.name.toLowerCase();
    add(name,role);
    add("object:"+name,role);
    if (flightSection.test(name)) return;
    for (const key of s.keys) {
      if (!systemMeshKey.test(key.name) && !/^collider$/i.test(key.name)) continue;
      for (const value of key.value.toLowerCase().split(",")) {
        const part=value.trim();
        if (part && part!=="dummy" && part!=="models" && sections.has(part)) add(part,role);
      }
    }
  }
  include(section,"selected");
  for (const key of section.keys) {
    const kind=association.exec(key.name);
    if (!kind) continue;
    for (const value of key.value.split(",")) {
      const linked=sections.get(value.trim().toLowerCase());
      if (linked) include(linked,/^sensor/i.test(kind[1]) ? "sensor" : "magazine");
    }
  }
  return {id,roles};
}

export function isSystemAssociation(key:string) { return association.test(key); }
