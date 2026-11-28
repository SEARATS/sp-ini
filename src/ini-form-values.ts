import type {Catalog} from "./catalog";
import {parse,sectionGroup} from "./ini";
import {meshColliderSections} from "./references";

export interface FormValueRequest {uri:string;text:string;sectionLine:number;key:string;prefix:string;column?:number}
type Provider=(uri:string,doc:ReturnType<typeof parse>,position:{line:number;character:number})=>Promise<string[]>;
export async function formValues({uri,text,sectionLine,key,prefix,column}:FormValueRequest,catalog:Catalog,complete:Provider) {
  const lines=text.split(/\r\n|\n|\r/);
  if (!Number.isInteger(sectionLine) || sectionLine < -1 || sectionLine>=lines.length || /[\r\n=]/.test(key) || /[\r\n]/.test(prefix)) return [];
  // Complete the draft before it is written, with the same section and asset roots as the text editor.
  const line=sectionLine+1,assignment=key+"="+prefix;
  lines.splice(line,0,assignment);
  const doc=parse(lines.join("\n")),entry=doc.entries.find(e=>e.line===line);
  if (!entry) return [];
  if (/^airgroup$/i.test(entry.section?.name) && column===0) {
    const squadrons=catalog.references.get("aircraft/"+key.toLowerCase()+"_squadrons");
    const names=["Default","Random",...[...(squadrons?.values() ?? [])].flat().map(r=>r.name)];
    for (const k of doc.entries) if (k.line!==line && k.name.toLowerCase()===key.toLowerCase())
      names.push(...k.value.split("|").map(row=>row.split(",")[0].trim()));
    return [...new Set(names)].filter(n=>n.toLowerCase().startsWith(prefix.toLowerCase())).slice(0,100);
  }
  const labels=await complete(uri,doc,{line,character:assignment.length});
  const start=prefix.toLowerCase(),seen=new Set<string>();
  const add=(name:string)=>{if (name && name.toLowerCase().startsWith(start)) seen.add(name);};
  for (const label of labels) add(label);
  if (/^(?:mount|parent|containerbase|gun\d+|(?:mesh)?collider\d+|submodel\d+)$/i.test(key)) {
    const numbered=/^(?:mesh)?collider\d+$/i.test(key);
    for (const s of doc.sections) if (s.keys.some(k=>numbered ? /^collider$/i.test(k.name) : /^(?:resources)?mesh$/i.test(k.name))) add(s.name);
  }
  const colliderSections=/^collider$/i.test(key) ? meshColliderSections(doc) : undefined;
  const group=sectionGroup(entry.section?.name ?? "");
  for (const k of doc.entries) if (k.line!==line && k.name.toLowerCase()===key.toLowerCase() &&
      (colliderSections || sectionGroup(k.section?.name ?? "")===group) &&
      (!colliderSections || colliderSections.has(k.section?.name.toLowerCase())===colliderSections.has(entry.section?.name.toLowerCase())))
    for (const part of k.value.split(/[,|]/)) add(part.trim());
  return [...seen].slice(0,100);
}
