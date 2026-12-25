import test from "node:test";
import assert from "node:assert/strict";
import {TextDocument} from "vscode-languageserver-textdocument";
import {Catalog} from "../src/catalog";
import {executeCampaign} from "../src/campaign-execution";
import {graphData} from "../src/campaign-graph";
import {campaignProblems} from "../src/campaign-problems";
import {diagnosticFixes} from "../src/diagnostic-fixes";
import {completions,diagnostics,inspect} from "../src/features";
import {parse} from "../src/ini";
import {unitInfo} from "../src/scenario-index";

test("scenario completions, fixes and the unit picker agree on patched aircraft loadouts",()=>{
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
LoadoutVariant=Strike ; leave comment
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
  assert.match(updated,/LoadoutVariant=CAP ; leave comment/);
  assert.ok(!diagnostics(parse(updated),index,uri).some(d=>issues.some(i=>i.code===d.code)));
  add("aircraft/jet.ini","[WeaponSystems]\nAvailableLoadouts=Escort","Workspace");
  assert.equal(index.loadouts.choices("jet").includes("Strike"),false);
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
  assert.equal(found[2].issue.severity,4);
  assert.equal((await check(campaign,first,second+"\nAction_VariableSet=ShipLost,True")).length,1);
  assert.equal((await check(campaign.replace("PyrrhicVictory","Incomplete"),first.replace("10,31","10,29"))).length,1);
  assert.equal((await check(campaign,first,"")).length,0);
  const airbases="[TaskForceMode]\nEnabled=True\nAirbasesFile=airbases.ini\n"+campaign;
  const retry=(await check(airbases)).find(p=>p.id===3);
  assert.equal(retry.issue.code,"campaign-retry");
  assert.match(retry.issue.message,/#1 \(failed\) → #1 \(completed\) → #3/);
  const once=airbases.replace("RequiredResult","SingleAttempt=True\nRequiredResult");
  assert.equal((await check(once)).find(p=>p.id===3).issue.code,"campaign-outcome");
  const alternate=campaign.replace("AND=ShipLost,IsTrue","OR=ShipLost,IsTrue|ShipLost,IsFalse");
  assert.ok(!(await check(alternate)).some(p=>p.issue.code==="campaign-outcome"));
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
  assert.deepEqual(r.findings.filter(f=>!f.hint).map(f=>[f.id,f.code]),[[3,"campaign-expired"]]);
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
