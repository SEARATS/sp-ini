import {field as entry} from "./ini";
import {ignoredRules} from "./ini-edits";
import type {IniSection,parse} from "./ini";
import {inheritsEntries,unitType} from "./vanilla-usage";

const levels={error:1,warning:2,information:3,hint:4} as const;
export type MissingLevel=keyof typeof levels;
type RuleMap=Record<string,MissingLevel|"off">;
interface ProfileSettings {sections?:RuleMap;properties?:RuleMap}
export type MissingSettings=Record<string,Record<string,ProfileSettings>>;
interface FieldRule {name:string;level:MissingLevel}
interface SectionRule {name:string;level?:MissingLevel;fields:Map<string,FieldRule>}

const prefix="seapowerIni.missingEntries.";
const contributions=require("../package.json").contributes.configuration.properties;
const defaults:MissingSettings={};
for (const key of Object.keys(contributions).filter(key=>key.startsWith(prefix))) {
  const [family,type,kind]=key.slice(prefix.length).split(".");
  ((defaults[family] ??= {})[type] ??= {})[kind]=contributions[key].default;
}

export class MissingEntries {
  private profiles=new Map<string,Map<string,SectionRule>>();

  constructor(settings:MissingSettings={}) {
    for (const [family,types] of Object.entries(defaults)) for (const [type,base] of Object.entries(types)) {
      const sections=new Map<string,SectionRule>(),custom=settings?.[family]?.[type];
      this.profiles.set(family+"/"+type,sections);
      for (const kind of ["sections","properties"] as const) {
        for (const source of [base[kind],custom?.[kind]]) for (const [path,level] of Object.entries(source ?? {})) {
          if (level!=="off" && !Object.hasOwn(levels,level)) continue;
          const parts=path.split("/").map(s=>s.trim());
          if (parts.some(s=>!s) || parts.length!==(kind==="sections" ? 1 : 2)) continue;
          const [name,key]=parts,id=name.toLowerCase();
          const rule:SectionRule=sections.get(id) ?? {name,fields:new Map()};
          sections.set(id,rule);
          if (!key) rule.level=level==="off" ? undefined : level;
          else if (level==="off") rule.fields.delete(key.toLowerCase());
          else rule.fields.set(key.toLowerCase(),{name:key,level});
        }
      }
    }
  }

  *check(family:string,doc:ReturnType<typeof parse>) {
    if (!doc.sections.length || inheritsEntries(doc) || doc.modifiers.some(m=>m.name==="repeat")) return;
    const type=unitType(doc);
    if (!type && doc.sections.filter(s=>/^(physics|models|buoyancy|sensordata|performance|flightcontrols)$/i.test(s.name)).length<2) return;
    const rules=this.profiles.get(family+"/"+(type || "untyped"));
    if (!rules) return;
    const present=new Map<string,{section:IniSection;keys:Set<string>}>();
    for (const section of doc.sections) {
      const id=section.name.toLowerCase(),local=present.get(id) ?? {section,keys:new Set<string>()};
      for (const key of section.keys) local.keys.add(key.name.toLowerCase());
      for (const key of section.ignoredProperties ?? []) local.keys.add(key);
      present.set(id,local);
    }
    const anchor=present.get("general")?.section ?? doc.sections[0];
    for (const [id,rule] of rules) {
      const local=present.get(id);
      if (!local) {
        if (rule.level && !ignoredRules(doc.lines[anchor.line]).includes("missing-common-section"))
          yield {section:anchor,fix:{kind:"addSection" as const,line:-1,name:rule.name},code:"missing-common-section",level:rule.level,severity:levels[rule.level],message:`Missing [${rule.name}].`};
      } else {
        for (const [key,field] of rule.fields) if (!local.keys.has(key)&&
          !(id==="general"&&/^(frontalarea|sidearea|bottomarea|volume)$/.test(key)&&Number(entry(present.get("measured")?.section,key)?.value)>0))
          yield {section:local.section,fix:{kind:"addProperty" as const,line:local.section.line,name:field.name,value:""},code:"missing-common-property",level:field.level,severity:levels[field.level],message:`Missing ${field.name} in [${local.section.name}].`};
      }
    }
  }
}
export const defaultMissingEntries=new MissingEntries();
