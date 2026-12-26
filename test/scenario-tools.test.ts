import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {Catalog} from "../src/catalog";
import {completions,diagnostics,inspect} from "../src/features";
import {copyUnit,editScenario,find,get,mapCenter,pasteUnit} from "../src/scenario";
import {deploymentFocus} from "../src/scenario-focus";
import {scenarioBounds} from "../src/scenario-bounds";
import {conditionField,missionSuggestions,recoveryPoints,requiredScenarioField} from "../src/scenario-fields";
import {TextDocument} from "vscode-languageserver-textdocument";
import {diagnosticFixes} from "../src/diagnostic-fixes";
import {affectedUnits} from "../src/trigger-units";
import {properties} from "../src/scenario-properties";
import {Elevation,patchCenter,width} from "../src/scenario-terrain";

test("deployment framing ignores distant reserves across the date line and respects playable bounds",()=>{
  const points=[179.9,-179.9,179.8,-179.8,80].map(lon=>({lat:10,lon}));
  assert.deepEqual(new Set(deploymentFocus(points)),new Set(points.slice(0,4)));
  const bounds=scenarioBounds(parse(`[Environment]
MapCenterLatitude=10
MapCenterLongitude=179.9
LambertParallel1=25
LambertParallel2=50
LambertAxisLatitude=90
LambertAxisLongitude=0
LambertExtent=0.03`));
  assert.ok(bounds);
  const outside=bounds.inverse(bounds.limit*1.1,0);
  assert.deepEqual(deploymentFocus([points[0],outside],bounds),[points[0]]);
  assert.deepEqual(deploymentFocus([outside],bounds),bounds.outline);
  assert.equal(points.length,5);
  const trio=[{lat:0,lon:0},points[0],points[1]];
  assert.deepEqual(new Set(deploymentFocus(trio)),new Set(trio.slice(1)));
});

test("terrain tooltips report real depth independently of underwater rendering",()=>{
  const p={lat:-54,lon:-37};
  const terrain=new Elevation(patchCenter(p),new Int16Array(width*width).fill(-20));
  assert.equal(terrain.sample(p,true),-20);
  assert.equal(terrain.sample(p),-80);
});

test("pasted units get a fresh section and geographic position without reusing a route or formation anchor",()=>{
  const text=`[Mission]
NumberOfTaskforce1Aircraft=1
[Environment]
MapCenterLatitude=10
MapCenterLongitude=-40
[Taskforce1Aircraft1]
Type=test
RelativePositionInNM=1,10000,2
Heading=80
RandomSpawnCenter=1,0,2
RandomSpawnRange=3,5
TaskForceModeAnchor=True
Waypoints=geo,10,-40,10000`;
  const original=parse(text);
  const copy=copyUnit(find(original,"Taskforce1Aircraft1"),mapCenter(original));
  assert.ok(copy);
  let updated=text;
  for(const i of [2,3]) {
    const next=pasteUnit(parse(updated),copy,{lat:10,lon:i},i===3);
    updated=editScenario(updated,next.changes);
    const doc=parse(updated),unit=find(doc,next.section);
    assert.equal(next.section,"Taskforce1Aircraft"+i);
    assert.equal(get(find(doc,"Mission"),"NumberOfTaskforce1Aircraft"),String(i));
    assert.equal(get(unit,"GeoPosition"),"10,"+i+",10000");
    assert.equal(get(unit,"Heading"),"80");
    assert.equal(get(unit,"RandomSpawnRange"),i===3?"3,5":undefined);
    if (i===2) assert.equal(get(unit,"RandomSpawnCenter"),undefined);
    else assert.ok(Math.abs(Number(get(unit,"RandomSpawnCenter").split(",")[0])-43*60)<.01);
    assert.equal(get(unit,"Type"),"test");
    for(const id of ["Waypoints","TaskForceModeAnchor","RelativePositionInNM"])assert.equal(get(unit,id),undefined);
  }
  assert.throws(()=>pasteUnit(original,copy,{lat:-91,lon:0}));
});

const mission=`[Mission]
PlayerTaskforce=Taskforce1
EnemyTaskforce=Taskforce2
[Taskforce1Aircraft1]
Type=test
RecoveryPoint=Friendly
[Taskforce1Vessel1]
Type=ship
[Taskforce2Vessel1]
Type=ship
[GameplayAnchors]
Anchor1=Friendly
Anchor2=Enemy
Anchor3=Supply
[Friendly]
Type=GameplayAnchor
Side=Blue
AircraftRecovery=True
[Enemy]
Type=GameplayAnchor
Side=Red
AircraftRecovery=True
[Supply]
Type=GameplayAnchor
Side=Blue
AircraftRecovery=False
[Unused]
Type=GameplayAnchor
Side=Blue
AircraftRecovery=True`;
test("recovery choices are limited to declared friendly anchors and same-side hosts",()=>{
  const doc=parse(mission),unit=find(doc,"Taskforce1Aircraft1");
  assert.deepEqual(recoveryPoints(doc,unit).map(s=>s.name),["Friendly"]);
  assert.deepEqual(missionSuggestions(doc,unit,"RecoveryPoint"),["Friendly"]);
  const catalog=[{name:"ship",kinds:["vessel"],flightDeck:true},{name:"test",kinds:["aircraft"]}];
  const data={doc,catalog,label:(s:{name:string})=>s.name};
  assert.deepEqual(properties(data,unit,"RecoveryPoint").map(o=>o.value),["","Friendly","HomeBase:Taskforce1Vessel1"]);
  assert.deepEqual(properties(data,unit,"Type").map(o=>o.value),["test"]);
});

test("recovery diagnostics flag enemy anchors without rejecting automatic recovery",()=>{
  for(const [id,unknown] of [["",false],["Friendly",false],["Enemy",true],["Unused",true]] as const) {
    const doc=parse(mission.replace("RecoveryPoint=Friendly","RecoveryPoint="+id));
    assert.equal(diagnostics(doc,new Catalog(),"file:///missions/test.ini")
      .some(d=>d.code==="missing-reference"&&d.message.includes("aircraft recovery point")),unknown);
  }
});

test("named and legacy conditions use their own type keys and retain raw names",()=>{
  const doc=parse("[Trigger1]\nCondition_Ship_Lost_Type=UnitDamageState\nCondition_Ship_Type=Time\n[Trigger2]\nCondition_Type=Time");
  assert.deepEqual(conditionField(doc.sections[0],"Condition_Ship_Lost_Units"),
    {prefix:"Condition_Ship_Lost_",name:"Ship_Lost",field:"Units"});
  assert.equal(conditionField(doc.sections[0],"Action_Units"),undefined);
  assert.equal(conditionField(doc.sections[1],"Condition_Time").field,"Time");
});

test("only required fields lose their delete action, including the last area selector",()=>{
  const s=parse("[Trigger1]\nCondition_Exit_Type=UnitsInTheArea\nCondition_Exit_Units=Taskforce1Vessel1\n"+
    "Condition_Exit_PositionNM=geo,1,2,0\nCondition_Clear_Type=HasNoUnitsOfType\nCondition_Clear_Taskforce=Taskforce2").sections[0];
  const required=(name:string)=>requiredScenarioField(s,"Condition_"+name);
  assert.ok(required("Exit_Type")&&required("Exit_PositionNM")&&required("Exit_Units")&&required("Clear_Taskforce"));
  assert.ok(!required("Exit_MinimumUnits")&&!required("Clear_UnitType")&&!required("Exit_AreaRadiusNM"));
  const dynamic=(key:string)=>({Condition_Exit_Taskforce:"Taskforce1",Condition_Exit_UnitType:"Vessel"})[key]??get(s,key);
  assert.equal(requiredScenarioField(s,"Condition_Exit_Units",dynamic),false);
  assert.ok(requiredScenarioField(parse("[Taskforce1Vessel1]\nType=test").sections[0],"Type"));
});

test("affected units follow trigger actions and diagnostics highlight only the broken selection",()=>{
  const catalog=new Catalog(),uri="file:///missions/test.ini";
  function check(keys:string,shown:boolean) {
    const doc=parse(mission+"\n[Trigger1]\n"+keys);
    assert.equal(affectedUnits(find(doc,"Trigger1")).show,shown,keys);
    return diagnostics(doc,catalog,uri).filter(d=>String(d.code).endsWith("affected-units"));
  }
  const units="Action_Units=Taskforce1Aircraft1";
  const unused=check("Action_VariableSet=Present,True\n"+units,false);
  assert.equal(unused[0].code,"unused-affected-units");
  assert.equal(unused[0].severity,4);
  const text=mission+"\n[Trigger1]\nAction_VariableSet=Present,True\n"+units+" ; original";
  const document=TextDocument.create(uri,"seapower-ini",1,text);
  const [fix]=diagnosticFixes(document,parse(text),catalog,unused[0],false);
  assert.equal(TextDocument.applyEdits(document,fix.edit.changes[uri]),text.replace(units,"; "+units));
  assert.deepEqual(diagnosticFixes(document,parse(text+"\nAction_DestroyUnits=True"),catalog,unused[0],false),[]);
  assert.equal(check("Action_SetEnabledStatus=False",true)[0].severity,2);
  assert.equal(check("Action_UnitHeading=0\nAction_Units=",true).length,1);
  assert.deepEqual(check("Action_SetEnabledStatus=False\n"+units,true),[]);
  assert.deepEqual(check("Action_UnitWaypoints=geo,0,0,0\n"+units,true),[]);
  assert.deepEqual(check("Action_RepairUnits=False\nAction_ForceEMCON=NoChange",false),[]);
  assert.deepEqual(check("Action_PrepareFlightDeck=True\nAction_AirStrike=Bomb\nAction_AirStrikePositionNM=0,0,0",true),[]);
  const [missing]=check("Action_UnitHeading=90\n"+units+",Bad",true);
  assert.match(missing.message,/Bad/);
  assert.equal(missing.range.start.character,units.length+1);
  assert.equal(missing.range.end.character,units.length+4);
  assert.deepEqual(check("Action_SetEnabledStatus=True ; sp-ini-ignore trigger-affected-units",true),[]);
});

test("matching units must come from a positive area condition in this trigger",()=>{
  const catalog=new Catalog(),uri="file:///missions/test.ini";
  const trigger=mission+"\n[Trigger1]\nCondition_Return_Type=UnitsInTheArea\nCondition_Return_PositionNM=0,0,0\n"+
    "ConditionsCompleted=<Time> AND (<Return> OR <Hold>)\nAction_DespawnUnits=True\nAction_UnitsFromCondition=Return";
  function issues(source:string) {
    return diagnostics(parse(source),catalog,uri).filter(d=>String(d.code).endsWith("affected-units"));
  }
  assert.deepEqual(issues(trigger),[]);
  assert.match(issues(trigger+"\nAction_AirStrike=Bomb")[0].message,/AirStrikePositionNM/);
  assert.equal(affectedUnits(find(parse(trigger),"Trigger1")).show,false);
  assert.match(issues(trigger.replace("AND (","AND NOT ("))[0].message,/negated/);
  assert.match(issues(trigger.replace("UnitsInTheArea","Time"))[0].message,/UnitsInTheArea/);
  assert.match(issues(trigger.replace("Action_UnitsFromCondition=Return","Action_UnitsMatchingCondition=True"))[0].message,/Action_UnitsFromCondition/);
  assert.equal(issues(trigger+"\nAction_Units=Taskforce1Aircraft1")[0].code,"unused-affected-units");
  assert.deepEqual(issues(trigger+"\nAction_UnitsMatchingCondition=False\nAction_Units=Taskforce1Aircraft1"),[]);
  assert.deepEqual(issues("#!extend missions/base.ini\n"+trigger.replace("UnitsInTheArea","Time")),[]);
});

test("mission completion and validation use the inspector's enum values",()=>{
  const catalog=new Catalog(),uri="file:///missions/test.ini";
  const doc=parse(mission+"\n[Taskforce1Submarine1]\nCrewSkill=Seesoned\nTelegraph=3\n[Trigger1]\nCondition_C1_DamageConditionMode=bad\n[MapSymbol_A]\nFillStyle=Grid");
  const key=doc.entries.find(k=>k.name==="Telegraph"),pos={line:key.line,character:key.valueStart};
  const result=completions(inspect(doc,uri,pos,catalog),pos);
  const options=Array.isArray(result)?result:result.items;
  assert.match(options.find(o=>o.label==="3").detail,/Ahead standard/);
  assert.equal(options.find(o=>o.label==="3").textEdit.newText,"3");
  const issues=diagnostics(doc,catalog,uri).filter(d=>d.code==="invalid-value");
  assert.equal(issues.length,2);
  assert.match(issues[0].message,/Seasoned/);
  assert.match(issues[1].message,/IntegrityBelow/);
});
