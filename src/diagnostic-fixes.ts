import { CodeActionKind, Range, TextEdit, type CodeAction, type Diagnostic } from "vscode-languageserver/node";
import type { TextDocument } from "vscode-languageserver-textdocument";
import { family, type Catalog } from "./catalog";
import { countDiagnostics } from "./count-diagnostics";
import type { parse } from "./ini";
import { ignoredRules } from "./ini-edits";
import { choices, validValue, valueRule } from "./values";
import { moveMisplacedKey, placementCode } from "./section-placement";
import {looseObjCode,modelResources} from "./model-resources";
import {modelResourcePath} from "./model-resource-path";
import {deckPointFixes} from "./deck-point-fixes";

export function diagnosticFixes(document:TextDocument,doc:ReturnType<typeof parse>,catalog:Catalog,issue:Diagnostic,versioned:boolean):CodeAction[] {
  if (issue.source!=="Sea Power INI") return [];
  if (issue.code===placementCode) {
    const move=moveMisplacedKey(document,doc,issue,versioned);
    return move ? [move] : [];
  }
  const line=issue.range.start.line,key=doc.entries.find(e=>e.line===line);
  if (!key?.section || key.repeated || ignoredRules(doc.lines[line]).includes(String(issue.code))) return [];
  const actions:CodeAction[]=[];
  function offer(title:string,edit:TextEdit|TextEdit[],preferred=false) {
    const id={uri:document.uri,version:document.version}, edits=Array.isArray(edit) ? edit : [edit];
    actions.push({title,kind:CodeActionKind.QuickFix,diagnostics:[issue],isPreferred:preferred,
      edit:versioned ? {documentChanges:[{textDocument:id,edits}]} : {changes:{[id.uri]:edits}}});
  }
  const group=family(document.uri,doc);
  const replaceValue=(value:string,preferred=false)=>offer("Set "+key.name+" to "+value,
    TextEdit.replace(Range.create(line,key.valueStart,line,key.valueStart+key.value.length),value),preferred);
  switch(issue.code) {
    case looseObjCode: {
      if (!/^(rootmesh|resourcesroot)$/i.test(key.name)) break;
      const models=doc.sections.find(s=>/^models$/i.test(s.name));
      const target=modelResources(key.section,models).at(-1),file=modelResourcePath(key.value).file;
      if (target && !target.ext && catalog.assets.has(target.key+".obj") && issue.range.end.character===key.valueStart+file.length)
        offer("Set "+key.name+" to "+file+".obj",TextEdit.insert({line,character:key.valueStart+file.length},".obj"),true);
      break;
    }
    case "missing-reference":
      for (const fix of deckPointFixes(document,doc,catalog,key,issue)) offer(fix.title,fix.edits);
      break;
    case "duplicate-key":
    case "conflicting-duplicate-key": {
      const earlier=key.section.keys.filter(e=>e.line<line && e.name.toLowerCase()===key.name.toLowerCase());
      if (earlier.length && !earlier.some(e=>e.repeated)) {
        offer("Comment out this assignment to "+key.name,TextEdit.insert({line,character:key.start},"; "),issue.code==="duplicate-key");
        if (earlier.length===1 && earlier[0].value!==key.value) offer("Comment out the earlier assignment on line "+(earlier[0].line+1),
          TextEdit.insert({line:earlier[0].line,character:earlier[0].start},"; "));
      }
      break;
    }
    case "invalid-value": {
      const rule=valueRule(group,key.section.name,key.name,catalog,key.section);
      if (rule && !validValue(rule.type,key.value)) choices(rule.type).forEach(value=>replaceValue(value));
      break;
    }
    case "count-too-large":
    case "count-too-small": {
      const current=countDiagnostics(doc,group).find(d=>d.code===issue.code && d.range.start.line===line);
      if (current?.data?.count!==undefined) replaceValue(String(current.data.count),true);
      break;
    }
  }
  return actions;
}
