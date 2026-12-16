import {field,parse,type IniEntry,type IniSection} from "./ini";
import type {FormSection} from "./ini-form";

type Document=ReturnType<typeof parse>;
const counts={MeshCollider:"NumberOfMeshColliders",Collider:"NumberOfColliders"};
export type ColliderKind=keyof typeof counts;
export interface ColliderRow {name:string;line:number;definition?:number;embedded:boolean}
export interface ColliderList {kind:ColliderKind;countLine?:number;rows:ColliderRow[]}
export type ColliderAction=
  | {kind:"addCollider"|"defineCollider";list:ColliderKind;line:number;name:string;value:string}
  | {kind:"moveCollider"|"unlinkCollider";list:ColliderKind;line:number;index:number;direction?:number};

function inventory(section:IniSection,kind:ColliderKind) {
  const pattern=new RegExp("^"+kind+"(\\d+)$","i");
  const count=section.keys.filter(k=>k.name.toLowerCase()===counts[kind].toLowerCase());
  const entries=section.keys.filter(k=>pattern.test(k.name)).sort((a,b)=>
    Number(a.name.slice(kind.length))-Number(b.name.slice(kind.length)));
  if (count.length>1 || entries.some((k,i)=>k.name.slice(kind.length)!==String(i+1)) ||
      entries.length && !count.length || count.length && (!/^\d+$/.test(count[0].value) || Number(count[0].value)!==entries.length)) return;
  return {entries,count:count[0]};
}

function owner(doc:Document) {
  const groups=doc.sections.filter(s=>/^colliders$/i.test(s.name));
  if (groups.length!==1 || doc.modifiers.some(m=>["extend","copy","prepend","alias"].includes(m.name))) return;
  const section=groups[0],next=doc.sections.find(s=>s.line>section.line)?.line ?? Infinity;
  if (doc.modifiers.findLast(m=>m.line<section.line && /^(repeat|end)$/.test(m.name))?.name==="repeat") return;
  if (section.keys.some(k=>k.repeated) || doc.modifiers.some(m=>m.line>=section.line && m.line<next)) return;
  return section;
}

export function mergeFormColliders(doc:Document,sections:FormSection[]) {
  const section=owner(doc);
  if (!section) return;
  const group=sections.find(s=>s.line===section.line);
  const byName=new Map<string,FormSection[]>(),uses=new Map<string,number>();
  for (const s of sections) {
    const key=s.name.toLowerCase(),matches=byName.get(key) ?? [];
    matches.push(s);byName.set(key,matches);
  }
  for (const k of section.keys.filter(k=>/^(?:Mesh)?Collider\d+$/i.test(k.name))) {
    const key=k.value.toLowerCase();uses.set(key,(uses.get(key) ?? 0)+1);
  }
  group.colliderLists=[];
  for (const kind of Object.keys(counts) as ColliderKind[]) {
    const list=inventory(section,kind);
    if (!list) continue;
    const rows=list.entries.map(k=>{
      const key=k.value.toLowerCase(),matches=byName.get(key);
      const def=matches?.length===1 && matches[0].line>=0 && matches[0].line!==section.line ? matches[0] : undefined;
      const embedded=!!def && uses.get(key)===1;
      if (embedded) def.embeddedIn=section.line;
      return {name:k.value,line:k.line,definition:def?.line,embedded};
    });
    group.colliderLists.push({kind,countLine:list.count?.line,rows});
  }
}

// Move the existing registration, including its trailing comment. Only
// renumber keys after the removed slot, leaving all section bindings intact.
export function replacementRegistration(doc:Document,mesh:IniEntry,eol:string) {
  const definition=mesh.section;
  if (!definition || !/^collider$/i.test(mesh.name) || doc.modifiers.length) return;
  const name=definition.name;
  // The camera locates coll_ph by mesh name. Kinematic objects use a
  // different parent. Moving these to the primitive list changes behavior.
  if (/^coll_ph/i.test(name) || field(definition,"parent") ||
      !/^(false|0)$/i.test(field(definition,"kinematic")?.value ?? "false") ||
      definition.keys.some(k=>k.source || k.repeated) ||
      new Set(definition.keys.map(k=>k.name.toLowerCase())).size!==definition.keys.length ||
      doc.entries.some(k=>/^(resources|assetbundle)meshhullcollider$/i.test(k.name) &&
        [mesh.value,name].some(n=>n.toLowerCase()===k.value.toLowerCase()))) return;
  const section=owner(doc);
  if (!section) return;
  const meshes=inventory(section,"MeshCollider"),primitive=inventory(section,"Collider");
  if (!meshes || !primitive) return;
  const matches=(k:IniEntry)=>k.value.toLowerCase()===name.toLowerCase();
  const source=meshes.entries.filter(matches);
  if (source.length!==1 || primitive.entries.some(matches)) return;
  const entry=source[0],line=doc.lines[entry.line];
  const edits=colliderEdits(doc,{kind:"unlinkCollider",list:"MeshCollider",line:section.line,index:meshes.entries.indexOf(entry)},eol);
  const dest=primitive.entries.at(-1) ?? primitive.count ?? section;
  const raw=doc.lines[dest.line],indent=line.slice(0,entry.start);
  let text=primitive.count ? "" : eol+indent+"NumberOfColliders=1";
  if (primitive.count) {
    const k=primitive.count;
    edits.push({line:k.line,start:k.valueStart,endLine:k.line,end:k.valueStart+k.value.length,text:String(primitive.entries.length+1)});
  }
  text+=eol+indent+"Collider"+(primitive.entries.length+1)+line.slice(entry.start+entry.name.length);
  edits.push({line:dest.line,start:raw.length,endLine:dest.line,end:raw.length,text});
  return edits;
}

export function colliderEdits(doc:Document,action:ColliderAction,eol:string) {
  const section=owner(doc),kind=action.list;
  if (!Object.hasOwn(counts,kind) || !section || section.line!==action.line) throw Error("The collider list changed.");
  const list=inventory(section,kind);
  if (!list) throw Error("Resolve the collider count or numbering before editing this list.");
  const {count,entries}=list,{lines}=doc;
  const edit=(line:number,start:number,end:number,text:string,endLine=line)=>({line,start,endLine,end,text});
  const valueEdit=(k:IniEntry,v:string)=>edit(k.line,k.valueStart,k.valueStart+k.value.length,v);
  if (action.kind==="moveCollider" || action.kind==="unlinkCollider") {
    const i=action.index,k=entries[i];
    if (!Number.isInteger(i) || !k) throw Error("This collider entry has moved.");
    if (action.kind==="moveCollider") {
      const dir=action.direction,other=entries[i+dir];
      if (Math.abs(dir)!==1 || !other) throw Error("Cannot move past the end of the list.");
      // Move the value and its trailing comment together, retaining the key's formatting.
      return [[k,other],[other,k]].map(([to,from])=>edit(to.line,to.valueStart,lines[to.line].length,lines[from.line].slice(from.valueStart)));
    }
    const remove=k.line+1<lines.length ? edit(k.line,0,0,"",k.line+1) : edit(k.line,0,lines[k.line].length,"");
    return [valueEdit(count,String(entries.length-1)),remove,...entries.slice(i+1).map((key,j)=>
      edit(key.line,key.start+kind.length,key.start+key.name.length,String(i+j+1)))];
  }
  if (!("name" in action)) throw Error("Invalid collider edit.");
  const name=action.name.trim(),key=name.toLowerCase(),target=action.value.trim();
  if (!name || /[\r\n\[\]#;]/.test(name) || name.includes("//") || parse("["+name+"]").sections[0]?.name!==name || /^colliders$/i.test(name))
    throw Error("Enter a valid definition section name.");
  const matches=doc.sections.filter(s=>s.name.toLowerCase()===key);
  if (matches.length>1) throw Error("Multiple definition sections have that name.");
  if (action.kind==="defineCollider" && (matches.length || !entries.some(k=>k.value.toLowerCase()===key))) throw Error("The definition has changed.");
  if (action.kind==="addCollider" && entries.some(k=>k.value.toLowerCase()===key)) throw Error("This list already includes "+name+".");
  const edits:ReturnType<typeof edit>[]=[],insertions=new Map<number,string>();
  const append=(line:number,text:string)=>insertions.set(line,(insertions.get(line) ?? "")+eol+text);
  if (action.kind==="addCollider") {
    if (count) edits.push(valueEdit(count,String(entries.length+1)));
    else append(section.line,counts[kind]+"=1");
    append(entries.at(-1)?.line ?? count?.line ?? section.line,kind+(entries.length+1)+"="+name);
  }
  if (!matches.length) {
    if (!target || /[\r\n]/.test(target) || parse("Collider="+target).entries[0]?.value!==target ||
        kind==="Collider" && !/^(box|sphere)$/i.test(target)) throw Error(kind==="Collider" ? "Choose Box or Sphere." : "Enter a mesh name.");
    // Insert before the following section, outside repeat blocks. Other definitions may be shared.
    const last=section.keys.at(-1)?.line ?? section.line;
    append(last,eol+"["+name+"]"+eol+"Collider="+target);
  }
  for (const [line,text] of insertions) edits.push(edit(line,lines[line].length,lines[line].length,text));
  return edits;
}
