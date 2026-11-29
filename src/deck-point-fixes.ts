import {Range,TextEdit,type Diagnostic} from "vscode-languageserver/node";
import type {TextDocument} from "vscode-languageserver-textdocument";
import type {Catalog} from "./catalog";
import {tokens,type IniEntry,type parse} from "./ini";
import {reference,referenceContext} from "./references";

const deckSections={launchpoint:"LaunchPoint",recoverypoint:"RecoveryPoint",elevator:"Elevator"};
export function deckPointFixes(document:TextDocument,doc:ReturnType<typeof parse>,catalog:Catalog,key:IniEntry,issue:Diagnostic) {
  const fixes:{title:string;edits:TextEdit[]}[]=[];
  const items=tokens(key.value,key.valueStart),line=key.line;
  const i=items.findIndex(t=>t.start===issue.range.start.character && t.end===issue.range.end.character);
  if (i<0 || issue.range.end.line!==line) return fixes;
  const token=items[i], ctx=referenceContext(doc,document.uri,catalog);
  const ref=reference(key,token.name,ctx);
  if (!ref.deckPoint || !ref.missing || ref.refs.length) return fixes;
  const prefix:string=deckSections[ref.deckPoint];
  const start=items.length===1 ? key.valueStart : i===items.length-1 ? items[i-1].end : token.start;
  const end=items.length===1 ? key.valueStart+key.value.length : items[i+1]?.start ?? token.end;
  fixes.push({title:"Remove "+token.name+" from "+key.name,edits:[TextEdit.del(Range.create(line,start,line,end))]});
  let index=Number(token.name);
  if (!Number.isSafeInteger(index) || index<1 || index>2147483647 || doc.issues.some(d=>d.message==="Missing #!end.")) return fixes;
  if (/^associatedlaunchpoints$/i.test(key.name) && ctx.launches) {
    // This field indexes the list of loaded launch points. Appending can only satisfy its next ordinal.
    if (index!==ctx.launches.length+1) return fixes;
    index=(ctx.launches.at(-1) ?? 0)+1;
  }
  const name=prefix+index, countName="NumberOf"+prefix+"s";
  const decks=doc.sections.filter(s=>/^flightdeck$/i.test(s.name));
  if (decks.length>1) return fixes;
  const deck=decks[0],counts=deck?.keys.filter(k=>k.name.toLowerCase()===countName.toLowerCase()) ?? [];
  if (counts.length>1 || counts.some(c=>c.repeated || !/^\d+$/.test(c.value))) return fixes;
  const count=counts[0], edits:TextEdit[]=[];
  const eol=document.getText().includes("\r\n") ? "\r\n" : "\n";
  const last=doc.lines.length-1, eof={line:last,character:doc.lines[last].length};
  let append="";
  if (!deck) append="[FlightDeck]"+eol+countName+"="+index+eol+eol;
  else if (!count) {
    const setting=countName+"="+index;
    if (deck.line===last) append=setting+eol+eol;
    else edits.push(TextEdit.insert({line:deck.line+1,character:0},setting+eol));
  } else if (Number(count.value)<index) {
    edits.push(TextEdit.replace(Range.create(count.line,count.valueStart,count.line,count.valueStart+count.value.length),String(index)));
  }
  const exists=ctx.locals.has(name.toLowerCase());
  if (!exists) append+="["+name+"]"+eol;
  if (append) edits.push(TextEdit.insert(eof,(eof.character ? eol+eol : eol)+append));
  if (edits.length) fixes.unshift({title:(exists ? "Enable [" : "Create [")+name+"]",edits});
  return fixes;
}
