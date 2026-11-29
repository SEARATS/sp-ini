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

export const inheritsEntries=(doc:Document)=>doc.modifiers.some(m=>["extend","prepend","copy","alias"].includes(m.name));
export const unitType=(doc:Document)=>doc.sections.find(s=>/^general$/i.test(s.name))?.keys.find(k=>/^unittype$/i.test(k.name))?.value.toLowerCase();

function count<T extends Frequency>(records:Map<string,T>,name:string,create:()=>T) {
  const id=name.toLowerCase(), record=records.get(id) ?? create();
  record.files++;
  records.set(id,record);
  return record;
}

export class VanillaUsage {
  private profiles=new Map<string,Profile>();

  add(group:string,doc:Document) {
    if (!supported.has(group) || inheritsEntries(doc)) return;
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
}
