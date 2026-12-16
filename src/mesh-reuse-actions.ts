import {DiagnosticSeverity,Range,TextEdit,type CodeAction,type Diagnostic} from "vscode-languageserver/node";
import type {TextDocument} from "vscode-languageserver-textdocument";
import {field,type IniEntry,type parse} from "./ini";
import {ignoredRules,suppression} from "./ini-edits";
import {reuseCode,type meshReuse,type ReuseFinding} from "./mesh-reuse";

type Analysis=Awaited<ReturnType<typeof meshReuse>>;
type Doc=ReturnType<typeof parse>;
export const reuseKind="quickfix.seapower.meshReuse";
const range=(k:IniEntry)=>Range.create(k.line,k.valueStart,k.line,k.valueStart+k.value.length);

export function reuseDiagnostics(uri:string,doc:Doc,analysis:Analysis) {
  const issues:Diagnostic[]=analysis.findings.map(({entry,source,group})=>({
    code:reuseCode,source:"Sea Power INI",range:range(entry),
    severity:group.reusable ? DiagnosticSeverity.Information : DiagnosticSeverity.Hint,
    message:group.reusable ? group.reason+". Reuse "+source.value+" in ["+entry.section.name+"] to share one mesh reference." :
      group.reason+". Compare "+entry.value+" with "+source.value+" before reusing this mesh.",
    relatedInformation:[{location:{uri,range:range(source)},message:"Referenced by ["+source.section.name+"]"}]
  }));
  const unusedCode="unused-duplicate-mesh";
  for (const {entry,name} of analysis.unused) {
    if (!ignoredRules(doc.lines[entry.line]).includes(unusedCode))
      issues.push({code:unusedCode,source:"Sea Power INI",range:range(entry),severity:DiagnosticSeverity.Information,
        message:"OBJ object "+name+" duplicates "+entry.value+" and is unreferenced in this INI. The importer still builds it. Check other units before removing it from the source."});
  }
  return issues;
}

function editsFor({entry,source,pose}:ReuseFinding,doc:Doc,eol:string) {
  const edits=[TextEdit.replace(range(entry),source.value)];
  if (!pose) return edits;
  const missing:string[]=[];
  for (const name of ["Position","Rotation","Scale"]) {
    const key=name.toLowerCase(), k=field(entry.section,key);
    const value:number[]=pose[key];
    const old=k ? k.value.split(",").map(n=>Math.fround(Number(n))) : Array(3).fill(key==="scale" ? 1 : 0);
    if (value.every((n,i)=>n===old[i])) continue;
    // Shortest decimal that round-trips through the game's float parser.
    const text=value.map(n=>{
      for (let p=1;p<=9;p++) {
        const v=Number(n.toPrecision(p));
        if (Math.fround(v)===n) return String(v);
      }
      return String(n);
    }).join(",");
    if (k) edits.push(TextEdit.replace(range(k),text));
    else missing.push(doc.lines[entry.line].slice(0,entry.start)+name+"="+text);
  }
  if (missing.length) edits.push(TextEdit.insert({line:entry.line,character:0},missing.join(eol)+eol));
  return edits;
}

export function reuseActions(document:TextDocument,doc:Doc,analysis:Analysis,lines:Set<number>,versioned:boolean):CodeAction[] {
  const id={uri:document.uri,version:document.version};
  const eol=document.getText().includes("\r\n") ? "\r\n" : "\n";
  const actions:CodeAction[]=[];
  const add=(title:string,edits:TextEdit[])=>actions.push({title,kind:reuseKind,
    edit:versioned ? {documentChanges:[{textDocument:id,edits}]} : {changes:{[id.uri]:edits}}});
  const selected=analysis.findings.filter(f=>lines.has(f.entry.line));
  if (!selected.length) return [];
  const safe=analysis.findings.filter(f=>f.group.reusable);
  for (const f of selected.filter(f=>f.group.reusable)) {
    add("Reuse "+f.source.value+" in ["+f.entry.section.name+"]"+(f.pose ? " and compensate transform" : ""),editsFor(f,doc,eol));
  }
  if (safe.length>1) add("Normalize all verified mesh references in this unit ("+safe.length+")",safe.flatMap(f=>editsFor(f,doc,eol)));
  for (const f of selected) {
    const entries=analysis.findings.filter(other=>other.source===f.source).map(other=>other.entry);
    const title="Show duplicate references for "+f.source.value;
    if (actions.some(a=>a.title===title)) continue;
    const compare="Compare "+f.source.value+" and "+f.entry.value+" in the entity preview";
    actions.push({title:compare,kind:reuseKind,command:{title:compare,command:"seapower-ini.compareMeshes",
      arguments:[id,f.entry.section.name.toLowerCase()]}});
    actions.push({title,kind:reuseKind,command:{title,command:"seapower-ini.showMeshReferences",
      arguments:[id,[f.source,...entries].map(k=>range(k))]}});
    const ignore=entries.map(k=>suppression(doc.lines[k.line],k.line,reuseCode)).filter(Boolean);
    if (ignore.length) add("Ignore duplicate group for "+f.source.value,ignore.map(s=>TextEdit.insert({line:s.line,character:s.start},s.text)));
  }
  return actions;
}
