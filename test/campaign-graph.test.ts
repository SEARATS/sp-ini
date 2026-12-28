import test from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {commanderGroups,editCommander} from "../src/campaign-commander";
import {listKind,listCatalog,allowedKey,rewardKey} from "../src/campaign-lists";
import {configGroupsFor,groupSource,groupChanges,flightParts} from "../src/campaign-config";
import {newOob,editOob,linkOob,oobFiles,oobChoices,orderOfBattle} from "../src/campaign-oob";
import {createItem,editScenario,find,get,starter} from "../src/scenario";
import {graphData,graphEdit,entryDraft,type GraphAction,type NewEntry} from "../src/campaign-graph";
import {layout,cardWidth,cardHeight} from "../src/campaign-layout";

const campaign=`[Campaign]
Type=Linear
[Language_en]
Name=Breakout
[Missions]
NumberOfMissions=4 # include both events
[Mission1]
Type=Mission
MissionFile=campaigns/trial/missions/First.ini
Name_en=Landing
IsUnlocked=True
[Mission2]
Type=FreeEvent
Name_en=News
FilePath_de=campaigns/trial/news.xml
Parents=1   # preserve
UnlockByVariableAND=Port,IsTrue
[Mission3]
Type=NewspaperEvent
Parents=1
[Mission4]
Type=Mission
MissionFile=campaigns/trial/missions/Last.ini
Parents=2, 3
UnlockVariablesMission=1`;

function apply(text:string,action:GraphAction) {
  const doc=parse(text),eol=text.includes("\r\n") ? "\r\n" : "\n";
  for (const p of graphEdit(doc,action,eol,"campaigns/trial").reverse()) {
    const row=doc.lines[p.line].slice(0,p.start)+p.text+doc.lines[p.endLine].slice(p.end);
    doc.lines.splice(p.line,p.endLine-p.line+1,row);
  }
  return doc.lines.join(eol);
}
test("localized mission and event edits never write the displayed fallback into another language",()=>{
  const source=campaign.replace("Name_en=Landing","Name_en=Landing\nMissionIntro_en=Day one\\nBriefing\nName_de=Landung\nMissionIntro_de=Tag eins")
    .replace("FilePath_de=","FilePath_en=campaigns/trial/english.xml\nFilePath_de=");
  const [mission,page]=graphData(parse(source),true,"de").entries;
  assert.equal(mission.name,"Landung");
  assert.equal(mission.intro,"Tag eins");
  assert.equal(page.file,"campaigns/trial/news.xml");
  const fr=graphData(parse(source),true,"fr").entries[0];
  assert.equal(fr.intro,"Day one\\nBriefing");
  assert.equal(fr.local.intro,"");
  const action={kind:"update",language:"fr",id:1,changes:{intro:"Jour un\\nOrdres"}} as const;
  const raw=entryDraft(fr.source,action,[fr]);
  const next=apply(source,{...action,changes:{},source:raw});
  assert.equal(next.replace("MissionIntro_fr=Jour un\\nOrdres\n",""),source);
  const edited=apply(next,{kind:"update",language:"de",id:1,changes:{intro:"Neuer Text"}});
  assert.equal(edited,next.replace("Tag eins","Neuer Text"));
});

test("tasking flights keep compact and extended rows, separate unit restrictions and sparse slot numbers",()=>{
  for(const raw of ["CAP|Carrier CAP|Fighter|2|AirToAir","Recon|Patrol|1|Recon,Default","Flight|Name||1|Default|extension"]) {
    const {fields,encode}=flightParts(raw);
    assert.equal(encode(),raw);
    fields[3]="4";
    assert.equal(encode(),raw.replace(/\|[12]\|/,"|4|"));
  }
  const flight="TaskForceModeAirTaskingFlight",helo="TaskForceModeHelicopterTaskingFlight";
  const change=(values:Record<string,string>)=>({kind:"update" as const,id:1,changes:{},settings:values});
  const source=apply(campaign,change({[flight+2]:"CAP|Patrol|Fighter|2|AirToAir",[flight+"2_AllowedUnitTypes"]:"type_a,type_b",[helo+32]:"ASW|Search|1|ASW"}));
  const edited=apply(source,change({[flight+2]:"",[flight+"2_AllowedUnitTypes"]:""}));
  assert.ok(!edited.includes(flight)&&edited.includes(helo+"32=ASW|Search|1|ASW"));
  assert.throws(()=>apply(campaign,change({[flight+33]:"CAP|Patrol|1|Default"})));
  assert.throws(()=>apply(campaign,change({[flight+1]:"CAP|Patrol|0|Default"})));
});

test("campaign entry text shares form validation and retains translations, notes and empty roster rules",()=>{
  const text=campaign.replace("Name_en=Landing","Name_en=Landing\nName_de=Landung  # keep\nCustom=1").replaceAll("\n","\r\n");
  const {entries}=graphData(parse(text),true);
  const source=entryDraft(entries[0].source,{kind:"update",id:1,changes:{name:"Beach",note:"Test"},
    settings:{[allowedKey]:"",TaskForceModeRearmByVariableOR:"Ready,IsTrue"}},entries);
  const update=(source:string)=>apply(text,{kind:"update",id:1,source,changes:{}});
  const next=update(source.replace("Custom=1","Custom=2"));
  assert.ok(next.includes("# @note Test\r\n"));
  assert.ok(next.includes("Name_en=Beach\r\nName_de=Landung  # keep\r\nCustom=2"));
  assert.ok(next.includes(allowedKey+"=\r\n"));
  assert.ok(next.endsWith(text.slice(text.indexOf("[Mission2]"))));
  for(const invalid of ["[Mission2]","Parents=4","MaxVessels=-1","Name_en=Duplicate","#!extend another.ini"])
    assert.throws(()=>update(source+"\n"+invalid));
  const cleared=entryDraft(source,{kind:"update",id:1,changes:{},settings:{[allowedKey]:null}},entries);
  assert.ok(!update(cleared).includes(allowedKey));
});

test("group text edits only the settings being shown, including commander colors",()=>{
  const group={section:"Ribbon_Test",title:"Test",keys:["StripeColors","Name_en"],values:{StripeColors:"#123456|#abcdef",Name_en:"Old"}};
  const text=groupSource(group,{Name_en:"New"});
  assert.deepEqual(groupChanges(group,text),{Name_en:"New"});
  assert.deepEqual(groupChanges(group,text.replace("Name_en=New","")),{Name_en:""});
  assert.throws(()=>groupChanges(group,text+"\nOther=True"));
  assert.throws(()=>groupChanges(group,text+"\nName_en=Duplicate"));
});

test("campaign switches and mission overrides round-trip without touching events or other rules",()=>{
  const key="TaskForceModeEnableTaskForceBuilder";
  const text=campaign.replace("[Mission1]","[Mission1]\n# @note Landing day\n"+key+"=True  # builder")
    .replace("[Mission2]","[Mission2]\n"+key+"=True").replaceAll("\n","\r\n");
  const data=(t:string)=>graphData(parse(t));
  assert.equal(data(text).settings.switches.Enabled,false);
  const on=apply(text,{kind:"setting",key:"Enabled",value:"True"});
  assert.equal(data(on).settings.switches.Enabled,true);
  const off=apply(on,{kind:"setting",key,mission:"all",value:"False"});
  assert.deepEqual(data(off).entries.map(n=>n.force?.[key]),[false,undefined,undefined,false]);
  assert.equal(off,on.replace("True  # builder","False  # builder").replace("[Mission4]","[Mission4]\r\n"+key+"=False"));
  const one=apply(off,{kind:"setting",key,mission:1,value:"True"});
  const disabled=apply(one,{kind:"setting",key:"Enabled",value:"False"});
  assert.deepEqual(data(disabled).entries.map(n=>n.force?.[key]),[true,undefined,undefined,false]);
  assert.equal(apply(disabled,{kind:"setting",key:"Enabled",value:"True"}),one);
  assert.throws(()=>apply(on,{kind:"setting",key,mission:2,value:"False"}),/mission/);
  assert.throws(()=>apply(on.replace("# builder","\r\n"+key+"=False"),{kind:"setting",key,mission:"all",value:"True"}),/duplicate/);
  assert.throws(()=>apply(on,{kind:"setting",key:"Enabled",value:"False\nbad=True"}),/On or Off/);
  const include="TaskForceModeIncludesTaskForce";
  const repeated=on.replace("[Mission4]","[Mission4]\r\n"+include+"=True\r\n"+include+"=True  # repeated");
  const noFleet=apply(repeated,{kind:"setting",key:include,mission:"all",value:"False"});
  assert.equal(noFleet.match(/TaskForceModeIncludesTaskForce=False/g)?.length,3);
  assert.match(noFleet,/# @note Landing day\r\nTaskForceModeIncludesTaskForce=False/);
  assert.match(noFleet,/TaskForceModeIncludesTaskForce=False  # repeated/);
  const waves=apply(on.replace("[TaskForceMode]","[TaskForceMode]\r\nUnitAcquisitionRules=waves|points"),
    {kind:"setting",key:"DefaultUnitAcquisitionRule",value:"waves"});
  assert.equal(data(waves).settings.rule,"waves");
  assert.throws(()=>apply(on,{kind:"setting",key:"DefaultUnitAcquisitionRule",value:"waves"}),/starting rule/);
});

test("mission generation accounts for deployment zones and campaign options preserve unrelated rules",()=>{
  const start=campaign.replace("[Mission2]","TaskForceModeDeploymentOptions=True # override\nTaskForceModeDeploymentZone1_SpawnAnchor=Taskforce1Vessel1\n[Mission2]");
  const key="TaskForceModeMissionGenerationType";
  const updated=apply(start,{kind:"setting",key,mission:1,value:"Replaced"});
  assert.match(updated,/DeploymentOptions=False # override\nTaskForceModeDeploymentZone1_SpawnAnchor=Taskforce1Vessel1/);
  assert.equal(graphData(parse(updated)).entries[0].force.generation,"Replaced");
  const all=apply(updated,{kind:"setting",key,mission:"all",value:"Generated"});
  assert.equal(all.match(/MissionGenerationType=Generated/g)?.length,2);
  const values={NewTaskForceNameFormat:"Group {0}",MinTaskForces:"2",MaxTaskForces:"4",MaxUnitYear:"1982",
    TaskForceDifficultyPresets:"Easy|Hard",DefaultTaskForceDifficultyPreset:"Hard"};
  const action={kind:"configure" as const,section:"TaskForceMode",values};
  const result=apply(all,action);
  const preset=apply(result,{kind:"configure",section:"TaskForceModeDifficulty_Hard",values:{StartingPoints:"200"}});
  assert.match(preset,/NewTaskForceNameFormat=Group \{0\}/);
  assert.match(preset,/\[TaskForceModeDifficulty_Hard\]\nStartingPoints=200/);
  assert.throws(()=>apply(result,{...action,values:{MinTaskForces:"5"}}),/exceeds/);
  assert.throws(()=>apply(result,{...action,values:{MaxUnitYear:"soon"}}),/whole number/);
  assert.throws(()=>apply(result,{...action,section:"Mission2",values:{TaskForceModeRepair:"True"}}),/group/);
});

test("graph and mission settings share deployment, inclusion and threat options without changing events",()=>{
  const source=campaign.replace("[Mission2]","TaskForceModeIncludesTaskForce=True\nTaskForceModeIncludesTaskForce=True # same\nTaskForceModeDeploymentOptions=True\n[Mission2]");
  const options={TaskForceModeDefaultDisposition:"Formation",TaskForceModeIncludesTaskForce:"False",
    TaskForceModeThreatProfileShip:"True,4",TaskForceModeThreatProfileAir:"True,?",TaskForceModeThreatProfileLand:"False",
    TaskForceModeThreatProfileSub:"True,3",TaskForceModeIncludesAirwing:"True",TaskForceModeIncludesSubmarine:"False",
    TaskForceModeRequireEntireTaskForce:"True",TaskForceModeMissionGenerationType:"Replaced"};
  const action={kind:"configure" as const,section:"Mission1",values:options};
  const text=apply(source,action),doc=parse(text);
  assert.equal(text.match(/TaskForceModeIncludesTaskForce=False/g)?.length,2);
  assert.ok(text.includes("False # same"));
  assert.equal(text.slice(text.indexOf("[Mission2]")),campaign.slice(campaign.indexOf("[Mission2]")));
  assert.equal(graphData(doc).entries[0].force.zones,false);
  const group=configGroupsFor(doc).find(g=>g.section==="Mission1");
  assert.deepEqual(group.values,{...options,TaskForceModeDeploymentOptions:"False"});
  assert.throws(()=>apply(source,{...action,values:{TaskForceModeThreatProfileShip:"True,6"}}),/level/);
  assert.throws(()=>apply(source.replace("True # same","False # same"),action),/Ambiguous/);
});

test("one entry edit applies metadata and settings together, including for new missions",()=>{
  const source=campaign.replace("IsUnlocked=True","IsUnlocked=True\nTaskForceModeDefaultDisposition=Dispersed # keep").replaceAll("\n","\r\n");
  const settings={TaskForceModeDefaultDisposition:"Formation",TaskForceModeThreatProfileAir:"True,3"};
  const update={kind:"update" as const,id:1,changes:{name:"Arrival",note:"Check timing",result:"Victory"},settings};
  assert.equal(graphEdit(parse(source),update,"\r\n").length,1);
  const text=apply(source,update);
  assert.match(text,/\[Mission1\]\r\n# @note Check timing\r\nRequiredResult=Victory/);
  assert.match(text,/Name_en=Arrival\r\nIsUnlocked=True\r\nTaskForceModeDefaultDisposition=Formation # keep\r\nTaskForceModeThreatProfileAir=True,3/);
  const append={kind:"append" as const,type:"Mission" as const,name:"Departure",file:"campaigns/trial/exit.ini",parents:[1],unlocked:false,settings};
  const next=graphData(parse(apply(text,append))).entries.at(-1);
  assert.equal(next.name,"Departure");
  assert.equal(next.force.disposition,"Formation");
  assert.equal(next.force.threats,"Air 3");
  assert.throws(()=>apply(source,{...update,settings:{MinVessels:"5",MaxVessels:"2"}}),/exceeds/);
  assert.throws(()=>apply(source,{...update,id:2,changes:{name:"Story"}}),/group/);
});

test("campaign variable checks switch rearm modes without changing prep limits or unlocks",()=>{
  const source=campaign.replace("IsUnlocked=True","IsUnlocked=True\nTaskForceModeRearmByVariableAND=Lost,IsFalse\nTaskForceModeShipPrepInProgressAircraft=0");
  const checks="Ready,IsTrue|Stores,NumberGreaterThan,2";
  const settings={TaskForceModeRearmByVariableAND:"",TaskForceModeRearmByVariableOR:checks};
  const saved=apply(source,{kind:"update",id:1,changes:{unlockAny:"Port,IsTrue"},settings});
  const doc=parse(saved),group=configGroupsFor(doc).find(g=>g.section==="Mission1");
  assert.equal(group.values.TaskForceModeRearmByVariableAND,undefined);
  assert.equal(group.values.TaskForceModeRearmByVariableOR,checks);
  assert.equal(group.values.TaskForceModeShipPrepInProgressAircraft,"0");
  const story=apply(saved,{kind:"update",id:2,changes:{unlockAny:checks}});
  const [mission,event]=graphData(parse(story)).entries;
  assert.equal(mission.unlockAny,"Port,IsTrue");
  assert.equal(event.unlockAll,"Port,IsTrue");
  assert.equal(event.unlockAny,checks);
  assert.throws(()=>apply(saved,{kind:"update",id:1,changes:{},settings:{TaskForceModeShipPrepInProgressAircraft:checks}}),/whole number/);
});

test("unlock checks use the selected mission and leave JSON overrides intact",()=>{
  const text=apply(campaign,{kind:"update",id:2,changes:{unlockSource:"1",unlockAny:"Score,NumberGreaterThan,3"}});
  const story=graphData(parse(text)).entries[1];
  assert.equal(story.unlockSource,"1");
  assert.deepEqual(story.conditions,["Port = True","Score > 3","Variables from #1"]);
  assert.throws(()=>apply(text,{kind:"update",id:2,changes:{unlockSource:"2"}}),/different mission/);
  assert.equal(graphData(parse(apply(text,{kind:"update",id:2,changes:{unlockSource:""}}))).entries[1].unlockSource,undefined);
  const json=text.replace("Name_en=News",'Name_en=News\nUnlockConditionsJSON={"variablesMission":4,"variablesAND":"Fuel,IsFalse"}');
  assert.deepEqual(graphData(parse(json)).entries[1].conditions,["Fuel = False","Score > 3","Variables from #4"]);
  assert.throws(()=>apply(json,{kind:"update",id:2,changes:{unlockSource:"1"}}),/UnlockConditionsJSON/);
});

test("list choices combine player roster references with authored and indexed names, retaining empty restrictions",()=>{
  const roster=parse("[AllowedAircraft]\nusn_p-3c=Squadron14,Squadron31\n[AllowedVessels]\nusn_ddg_kidd=Variant3,Variant4");
  const text=campaign.replace("[Mission2]",allowedKey+"=usn_ddg_kidd,Variant3,Variant4|mod_vessel\n"+rewardKey+"=usn_p-3c,Squadron14,2|mod_air,Squadron7,5\n[Mission2]");
  const groups=configGroupsFor(parse(text));
  const choices=listCatalog(groups,[{name:"USN_DDG_KIDD",title:"Kidd class",kinds:["vessel"],variants:{variant3:"Scott DDG-995"}}],
    orderOfBattle(roster).rows.flatMap(oobChoices));
  assert.equal(choices.byId.get("usn_ddg_kidd").source,"Player roster");
  const refs=choices.byId.get("usn_ddg_kidd").references;
  assert.equal(refs.get("variant3").label,"Scott DDG-995");
  assert.equal(refs.get("variant4").label,"Variant 4");
  assert.equal(choices.byId.get("mod_air").air,true);
  assert.deepEqual([...choices.byId.get("usn_p-3c").references.keys()],["squadron14","squadron31"]);
  assert.equal(listKind("Custom","first,a|second,b"),"pipe");
  assert.equal(listKind("Custom","first,second"),"comma");
  assert.equal(listKind("Description_en","Blue, green"),undefined);
  const change={kind:"update" as const,id:1,changes:{},settings:{[allowedKey]:""}};
  const none=apply(text,change);
  assert.match(none,/TaskForceModeAllowedRosterUnits=\n/);
  const all=apply(none,{...change,settings:{[allowedKey]:null}});
  assert.equal(all,none.replace(allowedKey+"=\n",""));
});

test("commander defaults and ribbon colors preserve comments and unrelated sections",()=>{
  const text=["[CommanderSettings]","CommanderNations=US|UK","CommanderDefaultNation=US", "CommanderStartingRankLevel=5",
    "[OfficerRanks]","UK=Commander,CDR,OF-4,5,cdr.png","[Ribbon_trial]","StripeColors=#041E42|#FFFFFF # note","Name_en=Trial",""].join("\r\n");
  const groups=commanderGroups(parse(text));
  assert.ok(groups[0].keys.includes("CommanderNamePoolUK"));
  assert.equal(groups.at(-1).values.StripeColors,"#041E42|#FFFFFF");
  const action={kind:"configure" as const,section:"CommanderSettings",values:{CommanderDefaultNation:"UK",CommanderStartingRankLevel:"6"}};
  const updated=editCommander(text,action);
  assert.equal(updated,text.replace("Nation=US","Nation=UK").replace("Level=5","Level=6"));
  assert.equal(editCommander(updated,{...action,section:"Ribbon_trial",values:{StripeColors:"#123ABC|#FFFFFF"}}),updated.replace("#041E42","#123ABC"));
  assert.throws(()=>editCommander(text,{...action,values:{CommanderDefaultNation:"Japan"}}),/nation/);
});

test("a roster carries variants, squadron counts and OPFOR metadata into scenario placement",()=>{
  const taskForce=newOob("","","\n","taskForce");
  assert.match(taskForce,/\[AllowedVessels\]/);
  assert.doesNotMatch(taskForce,/Side2|Persistent/);
  const enemy=newOob("","USSR","\n","enemy");
  assert.match(enemy,/\[SurfaceReusable_USSR\]/);
  assert.doesNotMatch(enemy,/AllowedVessels/);
  const ship={section:"AllowedVessels",unit:"escort",value:"Variant2,Variant3",add:true};
  const text=editOob(newOob("UK","Argentina","\r\n"),ship);
  const opfor=editOob(text,{...ship,section:"SurfacePersistent_Argentina",value:"Variant4|weapon|Hide"});
  const complete=editOob(opfor,{section:"AircraftReusable_Argentina",unit:"fighter",value:"Squadron2,4|Squadron3,6",add:true});
  const choices=orderOfBattle(parse(complete)).rows.flatMap(oobChoices);
  assert.deepEqual(choices.map(c=>[c.reference,c.count]),[["Variant2",undefined],["Variant3",undefined],
    ["Variant4",undefined],["Squadron2",4],["Squadron3",6]]);
  for(const c of [choices[1],choices[4]]) {
    const {changes,section}=createItem(parse(starter),c.kind,"Taskforce1",c.unit,{lat:1,lon:2},[],c.reference);
    const placed=find(parse(editScenario(starter,changes)),section);
    assert.equal(get(placed,c.kind==="Aircraft"?"SquadronReference":"VariantReference"),c.reference);
  }
  assert.throws(()=>editOob(complete,ship),/already listed/);
  assert.throws(()=>editOob(complete,{...ship,section:"SurfaceReusable_Argentina",value:"Variant4"}),/already assigned/);
  const linked=linkOob(parse(campaign),"custom.ini","both","\n");
  assert.deepEqual(oobFiles(parse(linked)),{player:"custom.ini",opfor:"custom.ini"});
});

test("campaign layout shows forks, joins, events and conditions without turning snapshots into prerequisites",()=>{
  const {entries,title}=graphData(parse(campaign));
  assert.equal(title,"Breakout");
  assert.equal(entries[1].file,"campaigns/trial/news.xml");
  assert.deepEqual(entries[1].conditions,["Port = True"]);
  assert.deepEqual(entries[3].required,[2,3]);
  const {positions,edges}=layout(entries);
  assert.equal(edges.length,4);
  assert.equal(positions.get(2).y,positions.get(3).y);
  assert.ok(positions.get(3).x-positions.get(2).x>cardWidth);
  for (const {from,to} of edges) assert.ok(positions.get(from).y+cardHeight<positions.get(to).y);
});

test("JSON conditions stay distinct and take part in cycle detection",()=>{
  const future=campaign.replace("Parents=2, 3",'UnlockConditionsJSON={"completedMissions":[5]}');
  assert.throws(()=>apply(future,nextEntry),/cycle/);
  const text=campaign.replace("Parents=2, 3",'Parents=3\nUnlockConditionsJSON={"completedMissions":[2,3],"persistentEquals":[{"key":"Flag","value":"True"}]}');
  const {entries}=graphData(parse(text));
  assert.deepEqual(entries[3].required,[3,2]);
  assert.ok(entries[3].conditions.includes("Flag = True"));
  assert.deepEqual(layout(entries).edges.filter(e=>e.conditional).map(e=>[e.from,e.to]),[[2,4]]);
  assert.throws(()=>apply(text,{kind:"connect",id:2,parent:4}),/cycle/);
  assert.throws(()=>apply(text,{kind:"disconnect",id:4,parent:2}),/not found/);
});

test("connecting and disconnecting edit only the Parents field and preserve inline comments and CRLF",()=>{
  const source=campaign.replaceAll("\n","\r\n");
  const next=apply(source,{kind:"connect",id:2,parent:3});
  assert.equal(next,source.replace("Parents=1   #","Parents=1,3   #"));
  assert.equal(apply(next,{kind:"disconnect",id:2,parent:3}),source);
  const free=apply(source,{kind:"disconnect",id:2,parent:1});
  assert.equal(free,source.replace("Parents=1   #","   #"));
  const reconnect=apply(free,{kind:"connect",id:2,parent:1});
  assert.deepEqual(graphData(parse(reconnect)).entries[1].parents,[1]);
  assert.throws(()=>apply(source,{kind:"connect",id:1,parent:4}),/cycle/);
  assert.throws(()=>apply(source,{kind:"connect",id:1,parent:1}),/cycle/);
  assert.throws(()=>apply(source,{kind:"connect",id:2,parent:1}),/already linked/);
  assert.throws(()=>apply(source,{kind:"connect",id:2,parent:9}),/not found/);
});

test("result and unlocked controls validate the new value and preserve other fields",()=>{
  const text=apply(campaign,{kind:"IsUnlocked",id:1,value:"False"});
  assert.equal(text,campaign.replace("IsUnlocked=True","IsUnlocked=False"));
  assert.match(apply(text,{kind:"RequiredResult",id:4,value:"Victory"}),/RequiredResult=Victory$/);
  assert.throws(()=>apply(text,{kind:"RequiredResult",id:4,value:"Win\nBad=True"}),/Invalid/);
});
const nextEntry:NewEntry={kind:"append",type:"Mission",name:"Fifth mission",file:"campaigns/trial/missions/5.ini",
  result:"Victory",parents:[2,4],unlocked:false};

test("the new entry form creates forks and joins, updating the count and retaining comments",()=>{
  const next=apply(campaign,nextEntry);
  assert.match(next,/NumberOfMissions=5 # include both events/);
  assert.match(next,/Name_en=Fifth mission\nMissionFile=campaigns\/trial\/missions\/5.ini\nRequiredResult=Victory/);
  const last=graphData(parse(next)).entries.at(-1);
  assert.deepEqual(last.parents,[2,4]);
  assert.equal(last.unlocked,false);
  const root=apply(next,{...nextEntry,type:"FreeEvent",file:"campaigns/trial/art/Opening.xml",parents:[],unlocked:true});
  assert.match(root,/AssetsPath_en=campaigns\/trial\/art\nFilePath_en=campaigns\/trial\/art\/Opening.xml/);
  assert.ok(graphData(parse(root)).entries.at(-1).unlocked);
});

test("a newspaper can start a blank campaign without any external file",()=>{
  const text=apply("",{kind:"append",type:"NewspaperEvent",name:"The news",parents:[],unlocked:true,
    headline:"Convoy reaches port",body:"All ships accounted for."});
  assert.match(text,/Base=campaigns\/trial\/campaign.ini/);
  assert.match(text,/NewspaperArticle1Headline_en=Convoy reaches port/);
  assert.doesNotMatch(text,/FilePath_en|MissionFile|Parents=/);
  assert.ok(graphData(parse(text)).canAppend);
  assert.match(apply(text,{...nextEntry,parents:[1]}),/NumberOfMissions=2/);
});

test("a bad form cannot corrupt the campaign or add an impossible dependency",()=>{
  for (const fields of [{file:"campaigns/trial/file#bad.ini"},{file:"campaigns/trial/../bad.ini"},
    {file:"campaigns/trial/page.xml"},{name:"New\n[Bad]"},{name:" "},{name:"Bad # comment"},{parents:[1,1]},
    {parents:[5]},{result:"Win"}]) assert.throws(()=>apply(campaign,{...nextEntry,...fields}));
  assert.throws(()=>apply(campaign.replace("Missions=4","Missions=3"),nextEntry),/number/);
});

test("malformed graphs remain visible without silently rewriting partial or ambiguous data",()=>{
  const bad=campaign.replace("Parents=2, 3","Parents=2, 3, 4, 7");
  const {entries}=graphData(parse(bad));
  assert.equal(layout(entries).edges.filter(e=>e.cycle).length,1);
  assert.ok(entries[3].warnings.some(w=>w.includes("Mission7")));
  assert.ok(!apply(bad,{kind:"disconnect",id:4,parent:7}).includes("4, 7"));
  for (const text of [campaign+"\n[Mission2]","#!extend campaigns/trial/campaign.ini\n"+campaign])
    assert.throws(()=>apply(text,{kind:"disconnect",id:2,parent:1}));
  assert.throws(()=>apply(campaign.replace("Parents=2, 3","Parents=2|3"),{kind:"connect",id:4,parent:1}),/Parents/);
});

test("shorter parallel branches land at the join without wrapping around the graph",()=>{
  const {entries}=graphData(parse(campaign.replace("Parents=2, 3","Parents=2")+
    "\n[Mission5]\nType=NewspaperEvent\nParents=3,4"));
  const {positions,edges}=layout(entries);
  assert.equal(positions.get(4).x,positions.get(2).x);
  const direct=edges.find(edge=>edge.from===3 && edge.to===5);
  assert.ok(!direct.path.includes("v20 H"));
});


test("update only submitted fields, preserving localized content, JSON and inline comments",()=>{
  const text=campaign.replace("Name_en=Landing","Name_en = Landing  # keep\nName_fr=Arrivée")
    .replace("Parents=2, 3",'Parents=2, 3\nUnlockConditionsJSON={"completedMissions":[2]}');
  const next=apply(text,{kind:"update",id:1,changes:{name:"Approach",result:"Victory",unlocked:false,
    description:"Arrive at dawn",file:"campaigns/trial/missions/Approach.ini",specialNote:"Bring escorts."}});
  assert.match(next,/Name_en = Approach  # keep\nName_fr=Arrivée/);
  assert.ok(next.endsWith(text.slice(text.indexOf("[Mission2]"))));
  const first=graphData(parse(next)).entries[0];
  assert.equal(first.specialNote,"Bring escorts.");
  assert.equal(first.description,"Arrive at dawn");
  assert.equal(first.unlocked,false);
  assert.equal(first.result,"Victory");
  assert.equal(first.file,"campaigns/trial/missions/Approach.ini");
  const cleared=apply(next,{kind:"update",id:1,changes:{specialNote:""}});
  assert.doesNotMatch(cleared,/MissionSpecialNote_en/);
  assert.equal(apply(text,{kind:"update",id:2,changes:{name:"Event"}}),text.replace("Name_en=News","Name_en=Event"));
});

test("author notes survive CRLF, section-like text and edits, and can be removed cleanly",()=>{
  const source=campaign.replace("[Mission1]","[Mission1] # existing\n; user comment").replaceAll("\n","\r\n");
  const note="First pass\n\n[Mission9]\n#!extend something\nParents=8 ; # //";
  const noted=apply(source,{kind:"update",id:1,changes:{note}});
  assert.equal(graphData(parse(noted)).entries[0].note,note);
  assert.equal(graphData(parse(noted)).entries.length,4);
  assert.doesNotMatch(noted,/(?<!\r)\n/);
  const revised=apply(noted,{kind:"update",id:1,changes:{note:"New",unlocked:false}});
  assert.equal(apply(revised,{kind:"update",id:1,changes:{note:""}}),source.replace("IsUnlocked=True","IsUnlocked=False"));
  const created=apply(campaign,{...nextEntry,note,specialNote:"Shown to players"});
  const last=graphData(parse(created)).entries.at(-1);
  assert.equal(last.note,note);
  assert.equal(last.specialNote,"Shown to players");
});

test("editing events preserves custom asset folders and leaves unrelated articles alone",()=>{
  const source=campaign.replace("FilePath_de=","AssetsPath_en=campaigns/trial/custom\nFilePath_de=")
    .replace("Type=NewspaperEvent","Type=NewspaperEvent\nNewspaperArticle2Headline_en=More");
  const story=apply(source,{kind:"update",id:2,changes:{file:"campaigns/trial/page.xaml",parents:[]}});
  assert.match(story,/AssetsPath_en=campaigns\/trial\/custom\nFilePath_de=/);
  assert.match(story,/FilePath_en=campaigns\/trial\/page.xaml/);
  assert.match(story,/   # preserve/);
  const moved=apply(story,{kind:"update",id:2,changes:{assets:"campaigns/trial/images"}});
  assert.equal(graphData(parse(moved)).entries[1].assets,"campaigns/trial/images");
  assert.throws(()=>apply(story,{kind:"update",id:2,changes:{assets:"campaigns/../images"}}));
  const news=apply(story,{kind:"update",id:3,changes:{headline:"Dispatch",body:"At sea",parents:[1,2]}});
  const third=graphData(parse(news)).entries[2];
  assert.equal(third.headline,"Dispatch");
  assert.equal(third.body,"At sea");
  assert.deepEqual(third.parents,[1,2]);
  assert.match(news,/NewspaperArticle2Headline_en=More/);
});

test("form edits cannot introduce cycles, bad values or ambiguous replacements",()=>{
  for (const changes of [{parents:[4]},{parents:[1]},{parents:[12]},{name:"x\n[Mission1]"},
    {specialNote:"Bad\nParents=3"},{file:"../test.ini"},{result:"Win"}])
    assert.throws(()=>apply(campaign,{kind:"update",id:1,changes}));
  assert.throws(()=>apply(campaign.replace("Name_en=Landing","Name_en=Landing\nname_EN=Other"),
    {kind:"update",id:1,changes:{name:"Edit"}}),/duplicate/);
});

test("extra node details move the next row and keep connectors on each card edge",()=>{
  const {entries}=graphData(parse(campaign));
  const {positions,edges,height}=layout(entries,n=>cardHeight+(n.id===2 ? 76 : 0));
  assert.equal(height,layout(entries).height+76);
  assert.equal(positions.get(2).y,positions.get(3).y);
  for (const edge of edges) {
    const start=positions.get(edge.from),end=positions.get(edge.to);
    assert.ok(start.y+start.height<end.y);
    assert.ok(edge.path.startsWith("M"+(start.x+cardWidth/2)+" "+(start.y+start.height)+" "));
  }
});
