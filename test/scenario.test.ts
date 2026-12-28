import {test} from "node:test";
import assert from "node:assert/strict";
import {sectionSource} from "../src/ini-section";
import {withSectionEdits,replaceSection,renameCondition,removeCondition} from "../src/scenario-text";
import {actionGroup} from "../src/trigger-units";
import {parse} from "../src/ini";
import {deletionPlan} from "../src/scenario-remove";
import {addCondition,conversions,createItem,editRoute,editScenario,find,get,mapCenter,moved,placement,starter} from "../src/scenario";

const base="[Mission]\r\n[Environment]\r\nMapCenterLatitude=-54\r\nMapCenterLongitude=179.5\r\n";
const ship="[Taskforce1Vessel1]\r\n";
const old="  RelativePositionInNm  =  60,Deep,-60   // keep";
test("renaming a condition updates only that definition and its exact references",()=>{
  const raw="[Trigger6]\nCondition_Exit_Type=UnitsInTheArea\n  Condition_Exit_Units = BlueVessel1 # keep Exit\n"+
    "Condition_Exit_East_Type=Time\nConditionsCompleted=(<Exit> OR <Exit_East>) AND NOT <EXIT>\nAction_UnitsFromCondition=Exit\nName=Exit";
  const next=renameCondition(raw,"Exit","Leave");
  assert.equal(next,raw.replaceAll("Condition_Exit_Type","Condition_Leave_Type").replace("Condition_Exit_Units","Condition_Leave_Units")
    .replace(/<(Exit|EXIT)>/g,"<Leave>").replace("FromCondition=Exit","FromCondition=Leave"));
  assert.throws(()=>renameCondition(raw,"Exit","EXIT_East"));
  assert.throws(()=>renameCondition(raw,"Exit","Bad>Name"));
  const condition=addCondition(parse(next).sections[0],"Time","OR",{lat:0,lon:0},false,"Delay");
  assert.equal(condition.find(k=>k.key==="Condition_Delay_Type").value,"Time");
  assert.ok(condition.find(k=>k.key==="ConditionsCompleted").value.endsWith(" OR <Delay>"));
});

test("deleting a named condition prunes nested references without changing its neighbours or affected units",()=>{
  const raw="[Trigger1]\nName=Exit\nCondition_Exit_Type=UnitsInTheArea\nCondition_Exit_Units=BlueVessel1\n"+
    "Condition_Exit_East_Type=Time\nCondition_Exit_East_Time=150\nConditionsCompleted=(<Exit> OR <EXIT>) AND NOT <Exit_East> OR <Exit> # keep";
  const next=removeCondition(raw,"Exit");
  assert.equal(next,"[Trigger1]\nName=Exit\nCondition_Exit_East_Type=Time\nCondition_Exit_East_Time=150\nConditionsCompleted=NOT <Exit_East> # keep");
  assert.equal(removeCondition(next,"Exit_East"),"[Trigger1]\nName=Exit");
  assert.throws(()=>removeCondition(raw+"\nAction_UnitsFromCondition=Exit","Exit"),/affected units/);
  assert.throws(()=>removeCondition(raw.replace(" OR "," XOR "),"Exit"),/Text mode/);
});

test("trigger form and text edits round-trip together without changing the next trigger",()=>{
  const block="[Trigger6]\nName=Release DOGO\nCondition_Condition1_Time = 150  # seconds\nAction_SetEnabledStatus=True\nAction_Units=BlueVessel1\nAction_EnableTriggers=Trigger7";
  const next="\r\n\r\n; other trigger\r\n[Trigger7]\r\nName=Return";
  const file=base+block.replaceAll("\n","\r\n")+next,doc=parse(file);
  const raw=sectionSource(doc,find(doc,"Trigger6"));
  assert.equal(raw,block);
  const changed=withSectionEdits(raw,new Map([["Condition_Condition1_Time","190"]]))+"\nAction_VariableSet=Ready,True";
  const edit=withSectionEdits(changed,new Map([["Action_SetEnabledStatus","False"]]));
  assert.equal(replaceSection(file,"Trigger6",edit),base+block.replace("150","190").replace("True","False").replaceAll("\n","\r\n")+
    "\r\nAction_VariableSet=Ready,True"+next);
  assert.deepEqual(parse(edit).entries.slice(2).map(k=>actionGroup(k.name)),["Unit actions","Unit actions","Trigger actions","Campaign actions"]);
  assert.equal(actionGroup("Action_UnitWaypoints"),"Unit actions");
  for(const unsafe of [block+"\n[Trigger7]\nName=Other",block.replace("Trigger6","Trigger8"),block+"\n#!extend other.ini",block+"\nbroken"])
    assert.throws(()=>replaceSection(file,"Trigger6",unsafe));
});

test("unit text mode includes staged position, route and spawn edits and preserves adjacent sections",()=>{
  const original="[Taskforce1Vessel1]\nRelativePositionInNM=0,0,0\nRandomSpawnCenter=0,0,0\nWaypoints=geo,0,1,0\nSpawnByVariableOR=Flag # keep";
  const drafts=new Map([["Waypoints","geo,0,2,0|Loop"],["SpawnByVariableOR",""],["SpawnByVariableAND","Ready,IsTrue"]]);
  const raw=withSectionEdits(original,drafts,{lat:0,lon:0},{lat:"1",lon:"2",height:"10"});
  const s=find(parse(raw),"Taskforce1Vessel1");
  assert.equal(get(s,"GeoPosition"),"1,2,10");
  assert.equal(get(s,"RandomSpawnCenter"),"120.000002,0,60.000001");
  assert.equal(get(s,"Waypoints"),"geo,0,2,0|Loop");
  assert.ok(raw.endsWith("SpawnByVariableAND=Ready,IsTrue # keep"));
  const description="[Language_en]\nDescription=First paragraph\n\nAnother paragraph\nName=Old";
  const crlf=(s:string)=>s.replaceAll("\n","\r\n");
  const text=base+crlf(original+"\n"+description);
  const next=replaceSection(text,"Taskforce1Vessel1",raw);
  assert.equal(next,base+crlf(raw+"\n"+description));
  assert.equal(replaceSection(next,"Language_en",description.replace("Old","New")),next.replace("Name=Old","Name=New"));
  assert.throws(()=>replaceSection(text+"\n"+original,"Taskforce1Vessel1",raw));
});

test("convert legacy offsets at high latitude across the date line without touching other fields",()=>{
  const text=base+ship+old+"\r\nWaypoints=60,0,1|Loop\r\n[NeutralAircraft1]\r\nGeoPosition=1,2,300";
  const {changes}=conversions(parse(text));
  assert.equal(changes.length,1);
  const next=editScenario(text,changes);
  assert.equal(next,text.replace(old,"  GeoPosition  =  -55,-179.5,Deep   // keep"));
  assert.deepEqual(conversions(parse(next)),{changes:[],skipped:[],reasons:new Map()});
});
test("moving either position format writes a single GeoPosition and retains altitude",()=>{
  for(const row of ["GeoPosition=1,2,23000","RelativePositionInNM=2,23000,1"]) {
    const text=base+ship+row;
    const doc=parse(text);
    assert.equal(editScenario(text,[moved(doc.sections.at(-1),mapCenter(doc),{lat:40,lon:-3.123456789})]),
      base+ship+"GeoPosition=40,-3.123457,23000");
  }
});
test("skip unsafe automatic conversions",()=>{
  for(const text of [ship+old,"[Mission]\n"+ship+old,base+ship+old+"\n"+ship+old,base+ship+"RelativePositionInNM=PositionsList_1",
    base+ship+"RelativePositionInNM=0,0,-9000",base+ship+"RelativePositionInNM=1,0,abc",base+ship+"RelativePositionInNM=1,whoops,0",
    base+ship+old+"\nGeoPosition=1,2,3",base+ship+old+"\nRandomSpawnRange=1,3",base+ship+old+"\nPositionRelativeTo=T1",
    base+ship+old+"\n#!extend missions/old.ini",base+"[Trigger1]\n"+old]) assert.deepEqual(conversions(parse(text)).changes,[],text);
});
test("km legacy vector is scaled before the game's integer altitude conversion",()=>{
  const text=base+ship+"RelativePositionInKm=0,1500,0";
  assert.equal(editScenario(text,conversions(parse(text)).changes),base+ship+"GeoPosition=-54,179.5,809");
});
test("move a waypoint without dropping commands, neighboring points or a loop",()=>{
  const p={lat:10,lon:20},raw="2,100,0¦SetTelegraph,5|geo,1,2,3/SetTelegraph,3|Loop";
  const first=editRoute(raw,p,p,0);
  assert.equal(first,"geo,10,20,100¦SetTelegraph,5|geo,1,2,3/SetTelegraph,3|Loop");
  assert.equal(editRoute(first,p,p,1),"geo,10,20,100¦SetTelegraph,5|geo,10,20,3/SetTelegraph,3|Loop");
  assert.equal(editRoute(raw,p,p),raw.replace("Loop","geo,10,20,0|Loop"));
  assert.equal(editRoute(raw,p,null,0),"geo,1,2,3/SetTelegraph,3|Loop");
});
test("new units, triggers, formations, zones and objectives keep their counts and references",()=>{
  let text=starter.replace("FormatVersion=2.0.0","FormatVersion=1.0.0");
  const p={lat:54,lon:12};
  for(const kind of ["Vessel","Vessel","Aircraft","Trigger","Zone","Symbol","Anchor","PatrolZone","CivilianRoute","Formation","Objective"]) {
    const item=createItem(parse(text),kind,"Taskforce1","example",p,["Taskforce1Vessel1","Taskforce1Vessel2"]);
    text=editScenario(text,item.changes);
    assert.ok(find(parse(text),item.section));
  }
  const doc=parse(text),mission=find(doc,"Mission");
  assert.equal(get(mission,"NumberOfTaskforce1Vessels"),"2");
  assert.equal(get(mission,"NumberOfTaskforce1Aircraft"),"1");
  assert.equal(get(mission,"NumberOfTriggers"),"1");
  assert.equal(get(mission,"Taskforce1_NumberOfFormations"),"1");
  assert.equal(get(find(doc,"Zones"),"Zone1"),"Zone1");
  assert.equal(get(find(doc,"Language_en"),"Objective_example"),"example");
  assert.equal(placement(find(doc,"Taskforce1Vessel2"))?.point.lat,54);
  for(const id of ["Taskforce1Vessel1","Taskforce1Vessel2"])assert.ok(deletionPlan(text,id).blocked.length);
  const plan=deletionPlan(text,"Taskforce1Aircraft1");
  assert.deepEqual(plan.blocked,[]);
  const reduced=parse(plan.result);
  assert.equal(get(find(reduced,"Mission"),"NumberOfTaskforce1Aircraft"),"0");
  assert.equal(find(reduced,"Taskforce1Aircraft1"),undefined);
  const trigger=find(doc,"Trigger1");
  const updated=parse(editScenario(text,addCondition(trigger,"UnitsInTheArea","AND",p)));
  assert.equal(get(find(updated,"Trigger1"),"ConditionsCompleted"),"<Condition1> AND <Condition2>");
  const grouped=addCondition(find(updated,"Trigger1"),"UnitsInTheArea","OR",p,true);
  assert.equal(grouped.find(c=>c.key==="ConditionsCompleted").value,"(<Condition1> AND <Condition2>) OR <Condition3>");
  assert.equal(get(find(updated,"Trigger1"),"Condition_Condition2_PositionNM"),"geo,54,12,0");
  assert.throws(()=>editScenario(text,[{section:"Mission",key:"Name",value:"x\n[Section]"}]));
});
