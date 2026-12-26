import test from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {variableLinks,variableUses} from "../src/campaign-variables";
import {campaignUnits,persistenceEdits,rosterEdit,unitEdits,type PersistUnit,type UnitChange} from "../src/campaign-units";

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
PlayerTaskforce=Taskforce2
EnemyTaskforce=Taskforce1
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
const second="[Mission]\r\nPlayerTaskforce=Taskforce2\r\nEnemyTaskforce=Taskforce1\r\nNumberOfTaskforce2Vessels=0 ; reserved\r\n";
function load(one=first,two=second,three=second) {
  const files=new Map([["one.ini",parse(one)],["two.ini",parse(two)],["three.ini",parse(three)],
    ["roster.ini",parse("[SurfacePersistent_Escorts]\nescort=Variant1,Variant2\n[SubmarinesPersistent_SS]\nsub=Variant1")]]);
  return campaignUnits(campaign,files,variableLinks(campaign).map(({file})=>({file,uri:file,...variableUses(files.get(file))})));
}
const change:UnitChange={from:1,section:"Taskforce2Vessel1",to:2,side:"Taskforce2",point:{lat:12,lon:-20},
  mode:"dynamic",roster:"Taskforce2",allowed:["escort,Variant1","escort,Variant2"],loss:"SwiftLost",createLoss:true,recordLoss:true};

test("import through three missions, record losses, then pin a dynamic slot to one variant",()=>{
  const fleet=load();
  assert.equal(fleet.taskForceMode,false);
  assert.equal(fleet.missions[0].ships[0].links.some(l=>l.loss),false);
  const {source,target}=unitEdits(fleet,change,first,second);
  assert.match(source,/NumberOfTriggers=2/);
  assert.match(source,/Condition_Destroyed_Units=Taskforce2Vessel1/);
  assert.match(target,/NumberOfTaskforce2Vessels=1 ; reserved\r\n/);
  assert.match(target,/GeoPosition=12,-20,0/);
  assert.doesNotMatch(target,/Waypoints|Success|(?<!\r)\n/);
  const updated=load(source,target),slot=updated.missions[1].ships[0];
  assert.equal(slot.name,"Swift");
  assert.deepEqual(slot.allowed,change.allowed);
  assert.deepEqual(slot.links.filter(l=>l.loss).map(l=>l.name),["SwiftLost"]);
  const next=unitEdits(updated,{...change,from:2,to:3,createLoss:false,recordLoss:false},target,second);
  assert.equal(next.source,undefined);
  assert.match(next.target,/SpawnByVariableAND=SwiftLost,IsFalse/);
  assert.doesNotMatch(next.target,/\[Trigger/);
  const pin=unitEdits(updated,{from:2,section:slot.section,mode:"fixed",hull:"escort,Variant1"},target);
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
  const persist:PersistUnit={mode:"persist",from:1,section:change.section,loss:"SwiftLost",createLoss:true,pin:true,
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

test("OPFOR losses follow exact roster variants, independently of formations, other sides and ground units",()=>{
  const mission=[
    "[Mission]","PlayerTaskforce=Taskforce1","EnemyTaskforce=Taskforce2","[Relations]","Taskforce1,Taskforce3=Friendly",
    "[Taskforce1Vessel1]","Type=escort","VariantReference=Variant1",
    "[Taskforce2Vessel1]","Type=Escort","VariantReference=Variant1",
    "[Taskforce2Vessel2]","Type=escort","VariantReference=Variant2",
    "[Taskforce2Vessel3]","Type=escort","VariantReference=Variant3",
    "[Taskforce2Vessel4]","Type=escort","VariantReference=Variant2","DynamicGenerationSlot=True","DynamicGenerationFormation=Raid","DynamicGenerationSpawnZone=Z1",
    "[Taskforce2Submarine1]","Type=ss","[Taskforce2Vessel5]","Type=flagship",
    "[Taskforce3Vessel1]","Type=escort","VariantReference=Variant1",
    "[Taskforce2LandUnit1]","Type=base","VariantReference=Variant1"
  ].join("\n");
  const roster="[SurfacePersistent_Red]\nescort=Variant2|patrol ; role\n[SurfaceReusable_Red]\nescort=Variant1,Variant4|patrol\n[SurfaceMajorFlagships_Red]\nflagship=Default";
  const scan=(body:string)=>{
    const files=new Map([["one.ini",parse(mission)],["two.ini",parse(second)],["roster.ini",parse(body)]]);
    return campaignUnits(campaign,files,[]);
  };
  const fleet=scan(roster),{ships,ground}=fleet.missions[0];
  assert.deepEqual(ships.map(s=>s.theater?.persistent),[undefined,false,true,undefined,undefined,undefined,true,undefined]);
  assert.equal(ships[4].formation,"Raid");
  assert.equal(ships[4].zone,"Z1");
  assert.equal(ships[7].role,"Friendly");
  const action={mode:"roster" as const,from:1,section:"Taskforce2Vessel1",pool:"SurfacePersistent_Red"};
  const updated=rosterEdit(fleet,action,mission,roster);
  assert.equal(updated,roster.replace("Variant2|","Variant2,Variant1|").replace("Variant1,Variant4","Variant4"));
  assert.equal(scan(updated).missions[0].ships[1].theater.persistent,true);
  for(const index of [0,2,4,5,7])assert.throws(()=>rosterEdit(fleet,{...action,section:ships[index].section},mission,roster),/eligible/);
  assert.throws(()=>rosterEdit(fleet,action,mission,roster+" "),/changed/);
  assert.throws(()=>rosterEdit(fleet,{...action,pool:"Mission"},mission,roster),/eligible/);
  assert.throws(()=>persistenceEdits(fleet,{...action,mode:"persist",loss:"Lost",createLoss:true,pin:false,later:[]},new Map()),/OPFOR/);
  const sub=rosterEdit(fleet,{...action,section:ships[5].section,pool:"SubmarinesPersistent_Red"},mission,roster);
  assert.match(sub,/\[SubmarinesPersistent_Red\]\nss=Default/);
  const imported=unitEdits(fleet,{from:1,section:ground[0].section,to:2,mode:"fixed",point:{lat:3,lon:4}},mission,second);
  assert.match(imported.target,/NumberOfTaskforce2LandUnits=1/);
  assert.match(imported.target,/\[Taskforce2LandUnit1\]\r\nType=base/);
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
  const fleet=campaignUnits(config,docs,[...docs].map(([file,doc])=>({file,uri:file,...variableUses(doc)})));
  assert.equal(fleet.taskForceMode,true);
  const [one,two,three]=fleet.missions;
  assert.deepEqual(one.ships.map(s=>s.managed),["Deployment anchor","Deployment anchor",undefined,"Campaign fleet",undefined]);
  assert.equal(one.ships[0].links[0].loss,false);
  assert.deepEqual(one.importSides.Vessel,["Taskforce1"]);
  assert.equal(two.ships[0].links[0].loss,true);
  assert.equal(two.ships[1].managed,"Replacement slot");
  assert.ok(three.ships.every(s=>!s.managed));
  assert.throws(()=>unitEdits(fleet,change,template,template),/campaign manages/);
  assert.throws(()=>persistenceEdits(fleet,{mode:"persist",from:1,section:"Taskforce2Vessel3",
    later:[{id:2,section:"Taskforce2Vessel2"}],loss:"Lost",createLoss:true,pin:true},new Map()),/campaign manages/);
  const [plane,helo]=one.aircraft;
  assert.equal(plane.hull.id,"fighter,Squadron2");
  assert.equal(plane.flight.loadout,"CAP");
  assert.equal(plane.flight.base,"West");
  assert.equal(plane.links[0].name,"Ready");
  assert.equal(helo.flight.home,"Taskforce2Vessel3");
  assert.throws(()=>unitEdits(fleet,{...change,section:plane.section},template,template),/eligible/);
});

test("import a flight, assign a squadron and track one aircraft without gating its wingman",()=>{
  const aircraft="Taskforce2Aircraft1",helo="Taskforce2Helicopter1";
  const flight=`[Mission]
PlayerTaskforce=Taskforce2
NumberOfTaskforce2Aircraft=1
NumberOfTaskforce2Helicopters=1
[Taskforce2Aircraft1]
Type=fighter
SquadronReference=Squadron2
LoadoutVariant=CAP
GeoPosition=50,2,8000
CampaignAirbase=West
HomeBase=Taskforce2LandUnit1
[Taskforce2Helicopter1]
Type=helo
SquadronReference=Squadron3
GeoPosition=50,2,60`;
  const roster="[AircraftReusable_West]\nfighter=Squadron2,12|Squadron3,4\n[HelicoptersReusable_West]\nhelo=Squadron3,2";
  const scan=(one:string,two:string,three=flight)=>{
    const docs=new Map([["one.ini",parse(one)],["two.ini",parse(two)],["three.ini",parse(three)],["roster.ini",parse(roster)]]);
    return campaignUnits(campaign,docs,[...docs].map(([file,doc])=>({file,uri:file,...variableUses(doc)})),
      [{name:"fighter",kinds:["aircraft"],loadouts:["CAP","Strike"]}]);
  };
  const fleet=scan(flight,flight),base={...change,section:aircraft,loss:"FalconLost",allowed:["fighter,Squadron3"]};
  assert.deepEqual(fleet.pools[0].hulls.map(h=>[h.id,h.count]),[["fighter,Squadron2",12],["fighter,Squadron3",4]]);
  const {source,target,section}=unitEdits(fleet,base,flight,flight);
  assert.equal(section,"Taskforce2Aircraft2");
  assert.match(source,/Condition_Destroyed_Units=Taskforce2Aircraft1/);
  assert.match(target,/NumberOfTaskforce2Aircraft=2/);
  const added=target.split("[Taskforce2Aircraft2]")[1];
  assert.match(added,/DynamicGenerationAllowedTypes=fighter,Squadron3\s/);
  assert.match(added,/GeoPosition=[^\n]+,8000/);
  assert.match(added,/SpawnByVariableAND=FalconLost,IsFalse/);
  assert.doesNotMatch(added,/HomeBase|CampaignAirbase|VariantReference/);
  const pinned=unitEdits(scan(source,target),{from:2,section,mode:"fixed",hull:"fighter,Squadron3",loadout:"Strike"},target).target;
  assert.match(pinned,/SquadronReference=Squadron3/);
  assert.match(pinned,/LoadoutVariant=Strike/);
  assert.doesNotMatch(pinned,/DynamicGenerationAllowedTypes|VariantReference/);
  const edits=persistenceEdits(scan(source,pinned),{mode:"persist",from:2,section,loss:"FalconLost",createLoss:false,pin:true,
    later:[{id:3,section:aircraft}]},new Map([["two.ini",pinned],["three.ini",flight]]));
  assert.equal(edits.size,1);
  assert.match(edits.get("three.ini"),/SpawnByVariableAND=FalconLost,IsFalse/);
  assert.equal((pinned.match(/SpawnByVariableAND/g)??[]).length,1);
  const rotary=unitEdits(fleet,{...base,section:helo,allowed:["helo,Squadron3"],altitude:250},flight,flight).target;
  assert.match(rotary,/NumberOfTaskforce2Helicopters=2/);
  assert.match(rotary,/\[Taskforce2Helicopter2\][^[]*GeoPosition=[^\n]+,250/);
  assert.throws(()=>unitEdits(fleet,{...base,section:helo},flight,flight),/eligible/);
  assert.throws(()=>unitEdits(fleet,{from:1,section:aircraft,mode:"fixed",loadout:"Bogus"},flight),/loadout/);
});

test("reject stale missions, unrelated variables, backward imports and invalid pool members",()=>{
  const fleet=load();
  assert.throws(()=>unitEdits(fleet,change,first+" ",second),/changed/);
  assert.throws(()=>unitEdits(fleet,change,first,second+" "),/changed/);
  assert.throws(()=>unitEdits(fleet,{...change,loss:"Success",createLoss:false},first,second),/no longer exists/);
  assert.throws(()=>unitEdits(fleet,{...change,to:1},first),/later/);
  assert.throws(()=>unitEdits(fleet,{...change,allowed:["sub,Variant1"]},first,second),/eligible/);
});
