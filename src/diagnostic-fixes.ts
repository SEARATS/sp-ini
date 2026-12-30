import {moveMainMesh,rootScaleCode} from "./main-mesh";
import { CodeActionKind, Range, TextEdit, type CodeAction, type Diagnostic } from "vscode-languageserver/node";
import type { TextDocument } from "vscode-languageserver-textdocument";
import { family, type Catalog } from "./catalog";
import {affectedUnitIssues} from "./trigger-units";
import { countDiagnostics } from "./count-diagnostics";
import { field, type IniEntry, type parse } from "./ini";
import { ignoredRules } from "./ini-edits";
import { rankedValueFixes, validValue, valueRule } from "./values";
import { moveMisplacedKey, placementCode } from "./section-placement";
import {looseObjCode,modelResources} from "./model-resources";
import {modelResourcePath} from "./model-resource-path";
import {posix as path} from "node:path";
import {submodelOrder} from "./submodel-order";
import {deckPointFixes} from "./deck-point-fixes";
import {scenarioRepairs} from "./scenario-diagnostics";
import type {Wing} from "./scenario-placement";

// Recompute from the open document. Client diagnostics can predate a paste or
// a change to the section containing the count.
function countRepairs(doc:ReturnType<typeof parse>,group:string,eol:string) {
  const repairs:{issue:Diagnostic;title:string;edit:TextEdit}[]=[];
  for(const issue of countDiagnostics(doc,group)){
    const {count,insert,owner}=issue.data??{};
    const line=issue.range.start.line;
    if(count===undefined || ignoredRules(doc.lines[line]).includes(String(issue.code)))continue;
    if(insert){
      const sections=doc.sections.filter(s=>s.name.toLowerCase()===owner?.toLowerCase());
      if(sections.length!==1 || doc.modifiers.length)continue;
      const at=sections[0].line;
      const edit=TextEdit.insert({line:at,character:doc.lines[at].length},eol+insert+"="+count);
      repairs.push({issue,title:"Add "+insert+"="+count,edit});
    }else{
      const key=doc.entries.find(k=>k.line===line);
      if(!key || key.repeated)continue;
      repairs.push({issue,title:"Set "+key.name+" to "+count,edit:TextEdit.replace(issue.range,String(count))});
    }
  }
  return repairs;
}

export function diagnosticFixes(document:TextDocument,doc:ReturnType<typeof parse>,catalog:Catalog,issue:Diagnostic,versioned:boolean,wings?:Record<string,Wing[]>):CodeAction[] {
  if (issue.source!=="Sea Power INI") return [];
  if (issue.code===placementCode) {
    const move=moveMisplacedKey(document,doc,issue,versioned);
    return move ? [move] : [];
  }
  const line=issue.range.start.line,key=doc.entries.find(e=>e.line===line);
  if (ignoredRules(doc.lines[line]).includes(String(issue.code))) return [];
  if (issue.code===rootScaleCode) {
    const action=moveMainMesh(document,doc,line,versioned,issue);
    return action ? [action] : [];
  }
  const actions:CodeAction[]=[];
  function offer(title:string,edit:TextEdit|TextEdit[],preferred=false) {
    const id={uri:document.uri,version:document.version}, edits=Array.isArray(edit) ? edit : [edit];
    actions.push({title,kind:CodeActionKind.QuickFix,diagnostics:[issue],isPreferred:preferred,
      edit:versioned ? {documentChanges:[{textDocument:id,edits}]} : {changes:{[id.uri]:edits}}});
  }
  const group=family(document.uri,doc);
  if(group==="mission"&&["scenario-count","scenario-operations","scenario-bounds","count-too-small","count-too-large"].includes(String(issue.code))){
    const eol=document.getText().match(/\r\n|\r|\n/)?.[0]??"\n";
    for(const {title,edits} of scenarioRepairs(doc,issue,eol,wings))offer(title,edits,issue.code!=="scenario-operations"&&actions.length===0);
    if(actions.length||!key)return actions;
  }
  if(issue.code==="count-too-large" || issue.code==="count-too-small"){
    const repairs=countRepairs(doc,group,document.getText().match(/\r\n|\r|\n/)?.[0]??"\n");
    const current=repairs.find(r=>r.issue.code===issue.code && r.issue.range.start.line===line);
    if(!current)return [];
    offer(current.title,current.edit,true);
    if(repairs.length>1 && !doc.modifiers.length){
      // Several missing declarations can belong under the same header.
      const edits=new Map<number,TextEdit>();
      for(const {edit} of repairs){
        const previous=edits.get(edit.range.start.line);
        if(previous)previous.newText+=edit.newText;
        else edits.set(edit.range.start.line,{...edit});
      }
      offer("Update "+repairs.length+" list counts in this file",[...edits.values()]);
    }
    return actions;
  }
  if(!key?.section||key.repeated)return [];
  const replaceValue=(value:string,preferred=false)=>offer("Set "+key.name+" to "+value,
    TextEdit.replace(Range.create(line,key.valueStart,line,key.valueStart+key.value.length),value),preferred);
  switch(issue.code) {
    case "missing-prefab-mesh": {
      const data=issue.data, section=key.section, models=doc.sections.find(s=>/^models$/i.test(s.name));
      if (!models || data?.name!==key.value || data.section!==section.name ||
          JSON.stringify(data.scopes)!==JSON.stringify(modelResources(section,models).map(r=>r.key))) break;
      const root=section===models, eol=document.getText().includes("\r\n") ? "\r\n" : "\n";
      for (const owner of data.owners ?? []) {
        const dir=path.dirname(owner), edits:TextEdit[]=[], insert:string[]=[];
        for (const [name,value] of [[root ? "ResourcesFolder" : "ResourcesMeshFolder",root && dir==="." ? "" : dir+"/"],
          [root ? "ResourcesRoot" : "RootMesh",path.basename(owner)]]) {
          const current=field(section,name.toLowerCase());
          if (!current) insert.push(name+"="+value);
          else {
            const old=name==="ResourcesRoot" || name==="RootMesh" ? modelResourcePath(current.value).file : current.value;
            if (old!==value) edits.push(TextEdit.replace(Range.create(current.line,current.valueStart,current.line,current.valueStart+old.length),value));
          }
        }
        if (insert.length) edits.push(TextEdit.insert({line:key.line,character:0},insert.join(eol)+eol));
        if (edits.length) offer("Use mesh from "+owner,edits,data.owners.length===1);
      }
      break;
    }
    case "submodel-parent-order": {
      const {registered,late,list}=submodelOrder(doc), child=key.section.name.toLowerCase();
      if (late.get(child)!==key || [...registered.values()].some(e=>e.repeated)) break;
      const before=registered.get(child), sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
      const move:IniEntry[]=[], visited=new Set([child]);
      let parent=key.value.toLowerCase();
      const order=[...registered.values()], pivot=order.indexOf(before);
      while (registered.has(parent) && order.indexOf(registered.get(parent))>=pivot && !visited.has(parent)) {
        visited.add(parent);
        move.unshift(registered.get(parent));
        parent=field(sections.get(parent),"parent")?.value.toLowerCase();
      }
      if (!move.length || visited.has(parent)) break;
      if (list) {
        const eol=document.getText().includes("\r\n") ? "\r\n" : "\n";
        const edits=move.map(e=>TextEdit.del(Range.create(e.line,0,e.line+1,0)));
        edits.push(TextEdit.insert({line:before.line,character:0},move.map(e=>doc.lines[e.line]+eol).join("")));
        offer("Move "+key.value+" before "+key.section.name+" in [Submodels]",edits,true);
      } else {
        // Numeric keys determine the order in legacy [Models] lists. Keep each registration's value and comment together.
        const slots=order.slice(pivot), sorted=[...move,...slots.filter(e=>!move.includes(e))];
        const edits=sorted.flatMap((entry,i)=>entry===slots[i] ? [] : [TextEdit.replace(
          Range.create(entry.line,entry.start,entry.line,entry.start+entry.name.length),slots[i].name)]);
        offer("Load "+key.value+" before "+key.section.name+" in [Models]",edits,true);
      }
      break;
    }
    case looseObjCode: {
      if (!/^(rootmesh|resourcesroot)$/i.test(key.name)) break;
      const models=doc.sections.find(s=>/^models$/i.test(s.name));
      const target=modelResources(key.section,models).at(-1),file=modelResourcePath(key.value).file;
      if (target && !target.ext && catalog.assets.has(target.key+".obj") && issue.range.end.character===key.valueStart+file.length)
        offer("Set "+key.name+" to "+file+".obj",TextEdit.insert({line,character:key.valueStart+file.length},".obj"),true);
      break;
    }
    case "mission-loadout": {
      if(group==="mission"&&/^loadoutvariant$/i.test(key.name)) {
        const invalid=catalog.loadouts.invalid(key.section,key.value);
        for(const name of invalid?.names??[])replaceValue(name);
      }
      break;
    }
    case "missing-reference":
      for (const fix of deckPointFixes(document,doc,catalog,key,issue)) offer(fix.title,fix.edits);
      break;
    case "unused-affected-units":
      if(group==="mission"&&affectedUnitIssues(doc).some(i=>i.key===key&&i.hint))
        offer("Comment out unused affected units",TextEdit.insert({line,character:key.start},"; "));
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
      if (rule && !validValue(rule.type,key.value))
        for (const {label,preferred} of rankedValueFixes(rule.type,key.value)) replaceValue(label,preferred);
      break;
    }
  }
  return actions;
}
