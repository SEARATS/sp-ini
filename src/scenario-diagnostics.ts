import {DiagnosticSeverity,Range,TextEdit,type Diagnostic} from "vscode-languageserver/node";
import {field,type IniSection} from "./ini";
import {ignoredRules} from "./ini-edits";
import {contentProblem,usesContent} from "./scenario-content";
import {find,type Change,type Scenario} from "./scenario";
import {countFixes,faceCourse,missionIssues,type Repair} from "./scenario-operations";
import type {Wing} from "./scenario-placement";
import {scenarioBounds} from "./scenario-bounds";
import {suggestedArea,playable} from "./scenario-drawing";

export function scenarioChecks(doc:Scenario,wings?:Record<string,Wing[]>){
  const checks:{issue:Diagnostic;repair?:Repair}[]=[];
  if(doc.modifiers.length||!find(doc,"Mission"))return checks;
  function add(section:IniSection,name:string,message:string,code:string,hint=false,repair?:Repair){
    const entry=field(section,name.toLowerCase());
    const line=entry?.line??section.line,start=entry?.valueStart??section.start;
    if(ignoredRules(doc.lines[line]).includes(code))return;
    const range=Range.create(line,start,line,start+(entry?.value.length??section.name.length));
    const severity=hint?DiagnosticSeverity.Hint:DiagnosticSeverity.Warning;
    checks.push({issue:{range,message,code,severity,source:"Sea Power INI"},repair});
  }
  if(usesContent(doc)){
    const problem=contentProblem(doc),format=find(doc,"File"),map=find(doc,"MapContent");
    if(problem)add(map??format??find(doc,"MapSave"),map?"Data":"FormatVersion",problem,"scenario-map-content");
    for(const key of ["MapSymbols","Zones"]){
      const legacy=find(doc,key);
      if(legacy)add(legacy,"","The beta ignores ["+key+"] in this map format. Edit the active MapContent layer.","scenario-legacy-map");
    }
  }
  const env=find(doc,"Environment");
  // Tutorial video entries and generated campaign templates have no map.
  if(env&&!scenarioBounds(doc)){
    const area=suggestedArea(doc);
    add(env,"LambertExtent","Missing or incomplete scenario bounds. Set the play area in the scenario editor.",
      "scenario-bounds",false,area&&{title:"Use suggested play area ("+area.edge+" NM)",changes:playable(area.center,area.edge,0,1)});
  }
  const {fixes,warnings}=countFixes(doc);
  for(const {section,key,message} of warnings)add(section,key,message,"scenario-numbering");
  for(const change of fixes){
    const {key,value}=change,section=find(doc,change.section);
    const entry=field(section,key.toLowerCase());
    // Preserve the formation diagnostic IDs consumed by the campaign graph.
    let code="scenario-count";
    if(/_NumberOfFormations$/i.test(key))code=Number(entry?.value??0)<Number(value)?"count-too-small":"count-too-large";
    const actual=!entry?"missing":entry.value||"empty";
    add(section,key,key+" is "+actual+". Expected "+value+" based on the numbered entries.",code,false,
      {title:"Set "+key+" to "+value,changes:[change]});
  }
  for(const {key,message,hint,repair} of missionIssues(doc,wings))
    add(key.section,key.name,message,"scenario-operations",hint,repair);
  return checks;
}

// Recompute against the live document. Never apply an edit supplied by the client.
export function scenarioRepairs(doc:Scenario,issue:Diagnostic,eol:string,wings?:Record<string,Wing[]>){
  const checks=scenarioChecks(doc,wings);
  const current=checks.find(c=>c.issue.code===issue.code&&c.issue.range.start.line===issue.range.start.line&&c.issue.message===issue.message);
  if(!current?.repair)return [];
  const repairs=[current.repair];
  const key=current.repair.changes[0].key;
  if(key==="Heading"){
    const changes=faceCourse(doc).filter(c=>{
      const s=find(doc,c.section),entry=field(s,"heading");
      return !ignoredRules(doc.lines[entry?.line??s.line]).includes("scenario-operations");
    });
    if(changes.length>1)repairs.push({title:"Face all initial courses ("+changes.length+")",changes});
  }else if(issue.code!=="scenario-operations"&&issue.code!=="scenario-bounds"){
    const changes=checks.flatMap(c=>c.issue.code==="scenario-operations"||c.issue.code==="scenario-bounds"?[]:c.repair?.changes??[]);
    if(changes.length>1)repairs.push({title:"Set all scenario counts from sections ("+changes.length+")",changes});
  }
  return repairs.flatMap(({title,changes})=>{
    const edits=scenarioEdits(doc,changes,eol);
    return edits.length?[{title,edits}]:[];
  });
}

function scenarioEdits(doc:Scenario,changes:Change[],eol:string){
  const edits:TextEdit[]=[],insertions=new Map<IniSection,string[]>(),seen=new Set<string>();
  const sections=new Map<string,IniSection>();
  for(const s of doc.sections){
    const id=s.name.toLowerCase();
    sections.set(id,sections.has(id)?undefined:s);
  }
  for(const {section,key,value} of changes){
    const s=sections.get(section.toLowerCase()),name=key.toLowerCase();
    if(!s||value===null||seen.has(s.line+":"+name))return [];
    seen.add(s.line+":"+name);
    const matches=s.keys.filter(k=>k.name.toLowerCase()===name);
    if(matches.length>1||matches[0]?.repeated)return [];
    const entry=matches[0];
    if(entry){
      const {line,valueStart:start}=entry;
      edits.push(TextEdit.replace(Range.create(line,start,line,start+entry.value.length),value));
    }else{
      if(!insertions.has(s))insertions.set(s,[]);
      insertions.get(s).push(key+"="+value);
    }
  }
  for(const [s,lines] of insertions)
    edits.push(TextEdit.insert({line:s.line,character:doc.lines[s.line].length},eol+lines.join(eol)));
  return edits;
}
