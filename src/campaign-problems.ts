import {DiagnosticSeverity as Severity,Range,type Diagnostic,type DiagnosticRelatedInformation as Related} from "vscode-languageserver/node";
import {normalize,type Catalog,type CatalogFile} from "./catalog";
import {campaignFolder,campaignPath} from "./campaign";
import {executeCampaign,type CampaignTrace} from "./campaign-execution";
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

// Keep style hints and generic schema suggestions in the source editor.
const graphRules=new Set(["mission-loadout","trigger-affected-units","conflicting-duplicate-key","count-too-small","count-too-large"]);
function graphIssue(doc:Doc,issue:Diagnostic) {
  if(issue.code==="missing-reference")
    return /^\s*(?:squadron|variant)reference\s*=/i.test(doc.lines[issue.range.start.line]);
  return graphRules.has(String(issue.code));
}

// Cross-file checks are also used by batch analysis. Only the graph requests
// the individual mission diagnostics, once per file even for repeated entries.
export async function campaignProblems(doc:Doc,uri:string,index:Catalog,read:(file:CatalogFile)=>Promise<Doc|undefined>,
    inspect?:(doc:Doc,uri:string)=>Diagnostic[],cancelled=()=>false,onTrace?:(trace:CampaignTrace)=>void) {
  const problems:CampaignProblem[]=[],battles:Battle[]=[];
  const graph=graphData(doc),folder=campaignFolder(uri,index);
  const sections=new Map(doc.sections.map(s=>[s.line,s]));
  const loaded=new Map<string,{doc:Doc;issues:Diagnostic[];uses:ReturnType<typeof variableUses>}>();
  const local=variableUses(doc,true);
  let complete=(!graph.notice||graph.canAnalyze)&&!local.partial;
  // The INI already has these diagnostics. Also link them from the graph when
  // the analyzer is working around a numbering problem.
  if(inspect&&graph.canAnalyze&&!graph.canAppend)for(const issue of inspect(doc,uri)) {
    const line=issue.range.start.line;
    if(issue.code==="campaign-duplicate") {
      const id=Number(sections.get(line).name.slice("Mission".length));
      problems.push({id,uri,issue});
    } else if(issue.code==="count-too-large"&&/^\s*NumberOfMissions\s*=/i.test(doc.lines[line])) {
      problems.push({id:graph.entries.at(-1).id,uri,issue});
    }
  }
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
  const byMission=new Map(battles.map(b=>[b.node.id,b]));
  const run=executeCampaign(doc,graph,new Map(battles.map(b=>[b.node.id,b.doc])),cancelled);
  if(cancelled())return [];
  onTrace?.(run.trace());
  if(run.limited&&graph.entries.length) {
    const count=field(doc.sections.find(s=>/^missions$/i.test(s.name)),"numberofmissions");
    if(count)add(graph.entries[0].id,count,"campaign-analysis-limit",Severity.Information,
      "Campaign path analysis reached its limit. Reachability diagnostics are unavailable for this campaign.");
  }
  for(const result of run.findings) {
    const links=(result.links??[]).filter(link=>link.key).map(link=>
      related(byMission.get(link.mission)?.uri??uri,keyRange(link.key),link.label));
    add(result.id,result.key,result.code,result.severity??Severity.Warning,result.message,...links);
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
