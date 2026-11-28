import {parse,sectionGroup} from "./ini";
import {choices,scalarType,valueRule} from "./values";
import {family,type Catalog} from "./catalog";

export interface FormSuggestion {name:string;example?:string}
export function formSuggestions(catalog:Catalog,uri:string,doc:ReturnType<typeof parse>,line?:number) {
  const group=family(uri,doc), section=doc.sections.find(s=>s.line===line);
  const result=new Map<string,FormSuggestion>();
  const add=(name:string,example?:string)=>{if (!result.has(name.toLowerCase())) result.set(name.toLowerCase(),{name,example});};
  const profile=catalog.vanillaUsage.profile(group,doc) ?? catalog.vanillaUsage.profile("units",doc);
  const sectionId=section?.name.toLowerCase();
  const knownSection=profile?.sections.get(sectionId) ?? profile?.sections.get(sectionId?.replace(/\d+$/, "1"));
  const frequency=line===undefined ? profile?.sections : knownSection?.keys;
  if (line===undefined) {
    const schemas=[...catalog.sections.values()];
    const same=schemas.map(groups=>groups.get(group)).filter(Boolean);
    for (const s of same.length ? same : schemas.map(groups=>groups.values().next().value)) add(s.name);
    for (const item of frequency?.values() ?? []) add(item.name);
    for (const s of doc.sections) result.delete(s.name.toLowerCase());
  } else {
    if (section) {
      for (const schema of catalog.schemas(section.name,group))
        for (const k of schema.keys.values()) add(k.name,k.example);
      for (const other of doc.sections.filter(s=>sectionGroup(s.name)===sectionGroup(section.name)))
        for (const k of other.keys) add(k.name,k.value);
    }
    for (const item of frequency?.values() ?? []) add(item.name);
    for (const k of section?.keys ?? doc.entries.filter(e=>!e.section)) result.delete(k.name.toLowerCase());
  }
  const usage=(name:string)=>frequency?.get(name.toLowerCase())?.files ?? 0;
  return [...result.values()].sort((a,b)=>usage(b.name)-usage(a.name) || a.name.localeCompare(b.name));
}

export interface FormSection {
  line:number; name:string; properties:FormProperty[];
}
export interface FormProperty {line:number;name:string;value:string;numeric:boolean;options:string[];unit?:string}
export type FormAction =
  | {kind:"addSection"|"renameSection";line:number;name:string}
  | {kind:"addProperty"|"editProperty";line:number;name:string;value:string}
  | {kind:"removeProperty"|"removeSection";line:number};

export function formSections(doc:ReturnType<typeof parse>,uri="",units=new Map<number,string>()):FormSection[] {
  const group=family(uri,doc);
  const fields=(entries:typeof doc.entries)=>entries.map(({line,name,value,section})=>{
    const type=valueRule(group,section?.name,name,undefined)?.type ?? scalarType(value);
    return {line,name,value,numeric:["integer","count","number","latitude","longitude"].includes(type),options:choices(type),unit:units.get(line)};
  });
  const sections=doc.sections.map(s=>({line:s.line,name:s.name,properties:fields(s.keys)}));
  const global=doc.entries.filter(e=>!e.section);
  if (global.length || !sections.length) sections.unshift({line:-1,name:"File properties",properties:fields(global)});
  return sections;
}

// All locations refer to the original document, including duplicate headers and keys.
export function formEdits(doc:ReturnType<typeof parse>,action:FormAction,eol:string) {
  const {lines,sections,entries}=doc;
  const section=sections.find(s=>s.line===action.line);
  const key=entries.find(e=>e.line===action.line);
  const replace=(line:number,start:number,end:number,text:string,endLine=line)=>({line,start,endLine,end,text});
  const end=lines.length-1;
  const erase=(line:number)=>line<end ? replace(line,0,0,"",line+1) : replace(line,0,lines[line].length,"");
  if (action.kind==="removeProperty" && key) return [erase(key.line)];
  if (action.kind==="removeSection" && section) return [erase(section.line),...section.keys.map(e=>erase(e.line))];
  if (!("name" in action) || typeof action.name!=="string" || /[\r\n]/.test(action.name)) throw Error("Invalid edit target.");
  const name=action.name.trim();
  if (action.kind==="addSection" || action.kind==="renameSection") {
    if (!name || /[\[\]]/.test(name) || parse("["+name+"]").sections[0]?.name!==name)
      throw Error("Enter a section name without brackets or comment markers.");
    if (action.kind==="addSection") {
      if (doc.issues.some(issue=>issue.message==="Missing #!end."))
        throw Error("Close the unfinished #!repeat block before adding a section at the end of the file.");
      const prefix=lines[end].length ? eol+eol : end>0 && lines[end-1].trim() ? eol : "";
      return [replace(end,lines[end].length,lines[end].length,prefix+"["+name+"]"+eol)];
    }
    if (section) return [replace(section.line,section.start,section.start+section.name.length,name)];
  } else if (action.kind==="addProperty" || action.kind==="editProperty") {
    if (typeof action.value!=="string" || /[\r\n]/.test(action.value)) throw Error("Use a single-line value.");
    const value=action.value.trim();
    const parsed=parse(name+"="+value).entries[0];
    if (!name || !parsed || parsed.name!==name) throw Error("Enter a valid property name.");
    if (parsed.value!==value) throw Error("A comment marker would truncate this value.");
    if (action.kind==="editProperty" && key) {
      const edits=[];
      if (key.name!==name) edits.push(replace(key.line,key.start,key.start+key.name.length,name));
      if (key.value!==value) edits.push(replace(key.line,key.valueStart,key.valueStart+key.value.length,value));
      return edits;
    }
    if (action.kind==="addProperty" && entries.some(k=>k.section===section && k.name.toLowerCase()===name.toLowerCase()))
      throw Error("This property already exists in the section.");
    if (action.kind==="addProperty" && section) {
      const boundary=doc.modifiers.find(m=>m.line>section.line)?.line ?? Infinity;
      const line=section.keys.filter(k=>k.line<boundary).at(-1)?.line ?? section.line;
      return [replace(line,lines[line].length,lines[line].length,eol+name+"="+value)];
    }
    if (action.kind==="addProperty" && action.line===-1) {
      const at=lines.findIndex(raw=>/^\s*(?:#!repeat\b|\[|[^#;\s/].*=)/i.test(raw));
      if (at>=0) return [replace(at,0,0,name+"="+value+eol)];
      return [replace(end,lines[end].length,lines[end].length,(lines[end] ? eol : "")+name+"="+value+eol)];
    }
  }
  throw Error("This property or section is no longer available.");
}
