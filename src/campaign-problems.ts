import {DiagnosticSeverity as Severity,Range,type Diagnostic,type DiagnosticRelatedInformation as Related} from "vscode-languageserver/node";
import {normalize,type Catalog,type CatalogFile} from "./catalog";
import {campaignFolder,campaignPath} from "./campaign";
import {campaignOptions} from "./campaign-fields";
import {graphData,type MissionNode} from "./campaign-graph";
import {variableUses,type VariableUse} from "./campaign-variables";
import {field,type parse,type IniSection,type IniEntry} from "./ini";
import {ignoredRules} from "./ini-edits";

type Doc=ReturnType<typeof parse>;
type Battle={node:MissionNode;section:IniSection;doc:Doc;uri:string;date?:string;uses:VariableUse[]};
export type CampaignProblem={id:number;uri:string;issue:Diagnostic};

const keyRange=(k:IniEntry)=>Range.create(k.line,k.valueStart,k.line,k.valueStart+k.value.length);
function related(uri:string,range:Range,message:string):Related {
  return {location:{uri,range},message};
}
function reference(b:Battle,use:VariableUse) {
  return related(b.uri,Range.create(use.line,use.start,use.line,use.start+use.width),
    "#"+b.node.id+" · "+use.section+" · "+use.reason);
}

function missionDate(doc:Doc) {
  const raw=field(doc.sections.find(s=>/^environment$/i.test(s.name)),"date")?.value;
  if(!raw||!/^\d{4},\s*\d\d?,\s*\d\d?$/.test(raw))return;
  const [year,month,day]=raw.split(",").map(Number);
  const iso=new Date(Date.UTC(year,month-1,day)).toISOString().slice(0,10);
  if(iso===raw.split(",").map(v=>v.trim().padStart(2,"0")).join("-"))return iso;
}

// Only infer a defeat when the same trigger ends the mission for the enemy.
// A separate defeat trigger or an objective score is not enough evidence.
function defeatOnly(b:Battle,use:VariableUse) {
  const result=campaignOptions.campaignResult;
  if(result.indexOf(b.node.result)<result.indexOf("PyrrhicVictory"))return false;
  const mission=b.doc.sections.find(s=>/^mission$/i.test(s.name));
  const enemy=field(mission,"enemytaskforce")?.value.toLowerCase();
  const trigger=b.doc.sections.find(s=>s.name===use.section&&s.keys.some(k=>k.line===use.line));
  return enemy&&/^trigger\d+$/i.test(use.section)&&field(trigger,"action_victory")?.value.toLowerCase()===enemy&&
    field(trigger,"action_endmission")?.value.toLowerCase()==="true";
}

// Keep style hints and generic schema suggestions in the source editor.
const graphRules=new Set(["mission-loadout","conflicting-duplicate-key","count-too-small","count-too-large"]);
function graphIssue(doc:Doc,issue:Diagnostic) {
  if(issue.code==="missing-reference")
    return /^\s*(?:squadron|variant)reference\s*=/i.test(doc.lines[issue.range.start.line]);
  return graphRules.has(String(issue.code));
}

// Cross-file checks are also used by batch analysis. Only the graph requests
// the individual mission diagnostics, once per file even for repeated entries.
export async function campaignProblems(doc:Doc,uri:string,index:Catalog,read:(file:CatalogFile)=>Promise<Doc|undefined>,
    inspect?:(doc:Doc,uri:string)=>Diagnostic[],cancelled=()=>false) {
  const problems:CampaignProblem[]=[],battles:Battle[]=[];
  const graph=graphData(doc),folder=campaignFolder(uri,index);
  const sections=new Map(doc.sections.map(s=>[s.line,s]));
  const loaded=new Map<string,{doc:Doc;issues:Diagnostic[];uses:ReturnType<typeof variableUses>}>();
  const local=variableUses(doc,true);
  let complete=!graph.notice&&!local.partial;
  for(const node of graph.entries) {
    if(cancelled())return [];
    if(node.type!=="Mission")continue;
    const file=index.preferred(index.paths.get(campaignPath(normalize(node.file),folder))??[])[0]?.file;
    if(!file){complete=false;continue;}
    let item=loaded.get(file.uri);
    if(!item) {
      const mission=await read(file).catch(()=>undefined);
      if(!mission){complete=false;continue;}
      item={doc:mission,issues:inspect?.(mission,file.uri).filter(issue=>graphIssue(mission,issue))??[],uses:variableUses(mission)};
      loaded.set(file.uri,item);
    }
    for(const issue of item.issues)problems.push({id:node.id,uri:file.uri,issue});
    if(item.uses.partial){complete=false;continue;}
    battles.push({doc:item.doc,uri:file.uri,node,section:sections.get(node.line),date:missionDate(item.doc),uses:item.uses.uses});
  }
  if(!complete||cancelled())return problems;
  const writes=new Map<string,{battle:Battle;use:VariableUse}[]>();
  for(const battle of battles)for(const use of battle.uses)if(use.role==="Write") {
    const key=use.name.toLowerCase();
    if(!writes.has(key))writes.set(key,[]);
    writes.get(key).push({battle,use});
  }
  function add(id:number,k:IniEntry,code:string,severity:Severity,message:string,...relatedInformation:Related[]) {
    if(!ignoredRules(doc.lines[k.line]).includes(code))
      problems.push({id,uri,issue:{source:"Sea Power INI",code,severity,message,range:keyRange(k),relatedInformation}});
  }
  const victory=doc.sections.some(s=>/^taskforcemode$/i.test(s.name)&&field(s,"victorybyvariableand")?.value);
  for(const node of graph.entries) {
    const section=sections.get(node.line);
    if(victory||node.unlocked||field(section,"unlockconditionsjson")||field(section,"unlockvariablesmission"))continue;
    if(field(section,"unlockbyvariableand")&&field(section,"unlockbyvariableor"))continue;
    for(const gate of section.keys.filter(k=>/^unlockbyvariable(and|or)$/i.test(k.name))) {
      if(/or$/i.test(gate.name)&&gate.value.includes("|"))continue;
      for(const term of gate.value.split("|")) {
        const test=/^([^,]+),\s*Is(True|False)\s*$/i.exec(term.trim());
        if(!test)continue;
        const key=test[1].trim().toLowerCase(),desired=test[2].toLowerCase();
        const candidates=writes.get(key)??[];
        if(candidates.length!==1)continue;
        const {battle:b,use}=candidates[0];
        if(!node.parents.includes(b.node.id)||use.value.toLowerCase()!==desired||!defeatOnly(b,use))continue;
        if(local.uses.some(u=>u.name.toLowerCase()===key&&u.role!=="Read")||
            battles.some(m=>m.uses.some(u=>u.role==="Default"&&u.name.toLowerCase()===key&&u.value.toLowerCase()===desired)))continue;
        add(node.id,gate,"campaign-outcome",Severity.Warning,
          "Entry #"+node.id+" requires "+use.name+"="+use.value+". Only "+use.section+" in #"+b.node.id+" sets this value. It ends the mission"+
          " in defeat, below the required "+b.node.result+". This branch may be unreachable.",
          reference(b,use),related(uri,keyRange(field(b.section,"requiredresult")),"Minimum result for #"+b.node.id));
      }
    }
  }
  // Don't order independent story branches by their entry numbers.
  const byId=new Map(graph.entries.map(n=>[n.id,n]));
  for(const reader of battles) {
    if(!reader.date)continue;
    const ancestors=new Set<number>(),pending=[...reader.node.required];
    while(pending.length) {
      const id=pending.pop();
      if(ancestors.has(id))continue;
      ancestors.add(id);pending.push(...byId.get(id)?.required??[]);
    }
    const seen=new Set<string>();
    for(const use of reader.uses) {
      const key=use.name.toLowerCase();
      if(use.role!=="Read"||seen.has(key))continue;
      const writers=writes.get(key);
      if(writers?.length!==1||local.uses.some(u=>u.role==="Write"&&u.name.toLowerCase()===key))continue;
      const {battle:writer,use:set}=writers[0];
      if(!writer.date||writer.date<=reader.date)continue;
      if(!ancestors.has(writer.node.id)&&Number(field(writer.section,"expiresaftermissioncomplete")?.value)!==reader.node.id)continue;
      seen.add(key);
      add(reader.node.id,field(reader.section,"missionfile"),"campaign-chronology",Severity.Hint,
        "#"+reader.node.id+" ("+reader.date+") reads "+use.name+" from #"+writer.node.id+" ("+writer.date+
        "), a later scenario date. Check the mission order.",reference(reader,use),reference(writer,set));
    }
  }
  return problems;
}
