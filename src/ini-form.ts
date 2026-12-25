import {parse,sectionGroup} from "./ini";
import {formCollection,type Collection} from "./ini-collection";
import {colliderEdits,mergeFormColliders,type ColliderAction,type ColliderList} from "./ini-form-colliders";
import {iniCategories,promotedDivider} from "./ini-categories";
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
    if (sectionId==="airgroup") for (const refs of catalog.units.values()) {
      const unit=refs.find(r=>r.kinds.some(kind=>["aircraft","helicopter"].includes(kind)));
      if (unit) add(unit.name,"Default,1");
    }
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
  line:number; name:string; category?:boolean;level?:number;colliderLists?:ColliderList[];embeddedIn?:number; properties:FormProperty[];
}
export interface FormProperty {line:number;name:string;value:string;numeric:boolean;options:string[];unit?:string;groups?:string[];collection?:Collection}
export type FormAction = ColliderAction
  | {kind:"promoteCategory"|"addCategory"|"addSubcategory"|"renameCategory"|"addSection"|"renameSection";line:number;name:string}
  | {kind:"addProperty"|"editProperty";line:number;name:string;value:string;group?:string}
  | {kind:"removeProperty"|"removeSection";line:number};

export function formSections(doc:ReturnType<typeof parse>,uri="",units=new Map<number,string>()):FormSection[] {
  const group=family(uri,doc),{categories,propertyGroups}=iniCategories(doc);
  const fields=(entries:typeof doc.entries)=>entries.map(({line,name,value,section})=>{
    const rule=valueRule(group,section?.name,name,undefined)?.type,type=rule ?? scalarType(value);
    const collection=formCollection(doc,section?.name,name,value,rule,units.get(line));
    return {line,name,value,numeric:["integer","count","number","latitude","longitude"].includes(type),options:choices(type),collection,unit:units.get(line),groups:propertyGroups.get(line)};
  });
  const sections=doc.sections.map(s=>({line:s.line,name:s.name,properties:fields(s.keys)}));
  const global=doc.entries.filter(e=>!e.section);
  if (global.length || !sections.length) sections.unshift({line:-1,name:"File properties",properties:fields(global)});
  mergeFormColliders(doc,sections);
  return [...sections,...categories.map(c=>({...c,category:true,properties:[]}))].sort((a,b)=>a.line-b.line);
}

// All locations refer to the original document, including duplicate headers and keys.
export function formEdits(doc:ReturnType<typeof parse>,action:FormAction,eol:string) {
  if ("list" in action) return colliderEdits(doc,action,eol).sort((a,b)=>a.line-b.line || a.start-b.start);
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
  if (action.kind==="promoteCategory") {
    const heading=iniCategories(doc).categories.find(c=>c.line===action.line && c.name===name);
    const text=heading && promotedDivider(lines[heading.line]);
    if (text===undefined) throw Error("This heading cannot be promoted.");
    return [replace(heading.line,0,lines[heading.line].length,text)];
  }
  const category=action.kind==="addCategory" || action.kind==="addSubcategory" || action.kind==="renameCategory";
  if (action.kind==="addSection" || action.kind==="renameSection" || category) {
    if (!name || /[\[\]#;]/.test(name) || name.includes("//") || (!category && parse("["+name+"]").sections[0]?.name!==name))
      throw Error("Enter a section name without brackets or comment markers.");
    if ((action.kind==="addSection" || action.kind==="renameSection" && section?.name.toLowerCase()!==name.toLowerCase())
      && sections.some(s=>s.name.toLowerCase()===name.toLowerCase())) throw Error("This section already exists.");
    if (action.kind!=="renameSection") {
      if (category && (!/[\p{L}\p{N}]/u.test(name) || /^[-=*]|[-=*]$/.test(name))) throw Error("Enter a category title without divider characters at either end.");
      const {categories}=iniCategories(doc),parent=categories.find(c=>c.line===action.line);
      if (action.kind==="renameCategory") {
        if (!parent) throw Error("The category has moved.");
        const start=lines[parent.line].indexOf(parent.name);
        return [replace(parent.line,start,start+parent.name.length,name)];
      }
      if (action.kind==="addSubcategory" && (!parent || parent.level>=3)) throw Error("Choose a parent category with room for another level.");
      const heading=action.kind==="addSubcategory" ? (parent.level===1 ? "[ ===== "+name+" ===== ]" : "[ ----- "+name+" ----- ]")
        : category ? "[---------- "+name+" ----------]" : "["+name+"]";
      if (action.line>=0) {
        if (action.kind==="addCategory" ? !section : !parent) throw Error("The category or section has moved.");
        const before=action.kind==="addCategory" ? action.line :
          categories.find(c=>c.line>action.line && (action.kind!=="addSubcategory" || c.level<=parent.level))?.line;
        if (before!==undefined) {
          if (doc.modifiers.findLast(m=>m.line<before && /^(repeat|end)$/.test(m.name))?.name==="repeat")
            throw Error("Choose a position outside the repeat block.");
          return [replace(before,0,0,heading+eol+(category ? "" : eol))];
        }
      }
      if (doc.issues.some(issue=>issue.message==="Missing #!end."))
        throw Error("Close the unfinished #!repeat block before adding a section at the end of the file.");
      const prefix=lines[end].length ? eol+eol : end>0 && lines[end-1].trim() ? eol : "";
      return [replace(end,lines[end].length,lines[end].length,prefix+heading+eol)];
    }
    if (section) return [replace(section.line,section.start,section.start+section.name.length,name)];
  } else if (action.kind==="addProperty" || action.kind==="editProperty") {
    if (typeof action.value!=="string" || /[\r\n]/.test(action.value)) throw Error("Use a single-line value.");
    const value=action.value.trim();
    const parsed=parse(name+"="+value).entries[0];
    if (!name || !parsed || parsed.name!==name) throw Error("Enter a valid property name.");
    if (parsed.value!==value) throw Error("A comment marker would truncate this value.");
    if (action.kind==="editProperty" && key) {
      if (key.name.toLowerCase()!==name.toLowerCase() && entries.some(k=>k.section===key.section && k.name.toLowerCase()===name.toLowerCase()))
        throw Error("This property already exists in the section.");
      const edits=[];
      if (key.name!==name) edits.push(replace(key.line,key.start,key.start+key.name.length,name));
      if (key.value!==value) edits.push(replace(key.line,key.valueStart,key.valueStart+key.value.length,value));
      return edits;
    }
    if (action.kind==="addProperty" && entries.some(k=>k.section===section && k.name.toLowerCase()===name.toLowerCase()))
      throw Error("This property already exists in the section.");
    if (action.kind==="addProperty" && section) {
      const boundary=doc.modifiers.find(m=>m.line>section.line)?.line ?? Infinity;
      const fields=section.keys.filter(k=>k.line<boundary);
      let line=fields.at(-1)?.line ?? section.line,divider="";
      const group=action.group?.trim();
      if (group) {
        if (/[\r\n]/.test(group) || !/[\p{L}\p{N}]/u.test(group) || /^[-=*]|[-=*]$/.test(group))
          throw Error("Enter a single-line property group title without divider characters at either end.");
        const {propertyGroups}=iniCategories(doc);
        let active="",last:number|undefined;
        for (const field of fields) {
          active=propertyGroups.get(field.line)?.at(-1)?.toLowerCase() ?? active;
          if (active===group.toLowerCase()) last=field.line;
        }
        if (last!==undefined) line=last;
        else divider="# ----- "+group+" -----"+eol;
      }
      return [replace(line,lines[line].length,lines[line].length,eol+divider+name+"="+value)];
    }
    if (action.kind==="addProperty" && action.line===-1) {
      const at=lines.findIndex(raw=>/^\s*(?:#!repeat\b|\[|[^#;\s/].*=)/i.test(raw));
      if (at>=0) return [replace(at,0,0,name+"="+value+eol)];
      return [replace(end,lines[end].length,lines[end].length,(lines[end] ? eol : "")+name+"="+value+eol)];
    }
  }
  throw Error("This property or section is no longer available.");
}
