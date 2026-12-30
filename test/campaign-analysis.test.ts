import test from "node:test";
import assert from "node:assert/strict";
import {DiagnosticSeverity as Severity} from "vscode-languageserver/node";
import {TextDocument} from "vscode-languageserver-textdocument";
import {Catalog} from "../src/catalog";
import {executeCampaign} from "../src/campaign-execution";
import {graphData} from "../src/campaign-graph";
import {campaignProblems} from "../src/campaign-problems";
import {diagnosticFixes} from "../src/diagnostic-fixes";
import {completions,diagnostics,inspect} from "../src/features";
import {parse} from "../src/ini";
import {unitInfo} from "../src/scenario-index";

test("scenario completions, fixes and the unit picker agree on unit loadouts",()=>{
  const index=new Catalog();
  index.sourceRanks.set("Workspace",0);
  index.sourceRanks.set("Vanilla",1);
  const add=(rel:string,text:string,source="Workspace")=>
    index.add({rel,source,uri:"file:///"+source+"/"+rel},parse(text));
  add("aircraft/jet.ini","[General]\nUnitType=Aircraft\n[WeaponSystems]\nAvailableLoadouts=Strike","Vanilla");
  add("patch.ini","#!extend aircraft/jet.ini\n[WeaponSystems]\nAvailableLoadouts=CAP, Recon");
  add("aircraft/export.ini","#!copy jet.ini\n[General]\nUnitType=Aircraft");
  const uri="file:///mod/missions/sortie.ini";
  const text=`[Mission]
Taskforce1_NumberOfFormations=0
Taskforce1_Formation1=Taskforce1Aircraft1,Taskforce1Aircraft2
Taskforce2_NumberOfFormations=0
[Taskforce1Aircraft1]
Type=export
LoadoutVariant=Strike # leave comment
[Taskforce1Aircraft2]
Type=JET
LoadoutVariant=cap
[Taskforce2Aircraft1]
Type=unknown
LoadoutVariant=Strike`;
  const doc=parse(text),document=TextDocument.create(uri,"ini",1,text);
  const issues=diagnostics(doc,index,uri).filter(d=>["mission-loadout","count-too-small"].includes(String(d.code)));
  assert.deepEqual(issues.map(d=>d.range.start.line),[1,6]);
  const pos=issues[1].range.start;
  const result=completions(inspect(doc,uri,pos,index),pos);
  assert.ok(Array.isArray(result));
  const choices=result.map(c=>c.label);
  assert.deepEqual(choices,["Default","CAP","Recon"]);
  assert.deepEqual(unitInfo(index).find(u=>u.name==="export").loadouts,choices);
  const fixes=issues.map(issue=>diagnosticFixes(document,doc,index,issue,false));
  const updated=TextDocument.applyEdits(document,[...fixes[0][0].edit.changes[uri],...fixes[1][1].edit.changes[uri]]);
  assert.match(updated,/NumberOfFormations=1/);
  assert.match(updated,/LoadoutVariant=CAP # leave comment/);
  assert.ok(!diagnostics(parse(updated),index,uri).some(d=>issues.some(i=>i.code===d.code)));
  add("aircraft/jet.ini","[WeaponSystems]\nAvailableLoadouts=Escort","Workspace");
  assert.equal(index.loadouts.choices("jet").includes("Strike"),false);
  add("vessels/transport.ini","[General]\nUnitType=Vessel\n[Cargo]\nAvailableLoadouts=Containers,Munitions");
  add("vessels/escort.ini","[General]\nUnitType=Vessel\n[WeaponSystems]\nAvailableLoadouts=Default,Early,Late");
  const units=unitInfo(index);
  assert.deepEqual(units.find(u=>u.name==="transport").loadouts,["Default","Containers","Munitions"]);
  assert.deepEqual(units.find(u=>u.name==="escort").loadouts,["Default","Early","Late"]);
});

test("campaign review links the only defeat writer and reversed dates, and skips ambiguous paths",async()=>{
  const index=new Catalog(),uri="file:///mod/campaigns/test/campaign.ini";
  const campaign=`[Campaign]
Type=Linear
[Missions]
NumberOfMissions=3
[Mission1]
Type=Mission
MissionFile=missions/one.ini
IsUnlocked=True
RequiredResult=PyrrhicVictory
ExpiresAfterMissionComplete=2
[Mission2]
Type=Mission
MissionFile=missions/two.ini
[Mission3]
Type=FreeEvent
IsUnlocked=False
Parents=1
UnlockByVariableAND=ShipLost,IsTrue`;
  const first=`[Environment]
Date=1990,10,31
[Mission]
EnemyTaskforce=Taskforce2
[CampaignVariables]
ShipLost=False
[Trigger6]
Action_VariableSet=ShipLost,True
Action_EndMission=True
Action_Victory=Taskforce2`;
  const second=`[Environment]
Date=1990,10,30
[Mission]
Taskforce1_NumberOfFormations=0
Taskforce1_NumberOfFormations=2
[Trigger1]
Condition_Condition1_Variable=ShipLost`;
  const docs=new Map([["campaign.ini",campaign],["missions/one.ini",first],["missions/two.ini",second]]);
  for(const [name,text] of docs)index.add({uri:new URL(name,uri).href,rel:"campaigns/test/"+name,source:"Workspace"},parse(text));
  const check=(text=campaign,one=first,two=second)=>campaignProblems(parse(text),uri,index,
    async f=>f.uri.endsWith("one.ini")?parse(one):two?parse(two):undefined,(d,u)=>diagnostics(d,index,u));
  const found=await check();
  assert.deepEqual(found.map(p=>[p.id,p.issue.code]),[[2,"conflicting-duplicate-key"],[3,"campaign-outcome"],[2,"campaign-chronology"]]);
  assert.deepEqual(found[1].issue.relatedInformation.map(r=>[r.location.uri,r.location.range.start.line]),
    [[new URL("missions/one.ini",uri).href,7],[uri,8]]);
  assert.equal(found[2].issue.severity,Severity.Hint);
  assert.equal((await check(campaign,first,second+"\nAction_VariableSet=ShipLost,True")).length,1);
  assert.equal((await check(campaign.replace("PyrrhicVictory","Incomplete"),first.replace("10,31","10,29"))).length,1);
  assert.equal((await check(campaign,first,"")).length,0);
  const airbases="[TaskForceMode]\nEnabled=True\nAirbasesFile=airbases.ini\n"+campaign;
  const retry=(await check(airbases)).find(p=>p.id===3);
  const full=parse(airbases);
  const trace=executeCampaign(full,graphData(full),new Map([[1,parse(first)],[2,parse(second)]])).trace();
  assert.deepEqual(trace.paths[3],[{id:1,failed:true},{id:1,failed:false}]);
  assert.equal(retry.issue.code,"campaign-retry");
  assert.equal(retry.issue.severity,Severity.Error);
  assert.match(retry.issue.message,/PyrrhicVictory.*Trigger6.*ShipLost=True.*#1 \(failed\) → #1 \(completed\) → #3/);
  assert.deepEqual(retry.issue.relatedInformation.map(r=>r.location.range.start.line),[7,11,2]);
  const direct=await check(airbases.replace("Parents=1\n",""));
  assert.equal(direct.find(p=>p.issue.code==="campaign-retry").issue.severity,Severity.Hint);
  assert.ok(!(await check(airbases,first,second+"\nAction_VariableSet=ShipLost,True")).some(p=>p.issue.code==="campaign-retry"));
  const once=airbases.replace("RequiredResult","SingleAttempt=True\nRequiredResult");
  assert.equal((await check(once)).find(p=>p.id===3).issue.code,"campaign-outcome");
  const alternate=campaign.replace("AND=ShipLost,IsTrue","OR=ShipLost,IsTrue|ShipLost,IsFalse");
  assert.ok(!(await check(alternate)).some(p=>p.issue.code==="campaign-outcome"));
});

test("recoverable numbering errors preserve source diagnostics, graph links and reachability checks",async()=>{
  const index=new Catalog(),uri="file:///campaigns/test/campaign.ini";
  const event="[Mission1]\nType=FreeEvent\nIsUnlocked=True";
  const text=`[Campaign]
Type=Linear
[Missions]
NumberOfMissions=4
${event}
Name_en=Intro
${event}
Name_ja=Opening
[Mission2]
Type=FreeEvent
IsUnlocked=False
Parents=1
UnlockByVariableAND=Missing,IsTrue`;
  const doc=parse(text),graph=graphData(doc);
  assert.equal(graph.canAppend,false);
  assert.match(graph.notice,/Duplicate/);
  const read=async()=>undefined;
  const graphIssues=await campaignProblems(doc,uri,index,read,(d,u)=>diagnostics(d,index,u));
  graphIssues.sort((a,b)=>a.issue.range.start.line-b.issue.range.start.line);
  assert.deepEqual(graphIssues.map(p=>[p.id,p.issue.code,p.issue.range.start.line]),
    [[2,"count-too-large",3],[1,"campaign-duplicate",8],[2,"campaign-unreachable",16]]);
  assert.equal(graphIssues[0].issue.severity,Severity.Hint);
  assert.equal(graphIssues[0].issue.data.count,2);
  const batch=await campaignProblems(doc,uri,index,read);
  assert.deepEqual(batch.map(p=>p.issue.code),["campaign-unreachable"]);
  for(const invalid of [text.replace("Name_ja=Opening","Parents=2"),text.replace("Mission2","Mission3"),
    text.replace("NumberOfMissions=4","NumberOfMissions=1")]) {
    const ambiguous=parse(invalid);
    assert.equal(executeCampaign(ambiguous,graphData(ambiguous),new Map()).states,0);
  }
});

function explore(entries:string[],missions:string[],settings="") {
  const doc=parse("[Campaign]\nType=Linear\n"+settings+"\n[Missions]\nNumberOfMissions="+entries.length+
    entries.map((entry,i)=>"\n[Mission"+(i+1)+"]\nIsUnlocked="+(i?"False":"True")+"\n"+
      (missions[i]?"Type=Mission\nMissionFile="+i+".ini":"Type=FreeEvent")+"\n"+entry).join(""));
  return executeCampaign(doc,graphData(doc),new Map(missions.map((m,i)=>[i+1,parse(m)])));
}

test("two mutually exclusive endings cannot satisfy a join or the campaign victory rule",()=>{
  const mission=`[Mission]
[CampaignVariables]
East=False
West=False
[Trigger1]
Action_EndMission=True
Action_VariableSet=East,True
[Trigger2]
Action_EndMission=True
Action_VariableSet=West,True`;
  const both="East,IsTrue|West,IsTrue";
  const entries=["","Parents=1\nUnlockByVariableAND="+both,"Parents=1\nUnlockByVariableOR="+both];
  const settings="[TaskForceMode]\nEnabled=True\nVictoryByVariableAND="+both;
  const r=explore(entries,[mission],settings);
  assert.deepEqual([...r.reachable],[1,3]);
  assert.deepEqual(r.trace().paths,{1:[],3:[{id:1,failed:false}]});
  assert.deepEqual(r.findings.map(f=>f.code),["campaign-unreachable","campaign-victory"]);
  const fixed=explore(entries,[mission.replace("EndMission=True","EndMission=False")],settings);
  assert.equal(fixed.reachable.size,3);
  assert.ok(!fixed.findings.some(f=>f.code==="campaign-victory"));
});

test("snapshots preserve earlier scores, event writes unlock JSON gates and expiry can block a prerequisite",()=>{
  const missions=["[Mission]\n[CampaignVariables]\nScore=0\n[Trigger1]\nAction_VariableAdd=Score,2",
    "[Mission]\n[Trigger1]\nAction_VariableSet=Score,7","[Mission]"];
  const entries=["","Parents=1\nUnlockByVariableAND=Score,NumberGreaterThan,1",
    "Parents=2\nExpiresAfterMissionComplete=2",
    'Parents=2\nUnlockByVariableAND=Score,NumberEqual,7\nOnCompleteActionJSON={"setPersistentOnComplete":[{"key":"read","value":"Yes"}]}',
    'Parents=3\nUnlockConditionsJSON={"completedMissions":[4],"persistentEquals":[{"key":"read","value":"Yes"}]}\nUnlockVariablesMission=1\nUnlockByVariableAND=Score,NumberEqual,2'];
  const r=explore(entries,missions);
  assert.deepEqual([...r.reachable],[1,2,4,5]);
  assert.deepEqual(r.findings.filter(f=>f.severity!==Severity.Hint).map(f=>[f.id,f.code]),[[3,"campaign-expired"]]);
  entries[4]=entries[4].replace("UnlockVariablesMission=1","UnlockVariablesMission=2");
  assert.equal(explore(entries,missions).reachable.has(5),false);
});

test("a victory trigger cannot follow a terminal trigger and require opposing objective actions",()=>{
  const r=explore([""],[`[Mission]
PlayerTaskforce=Blue
[Trigger1]
Action_ObjectivesFailed=port
Action_EndMission=True
[Trigger2]
Condition_Previous_Type=TriggerCompleted
Condition_Previous_Triggers=Trigger1
ConditionsCompleted=<Previous>
Action_ObjectivesCompleted=port
Action_Victory=Blue`]);
  assert.deepEqual(r.findings.map(f=>f.code),["campaign-objectives","campaign-victory"]);
});

test("point out a route with no successor even when another outcome unlocks the next entry",()=>{
  const r=explore(["","Parents=1\nUnlockByVariableAND=Go,IsTrue"],[
    "[Mission]\n[CampaignVariables]\nGo=True\n[Trigger1]\nAction_VariableSet=Go,False"
  ]);
  assert.deepEqual([...r.reachable],[1,2]);
  assert.deepEqual(r.findings.map(f=>f.code),["campaign-dead-end"]);
});
