import {CodeActionKind, Range, TextEdit, type CodeAction, type Diagnostic} from "vscode-languageserver/node";
import type {TextDocument} from "vscode-languageserver-textdocument";
import {family} from "./catalog";
import {field, type IniEntry, type parse} from "./ini";
import {submodelOrder} from "./submodel-order";

export const rootScaleCode = "ignored-main-mesh-scale";

export function moveMainMesh(document:TextDocument, doc:ReturnType<typeof parse>, line:number,
  versioned:boolean, issue?:Diagnostic):CodeAction | undefined {
  const models=doc.sections.find(s=>/^models$/i.test(s.name));
  if (!models || (line!==models.line && !models.keys.some(k=>k.line===line))) return;
  if (issue && !models.keys.some(k=>k.line===line && /^scale$/i.test(k.name))) return;
  if (["ammunition","biologic"].includes(family(document.uri,doc))) return;
  const mesh=field(models,"resourcesmesh"), root=field(models,"resourcesroot");
  if (!mesh?.value || !root?.value || /^(dummy|false)$/i.test(mesh.value)) return;
  const {list,registered}=submodelOrder(doc);
  // Inherited and generated registrations cannot safely be rewritten from this document alone.
  if (doc.modifiers.some(m=>/^(extend|prepend|copy|alias)$/i.test(m.name)) ||
      doc.sections.filter(s=>/^models$/i.test(s.name)).length!==1 ||
      doc.sections.filter(s=>/^submodels$/i.test(s.name)).length>1 ||
      list?.keys.some(k=>k.repeated) || models.keys.some(k=>k.repeated || /[{}]/.test(k.value))) return;
  const keys=models.keys.map(k=>k.name.toLowerCase());
  if (new Set(keys).size!==keys.length) return;
  const used=new Set([...doc.sections.map(s=>s.name.toLowerCase()),...registered.keys()]);
  let name=mesh.value;
  if (!/^[a-z_][a-z0-9_.-]*$/i.test(name) || used.has(name.toLowerCase()) || /^(rootobject|visibleparent)$/i.test(name)) {
    name="MainMesh";
    for (let i=2;used.has(name.toLowerCase());i++) name="MainMesh"+i;
  }
  const lines=new Map<number,string>(), eol=document.getText().includes("\r\n") ? "\r\n" : "\n";
  const replace=(k:IniEntry,value:string)=> {
    const raw=doc.lines[k.line];
    lines.set(k.line,raw.slice(0,k.valueStart)+value+raw.slice(k.valueStart+k.value.length));
  };
  const block=["["+name+"]","Mesh="+mesh.value];
  replace(mesh,"Dummy");
  for (const k of models.keys) {
    if (/^resourcesmaterialfolder$/i.test(k.name)) block.push(doc.lines[k.line]);
    if (/^(resourcesmaterial|scale)$/i.test(k.name)) {
      block.push(doc.lines[k.line].replace(/^(\s*)ResourcesMaterial/i,"$1Material"));
      lines.set(k.line,undefined);
    }
  }
  for (const k of doc.entries) {
    if (!/^parent$/i.test(k.name) || k.value.toLowerCase()!==mesh.value.toLowerCase() ||
        registered.has(k.value.toLowerCase()) || !registered.has(k.section?.name.toLowerCase())) continue;
    if (k.repeated) return;
    replace(k,name);
  }
  if (list) {
    let key="MainMesh";
    for (let n=2;field(list,key.toLowerCase());n++) key="MainMesh"+n;
    lines.set(list.line,doc.lines[list.line]+eol+key+"="+name);
  } else {
    const count=field(models,"numberofsubmodels");
    const indexed=models.keys.filter(k=>/^submodel\d+$/i.test(k.name));
    if (count || indexed.length) {
      if (!count || Number(count.value)!==indexed.length || indexed.some((_,i)=>!field(models,"submodel"+(i+1)))) return;
      replace(count,String(indexed.length+1));
      for (const k of indexed) lines.set(k.line,doc.lines[k.line].replace(/^(\s*SubModel)(\d+)/i,(_,prefix,n)=>prefix+(Number(n)+1)));
      lines.set(models.line,doc.lines[models.line]+eol+"SubModel1="+name);
    } else block.unshift("[Submodels]","MainMesh="+name,"");
  }
  const last=models.keys.at(-1).line;
  const tail=lines.has(last) ? lines.get(last) : doc.lines[last];
  lines.set(last,(tail ? tail+eol : "")+eol+block.join(eol));
  const edits:TextEdit[]=[];
  for (const [i,text] of lines) {
    if (text===doc.lines[i]) continue;
    if (text===undefined) edits.push(TextEdit.del(Range.create(i,0,i+1,0)));
    else edits.push(TextEdit.replace(Range.create(i,0,i,doc.lines[i].length),text));
  }
  const id={uri:document.uri,version:document.version};
  return {title:"Move main mesh into a submodel",kind:issue ? CodeActionKind.QuickFix : CodeActionKind.RefactorRewrite,
    ...(issue ? {diagnostics:[issue],isPreferred:true} : {}),
    edit:versioned ? {documentChanges:[{textDocument:id,edits}]} : {changes:{[id.uri]:edits}}};
}
