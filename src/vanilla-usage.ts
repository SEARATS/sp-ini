import {ignoredRules} from "./ini-edits";
import type {parse} from "./ini";

type Document = ReturnType<typeof parse>;
interface Frequency {name:string; files:number}
interface Section extends Frequency {keys:Map<string,Frequency>}
interface Profile {files:number; sections:Map<string,Section>}

type PackedSection = [name:string,files:number,keys:Record<string,number>];
type PackedProfiles = Record<string,[files:number,sections:PackedSection[]]>;
const unitFamilies=new Set(["vessels","aircraft","biologic","land_units"]);
const supported=new Set(["vessels","aircraft","biologic","land_units","ammunition","animations","mission","variants","squadrons"]);
const bundled=require("./vanilla-common.json") as PackedProfiles;
const decoded=new Map<string,Profile>();
function bundledProfile(id:string) {
  if (!Object.hasOwn(bundled,id)) return;
  if (!decoded.has(id)) {
    const [files,rows]=bundled[id], sections=new Map<string,Section>();
    for (const [name,count,fields] of rows) sections.set(name.toLowerCase(),{name,files:count,
      keys:new Map(Object.entries(fields).map(([key,n])=>[key.toLowerCase(),{name:key,files:n}]))});
    decoded.set(id,{files,sections});
  }
  return decoded.get(id);
}

const inherited=(doc:Document)=>doc.modifiers.some(m=>["extend","prepend","copy","alias"].includes(m.name));
const unitType=(doc:Document)=>doc.sections.find(s=>/^general$/i.test(s.name))?.keys.find(k=>/^unittype$/i.test(k.name))?.value.toLowerCase();

function count<T extends Frequency>(records:Map<string,T>,name:string,create:()=>T) {
  const id=name.toLowerCase(), record=records.get(id) ?? create();
  record.files++;
  records.set(id,record);
  return record;
}

export class VanillaUsage {
  private profiles=new Map<string,Profile>();

  add(group:string,doc:Document) {
    if (!supported.has(group) || inherited(doc)) return;
    const type=unitType(doc);
    const distinct=new Map<string,{name:string;keys:Map<string,string>}>();
    for (const section of doc.sections) {
      const id=section.name.toLowerCase(), record=distinct.get(id) ?? {name:section.name,keys:new Map()};
      for (const key of section.keys) record.keys.set(key.name.toLowerCase(),key.name);
      distinct.set(id,record);
    }
    const groups=type ? [group,group+"/"+type] : [group];
    if (type && unitFamilies.has(group)) groups.push("units");
    for (const id of groups) {
      const profile=this.profiles.get(id) ?? {files:0,sections:new Map<string,Section>()};
      this.profiles.set(id,profile);
      profile.files++;
      for (const [section,{name,keys}] of distinct) {
        const record=count(profile.sections,section,()=>({name,files:0,keys:new Map()}));
        for (const [key,name] of keys) count(record.keys,key,()=>({name,files:0}));
      }
    }
  }

  commonProfiles():PackedProfiles {
    const output:PackedProfiles={};
    for (const id of [...this.profiles.keys()].sort()) {
      const profile=this.profiles.get(id), rows:PackedSection[]=[];
      for (const key of [...profile.sections.keys()].sort()) {
        const section=profile.sections.get(key);
        if (section.files<Math.max(2,profile.files*0.05) || /[{}]/.test(key)) continue;
        const fields:Record<string,number>=Object.create(null);
        for (const id of [...section.keys.keys()].sort()) {
          const field=section.keys.get(id);
          if (field.files>=Math.max(2,section.files*0.05) && !/[{}]/.test(id)) fields[field.name]=field.files;
        }
        rows.push([section.name,section.files,fields]);
      }
      if (rows.length) output[id]=[profile.files,rows];
    }
    return output;
  }

  profile(group:string,doc:Document) {
    const id=group+"/"+unitType(doc);
    return this.profiles.get(id) ?? this.profiles.get(group) ?? bundledProfile(id) ?? bundledProfile(group);
  }

  *warnings(group:string,doc:Document) {
    for (const omission of this.omissions(group,doc))
      if (!ignoredRules(doc.lines[omission.section.line]).includes(omission.code)) yield omission;
  }

  private *omissions(group:string,doc:Document) {
    const type=unitType(doc);
    if (inherited(doc) || doc.modifiers.some(m=>m.name==="repeat") ||
        !unitFamilies.has(group)) return;
    if (!type && doc.sections.filter(s=>/^(physics|models|buoyancy|sensordata|performance|flightcontrols)$/i.test(s.name)).length<2) return;
    const id=group+"/"+type;
    const profile=type ? this.profiles.get(id) ?? bundledProfile(id) : this.profile(group,doc);
    if (!profile || profile.files<20) return;
    const present=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
    const general=present.get("general") ?? doc.sections[0];
    for (const [id,section] of profile.sections) {
      if (/[\d{}]/.test(id) || section.files<20) continue;
      const local=present.get(id);
      if (!local) {
        if (section.files/profile.files>=0.98)
          yield {section:general,code:"missing-common-section",message:`Missing [${section.name}]. It appears in ${section.files} of ${profile.files} standalone vanilla ${type ?? group} files.`};
        continue;
      }
      const keys=new Set(doc.sections.filter(s=>s.name.toLowerCase()===id).flatMap(s=>s.keys.map(k=>k.name.toLowerCase())));
      for (const [key,field] of section.keys) {
        if (keys.has(key) || /[\d{}]/.test(key) || field.files/section.files<0.98) continue;
        yield {section:local,code:"missing-common-property",message:`[${local.name}] usually includes ${field.name}. It appears in ${field.files} of ${section.files} comparable vanilla files with this section.`};
      }
    }
  }
}
