import {parse, type IniSource} from "./ini";
import type {EntityPart} from "./entity-model";

const fields=["Position","Rotation","Scale"] as const;
type Field=typeof fields[number];
export type TransformPatch=Partial<Record<Field,number[]>>;

export function editableSections(input:string | ReturnType<typeof parse>,uri:string,parts:EntityPart[]) {
  const doc=typeof input==="string" ? parse(input) : input;
  const sections=new Map<string,typeof doc.sections[number]>();
  for (const section of doc.sections) {
    const id=section.name.toLowerCase();
    sections.set(id,sections.has(id) ? undefined : section);
  }
  const models=sections.get("models"), sub=sections.get("submodels");
  const declared=new Set((sub?.keys ?? models?.keys.filter(k=>/^submodel(?:\d|_)/i.test(k.name)) ?? [])
    .filter(k=>!k.repeated).map(k=>k.value.toLowerCase()));
  const colliders=sections.get("colliders");
  const count=Number(colliders?.keys.find(k=>/^numberofcolliders$/i.test(k.name))?.value);
  const boxes=new Set(colliders?.keys.filter(k=>!k.repeated && /^collider[1-9]\d*$/i.test(k.name) &&
    Number(k.name.slice(8))<=count).map(k=>k.value.toLowerCase()));
  const result=new Map<string,IniSource>();
  for (const part of parts) {
    const {id,source}=part;
    if (id==="models" || source?.uri!==uri || source.header.toLowerCase()!==id) continue;
    // MeshColliderN only binds a mesh in the game. Only ColliderN accepts a local transform.
    if (part.collider ? !part.primitive || !boxes.has(id) : !declared.has(id)) continue;
    const section=sections.get(id);
    if (!section || section.line!==source.line || section.keys.some(k=>k.repeated)) continue;
    result.set(id,source);
  }
  return result;
}

// One transaction, only replacing value spans so existing comments and key spelling survive.
export function transformEdits(text:string,source:IniSource,patch:TransformPatch,eol:string) {
  const doc=parse(text);
  const section=doc.sections.find(s=>s.line===source.line && s.name===source.header);
  if (!section || !patch || typeof patch!=="object") throw Error("Refresh the preview before editing.");
  const edits:{line:number;start:number;length:number;text:string}[]=[];
  const additions:string[]=[];
  for (const name of fields) {
    const v=patch[name];
    if (v===undefined) continue;
    if (!Array.isArray(v) || v.length!==3 || !v.every(n=>Number.isFinite(n) && Math.abs(n)<1e21))
      throw Error("Enter three finite numbers for "+name+".");
    const matches=section.keys.filter(k=>k.name.toLowerCase()===name.toLowerCase());
    if (matches.length>1) throw Error("Resolve duplicate "+name+" keys before editing.");
    const entry=matches[0];
    const raw=entry?.value.split(",") ?? [];
    const value=v.map((n,i)=>raw[i]?.trim() && Number(raw[i])===n ? raw[i] : String(n)).join(",");
    if (entry) {
      if (entry.value!==value) edits.push({line:entry.line,start:entry.valueStart,length:entry.value.length,text:value});
    } else additions.push(name+"="+value);
  }
  if (additions.length) {
    const line=section.line;
    edits.push({line,start:doc.lines[line].length,length:0,text:eol+additions.join(eol)});
  }
  return edits;
}
