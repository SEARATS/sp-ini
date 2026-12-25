import test from "node:test";
import assert from "node:assert/strict";
import {TextDocument} from "vscode-languageserver-textdocument";
import {Catalog,family} from "../src/catalog";
import {campaignStarter} from "../src/campaign";
import {diagnosticFixes} from "../src/diagnostic-fixes";
import {completions,diagnostics,documentLinks,exact,inspect,location,symbols} from "../src/features";
import {parse} from "../src/ini";
import {sectionDetails} from "../src/ini-hover";
import {SymbolNavigation} from "../src/symbol-navigation";

const uri="file:///mod/campaigns/Sea%20Test/campaign.ini";
const prefix="[Campaign]\nType=Linear\n[Missions]\nNumberOfMissions=3\n";
const sequence=prefix+`[Mission1]
Type=Mission
Name_en=Outbound
MissionFile=campaigns/Sea Test/missions/First sortie.ini
IsUnlocked=True
[Mission2]
Type=FreeEvent
FilePath_fr=campaigns/Sea Test/art/brief.xaml
Parents=1
[Mission3]
Type=NewspaperEvent
Parents=1, 2
UnlockVariablesMission=1`;
function indexed(root="campaigns/Sea Test/") {
  const index=new Catalog();
  for (const part of ["campaign.ini","missions/First sortie.ini","units.ini","art/brief.xaml"]) {
    const rel=root+part,file={rel,source:"Workspace",uri:new URL(part,uri).href};
    if (part.endsWith(".ini")) index.add(file,parse(part==="campaign.ini" ? sequence : ""));
    else index.assets.set(rel.toLowerCase(),[{file,name:rel,line:0,start:0}]);
  }
  return index;
}
function suggest(text:string,index=new Catalog()) {
  const doc=parse(text),pos={line:doc.lines.length-1,character:doc.lines.at(-1).length};
  const result=completions(inspect(doc,uri,pos,index),pos);
  return Array.isArray(result) ? result : result.items;
}
const labels=(text:string,index?:Catalog)=>suggest(text,index).map(item=>item.label);
const issues=(text:string)=>diagnostics(parse(text),indexed(),uri);
const codes=(text:string)=>issues(text).map(d=>d.code);

test("blank campaign snippet derives its path and leaves existing documents alone",()=>{
  const template=campaignStarter(uri,parse(""))!;
  assert.match(template.insertText,/Base=campaigns\/Sea Test\/campaign.ini/);
  assert.match(template.insertText,/Parents=1/);
  assert.equal(campaignStarter(uri,parse("; notes")),undefined);
  assert.equal(campaignStarter("file:///mod/other.ini",parse("")),undefined);
  assert.notEqual(family(uri,parse("[Campaign]\nDifficulty=1\n[Missions]\nNumberOfMissionFiles=3")),"linear campaign");
  assert.notEqual(family(uri,parse("[General]\nOther=True")),"linear campaign");
  assert.notEqual(family(uri,parse("[Campaign]\nType=Dynamic")),"linear campaign");
  assert.equal(family(uri.replace("campaign.ini","missions/one.ini"),parse("[Mission]")),"mission");
});

test("campaign authoring works without stock content and suggests the next gap",()=>{
  assert.deepEqual(labels("[Campaign]\nType=L"),["Linear"]);
  assert.deepEqual(labels(prefix+"[Mission1]\nType="),["Mission","FreeEvent","NewspaperEvent"]);
  assert.deepEqual(labels(prefix+"[Mission1]\nRequiredResult=Cos"),["CostlyVictory"]);
  assert.deepEqual(labels(prefix+"[Mission1]\nTaskForceModeMissionGenerationType="),["Authored","Generated","Replaced"]);
  assert.deepEqual(labels(prefix+"[Mission1]\nIsUnlocked="),["True","False"]);
  assert.ok(labels(prefix+"[TaskForceMode]\nRos").includes("RosterFile"));
  assert.ok(labels(prefix+"[Mission1]\n[Mission3]\n[Mission").includes("Mission2"));
  assert.deepEqual(labels(prefix+"[CampaignSetting_Op]\nType="),["Choice","Toggle","Number"]);
});

test("file links and completions use the mod, campaigns directory or campaign as workspace",()=>{
  for (const root of ["campaigns/Sea Test/","Sea Test/",""]) {
    const index=indexed(root);
    assert.deepEqual(diagnostics(parse(sequence),index,uri),[]);
    const links=documentLinks(parse(sequence),uri,index);
    assert.equal(links.find(l=>l.range.start.line===7).target,new URL("missions/First sortie.ini",uri).href);
    assert.equal(links.find(l=>l.range.start.line===11).target,new URL("art/brief.xaml",uri).href);
    assert.deepEqual(labels(prefix+"[Mission1]\nMissionFile=",index),["campaigns/Sea Test/missions/First sortie.ini"]);
    assert.deepEqual(labels(prefix+"[Mission1]\nFilePath_fr=",index),["campaigns/Sea Test/art/brief.xaml"]);
    assert.deepEqual(labels(prefix+"[TaskForceMode]\nRosterFile=",index),["units.ini"]);
  }
  assert.ok(codes(sequence.replace("First sortie.ini","missing.ini")).includes("missing-reference"));
});

test("numeric branch links use the chosen token, with reverse references and a named outline",async()=>{
  const index=indexed(),doc=parse(sequence);
  const item=suggest(sequence.split(" 2\nUnlock")[0]+" ",index);
  assert.deepEqual(item.map(i=>i.label),["2"]);
  assert.equal(item[0].textEdit.range.start.character,11);
  const target=location(exact(inspect(doc,uri,{line:15,character:11},index))[0]);
  assert.deepEqual(target.range,{start:{line:9,character:1},end:{line:9,character:9}});
  const nav=new SymbolNavigation(index,new Map([[uri,doc]]));
  const hits=await nav.references(uri,{line:4,character:3},false,()=>false);
  assert.deepEqual(hits.map(r=>r.range.start.line),[12,15,16]);
  assert.equal(symbols(doc).find(s=>s.name==="Mission1").detail,"Outbound");
  assert.match(sectionDetails(doc,doc.sections[2]),/Prerequisite for .*Mission2.*Mission3/);
});

test("campaign checks distinguish events, bad paths, count fixes and broken branches",()=>{
  const small=sequence.replace("Missions=3","Missions=2");
  const count=issues(small).find(i=>i.code==="count-too-small");
  assert.equal(count.severity,2);
  assert.equal(count.data.count,3);
  const document=TextDocument.create(uri,"seapower-ini",1,small);
  assert.equal(diagnosticFixes(document,parse(small),indexed(),count,false)[0].title,"Set NumberOfMissions to 3");
  const gap=issues(sequence.replace("Mission2","Mission4")).find(i=>i.code==="count-too-large");
  assert.equal(gap.severity,2);
  assert.ok(codes(sequence+"\n[Mission1]").includes("campaign-duplicate"));
  assert.ok(codes(sequence.replace("Parents=1, 2","Parents=1, 9")).includes("missing-reference"));
  assert.ok(codes(sequence.replace("Parents=1, 2","Parents=1|2")).includes("campaign-parents"));
  for(const [id,issue] of [["3","campaign-cycle"],["99","campaign-unlock"],['"2"',"campaign-unlock"]])
    assert.ok(codes(sequence.replace("Parents=1",'UnlockConditionsJSON={"completedMissions":['+id+']}')).includes(issue));
  assert.ok(codes(sequence.replace("Parents=1","Parents=3")).includes("campaign-cycle"));
  assert.ok(codes(sequence.replace("Parents=1","Parents=2")).includes("campaign-cycle"));
  assert.ok(!codes(sequence.replace("UnlockVariablesMission=1","UnlockVariablesMission=3")).includes("campaign-cycle"));
  assert.ok(codes(sequence.replace("FilePath_fr","BadKey")).includes("campaign-file"));
  assert.ok(codes(sequence.replace("MissionFile","BadKey")).includes("campaign-file"));
  assert.ok(codes(sequence.replace("campaigns/Sea Test/missions/","")).includes("campaign-path"));
  assert.ok(codes(sequence.replace("Type=Linear","Type=Linera")).includes("invalid-value"));
  assert.ok(codes(sequence+"\nRequiredResult=Won").includes("invalid-value"));
  assert.ok(codes(sequence+"\nTaskForceModeMissionGenerationType=generated").includes("invalid-value"));
  assert.deepEqual(codes(sequence+"\nTaskForceModeMissionGenerationType="),[]);
  assert.deepEqual(codes("#!extend campaigns/Sea Test/campaign.ini\n[Mission7]\nParents=6"),[]);
});