import test from "node:test";
import assert from "node:assert/strict";
import {TextDocument} from "vscode-languageserver-textdocument";
import {Catalog} from "../src/catalog";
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
  const alternate=campaign.replace("AND=ShipLost,IsTrue","OR=ShipLost,IsTrue|Alternate,IsTrue");
  assert.ok(!(await check(alternate)).some(p=>p.issue.code==="campaign-outcome"));
});
