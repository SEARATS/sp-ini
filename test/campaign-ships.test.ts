import test from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {variableLinks,variableUses} from "../src/campaign-variables";
import {campaignShips,persistenceEdits,shipEdits,type PersistShip,type ShipChange} from "../src/campaign-ships";

const campaign=parse(`[Campaign]
Type=Linear
[Missions]
NumberOfMissions=3
[Mission1]
Type=Mission
MissionFile=one.ini
[Mission2]
Type=Mission
MissionFile=two.ini
[Mission3]
Type=Mission
MissionFile=three.ini
[DynamicUnitGeneration]
Taskforce2RosterFile=roster.ini`);
const first=`[Language_en]
Taskforce2Vessel1NameOverride=Swift
[Mission]
NumberOfTaskforce2Vessels=1
NumberOfTriggers=1
[Taskforce2Vessel1]
Type=escort
VariantReference=Variant2
GeoPosition=52,-1,0
Waypoints=1,2,0
[Trigger1]
Name=Escort survived
Condition_Loss_Type=UnitDestroyed
Condition_Loss_Units=Taskforce2Vessel1
ConditionsCompleted=NOT <Loss>
Action_VariableSet=Success,True`;
const second="[Mission]\r\nEnemyTaskforce=Taskforce2\r\nNumberOfTaskforce2Vessels=0 ; reserved\r\n";
function load(one=first,two=second,three=second) {
  const files=new Map([["one.ini",parse(one)],["two.ini",parse(two)],["three.ini",parse(three)],
    ["roster.ini",parse("[SurfacePersistent_Escorts]\nescort=Variant1,Variant2\n[SubmarinesPersistent_SS]\nsub=Variant1")]]);
  return campaignShips(campaign,files,variableLinks(campaign).map(({file})=>({file,uri:file,...variableUses(files.get(file))})));
}
const change:ShipChange={from:1,section:"Taskforce2Vessel1",to:2,side:"Taskforce2",point:{lat:12,lon:-20},
  mode:"dynamic",roster:"Taskforce2",allowed:["escort,Variant1","escort,Variant2"],loss:"SwiftLost",createLoss:true,recordLoss:true};

test("import through three missions, record losses, then pin a dynamic slot to one variant",()=>{
  const fleet=load();
  assert.equal(fleet.missions[0].ships[0].links.some(l=>l.loss),false);
  const {source,target}=shipEdits(fleet,change,first,second);
  assert.match(source,/NumberOfTriggers=2/);
  assert.match(source,/Condition_Destroyed_Units=Taskforce2Vessel1/);
  assert.match(target,/NumberOfTaskforce2Vessels=1 ; reserved\r\n/);
  assert.match(target,/GeoPosition=12,-20,0/);
  assert.doesNotMatch(target,/Waypoints|Success|(?<!\r)\n/);
  const updated=load(source,target),slot=updated.missions[1].ships[0];
  assert.equal(slot.name,"Swift");
  assert.deepEqual(slot.allowed,change.allowed);
  assert.deepEqual(slot.links.filter(l=>l.loss).map(l=>l.name),["SwiftLost"]);
  const next=shipEdits(updated,{...change,from:2,to:3,createLoss:false,recordLoss:false},target,second);
  assert.equal(next.source,undefined);
  assert.match(next.target,/SpawnByVariableAND=SwiftLost,IsFalse/);
  assert.doesNotMatch(next.target,/\[Trigger/);
  const pin=shipEdits(updated,{from:2,section:slot.section,mode:"fixed",hull:"escort,Variant1"},target);
  assert.match(pin.target,/VariantReference=Variant1/);
  assert.match(pin.target,/DynamicGenerationSlot=False/);
  assert.doesNotMatch(pin.target,/DynamicGenerationAllowedTypes|DynamicGenerationRoster|NameOverride/);
  assert.match(pin.target,/Action_VariableSet=SwiftLost,True/);
});

test("convert existing appearances in place, preserve spawn rules and avoid duplicate tracking",()=>{
  const mission=(condition:string)=>second.replace("Vessels=0","Vessels=1")+
    "[Taskforce2Vessel1]\r\nType=escort\r\nVariantReference=Variant2\r\nWaypoints=4,5,0\r\n"+condition+" ; authored\r\n";
  const two=mission("SpawnByVariableAND=PortOpen,IsTrue"),three=mission("SpawnByVariableOR=Night,IsFalse");
  const docs=new Map([["one.ini",first],["two.ini",two],["three.ini",three]]);
  const persist:PersistShip={mode:"persist",from:1,section:change.section,loss:"SwiftLost",createLoss:true,pin:true,
    later:[2,3].map(id=>({id,section:change.section}))};
  const edits=persistenceEdits(load(first,two,three),persist,docs);
  assert.equal(edits.size,3);
  assert.doesNotMatch(edits.get("one.ini"),/SpawnByVariable/);
  assert.match(edits.get("two.ini"),/SpawnByVariableAND=PortOpen,IsTrue\|SwiftLost,IsFalse ; authored/);
  assert.match(edits.get("three.ini"),/SpawnByVariableAND=Night,IsFalse\|SwiftLost,IsFalse ; authored/);
  for(const text of edits.values()) {
    assert.match(text,/NumberOfTaskforce2Vessels=1/);
    assert.match(text,/Waypoints=/);
    assert.match(text,/SwiftLost=False/);
    assert.match(text,/Action_VariableSet=SwiftLost,True/);
  }
  const updated=load(edits.get("one.ini"),edits.get("two.ini"),edits.get("three.ini"));
  assert.equal(persistenceEdits(updated,{...persist,createLoss:false},edits).size,0);
  const blocked=mission("SpawnByVariableOR=A,IsTrue|B,IsTrue");
  docs.set("three.ini",blocked);
  assert.throws(()=>persistenceEdits(load(first,two,three),persist,docs),/changed/);
  assert.throws(()=>persistenceEdits(load(first,two,blocked),persist,docs),/OR spawn/);
});

test("deployment anchors and generated player ships never acquire authored loss flags",()=>{
  const config=parse(`[Campaign]
Type=Linear
[TaskForceMode]
Enabled=True
[Mission1]
Type=Mission
MissionFile=one.ini
TaskForceModeMissionGenerationType=Generated
TaskForceModeDeploymentOptions=True
TaskForceModeDeploymentZone1_SpawnAnchor=Taskforce2Vessel2
[Mission2]
Type=Mission
MissionFile=two.ini
TaskForceModeMissionGenerationType=Replaced
[Mission3]
Type=Mission
MissionFile=three.ini
TaskForceModeMissionGenerationType=Generated
TaskForceModeIncludesTaskForce=False`);
  const template=first.replace("NOT <Loss>","<Loss>").replace("NumberOfTaskforce2Vessels=1",
    "PlayerTaskforce=Taskforce2\nNumberOfTaskforce2Vessels=4")+`
[Taskforce2Vessel2]
Type=escort
TaskForceModeReplacedUnitIndex=1
[Taskforce2Vessel3]
Type=escort
TaskForceModeIgnoreUnit=True
[Taskforce2Vessel4]
Type=escort
[Taskforce1Vessel1]
Type=opponent
[Taskforce2Aircraft1]
Type=fighter
SquadronReference=Squadron2
LoadoutVariant=CAP
CampaignAirbase=West
SpawnByVariableAND=Ready,IsTrue
[Taskforce2Helicopter1]
Type=helo
HomeBase=Taskforce2Vessel3`;
  const docs=new Map(["one.ini","two.ini","three.ini"].map(file=>[file,parse(template)]));
  const fleet=campaignShips(config,docs,[...docs].map(([file,doc])=>({file,uri:file,...variableUses(doc)})));
  const [one,two,three]=fleet.missions;
  assert.deepEqual(one.ships.map(s=>s.managed),["Deployment anchor","Deployment anchor",undefined,"Campaign fleet",undefined]);
  assert.equal(one.ships[0].links[0].loss,false);
  assert.deepEqual(one.importSides.Vessel,["Taskforce1"]);
  assert.equal(two.ships[0].links[0].loss,true);
  assert.equal(two.ships[1].managed,"Replacement slot");
  assert.ok(three.ships.every(s=>!s.managed));
  assert.throws(()=>shipEdits(fleet,change,template,template),/campaign manages/);
  assert.throws(()=>persistenceEdits(fleet,{mode:"persist",from:1,section:"Taskforce2Vessel3",
    later:[{id:2,section:"Taskforce2Vessel2"}],loss:"Lost",createLoss:true,pin:true},new Map()),/campaign manages/);
  const [plane,helo]=one.aircraft;
  assert.equal(plane.hull.id,"fighter,Squadron2");
  assert.equal(plane.flight.loadout,"CAP");
  assert.equal(plane.flight.base,"West");
  assert.equal(plane.links[0].name,"Ready");
  assert.equal(helo.flight.home,"Taskforce2Vessel3");
  assert.throws(()=>shipEdits(fleet,{...change,section:plane.section},template,template),/unavailable/);
});

test("reject stale missions, unrelated variables, backward imports and invalid pool members",()=>{
  const fleet=load();
  assert.throws(()=>shipEdits(fleet,change,first+" ",second),/changed/);
  assert.throws(()=>shipEdits(fleet,change,first,second+" "),/changed/);
  assert.throws(()=>shipEdits(fleet,{...change,loss:"Success",createLoss:false},first,second),/no longer exists/);
  assert.throws(()=>shipEdits(fleet,{...change,to:1},first),/later/);
  assert.throws(()=>shipEdits(fleet,{...change,allowed:["sub,Variant1"]},first,second),/eligible/);
});
