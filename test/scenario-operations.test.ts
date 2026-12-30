import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {starter,find,get} from "../src/scenario";
import {formations,transferMembers} from "../src/scenario-placement";
import {timeline,savedLayout,messageReferences,scenarioMessages,parseMessage} from "../src/scenario-logic";
import {countFixes,editWithCourse,missionIssues} from "../src/scenario-operations";
import {triggerPlan} from "../src/scenario-triggers";
import {editTraffic,trafficBatches,type Recipe} from "../src/scenario-traffic";
import {TextDocument} from "vscode-languageserver-textdocument";
import {Catalog} from "../src/catalog";
import {diagnostics} from "../src/features";
import {diagnosticFixes} from "../src/diagnostic-fixes";
import {Materials} from "../src/materials";
import {equipment,launchWings} from "../src/scenario-systems";

test("message hierarchy combines languages and resolves custom trigger keys without listing unrelated text",()=>{
  const text=starter+"\n[Language_de]\nBrief=Auftrag\nExtra=From=HQ\\nBody=Text\nMapSymbol_2=A|B|C\n"+
    "[Trigger1]\nAction_Taskforce1_Message=BRIEF\nAction_Taskforce2_Message=Pending\nAction_Taskforce1_VoiceMessage=Sound\n";
  const doc=parse(text.replace("Description=","Description=Summary\nBrief=Orders\nMessage1=Unattached\nIntelligenceItem1=Report"));
  assert.deepEqual(scenarioMessages(doc).keys,["Brief","Message1","Extra","Pending"]);
  assert.deepEqual(messageReferences(doc,"Brief").map(s=>s.name),["Trigger1"]);
  const classic=parseMessage("<size=40>Heading</size>|<color={*}ffc68c>Orders</color>|Ready");
  assert.equal(classic.get("body"),"<color={*}ffc68c>Orders</color>");
  assert.equal(classic.get("buttontext"),"Ready");
  const styled=parseMessage("Results|Port secured|OK,Aye|Notification|Outro");
  assert.equal(styled.get("buttontext"),"OK");
  assert.equal(styled.get("popupstyle"),"Notification");
  assert.equal(styled.get("messagerole"),"Outro");
  assert.equal(parseMessage("PopupStyle=Intro\nHeader=Orders\nBody=Depart").get("header"),"Orders");
  const naval=parseMessage("From=HQ\nTo=Escort\nInfo=Team A\nTeam B\nBody=Ready = yes\nContinue\nButtonText=OK\nPopupStyle=NavalMessage");
  assert.equal(naval.get("info"),"Team A\nTeam B");
  assert.equal(naval.get("body"),"Ready = yes\nContinue");
});

test("nominal ranges retain each weapon and convert projectile metres to nautical miles",async()=>{
  const catalog=new Catalog(),docs=new Map<string,ReturnType<typeof parse>>();
  const add=(rel:string,text:string)=>{
    const uri="file:///mod/"+rel,data=parse(text);
    docs.set(uri,data);catalog.add({uri,rel,source:"Workspace"},data);
  };
  add("vessels/escort.ini","[General]\nUnitType=Vessel\n[WeaponSystems]\nNumberOfWeaponSystems=3\n"+
    "[WeaponSystem1]\nAmmunition=fast\n[WeaponSystem2]\nAmmunition=slow\n[WeaponSystem3]\nAmmunition=gun");
  for(const [id,max] of [["fast",25],["slow",16]])add("ammunition/"+id+".ini",
    "[General]\nType=Missile\nTargetType=ASuW\n[Guidance]\nMinLaunchRange=4.3\nMaxLaunchRange="+max);
  add("ammunition/gun.ini","[General]\nType=Projectile\n[Physics]\nMaxRange=4000");
  const doc=parse(starter+"\n[Taskforce1Vessel1]\nType=escort");
  const eq=await equipment(doc,"Taskforce1Vessel1",catalog,new Materials(uri=>docs.get(uri)));
  assert.deepEqual(eq.rings.map(r=>[r.category,r.min,r.nm]),[
    ["Anti-surface",4.3,25],["Anti-surface",4.3,16],["Guns",undefined,4000/1852]]);
});

test("mission quick fixes use live section counts, station geometry and the launch platform's air group",async()=>{
  const catalog=new Catalog(),uri="file:///mod/missions/escort.ini";
  const base=parse("[General]\nUnitType=Vessel\n[AirGroup]\njet=Squadron1,3");
  const file={uri:"file:///mod/vessels/carrier.ini",rel:"vessels/carrier.ini",source:"Workspace"};
  catalog.add(file,base);
  const text=(starter.replace("NumberOfTriggers=0","NumberOfTriggers=3 # leave\nTaskforce1_Formation1=Taskforce1Vessel1,Taskforce1Vessel2|Screen|Loose")+
    "\n[Trigger1]\nAction_Units=Taskforce1Vessel2\nAction_SetEnabledStatus=True\n"+
    "[Taskforce1Vessel1]\nType=carrier\nHeading=0\nGeoPosition=0,0,0\nWaypoints=geo,0,2,0\n"+
    "[Taskforce1Vessel2]\nHeading=0\nGeoPosition=0,1,0\nStationPosition=RangeBearing,5,0\n"+
    "[CivilianRoute1]\nUnitType=Aircraft\nSpawnFrom=Taskforce1Vessel1\nAllowedUnits=jet,missing # note\n"+
    "[Taskforce2Aircraft2]\nHomeBase=Taskforce1Vessel1\n").replaceAll("\n","\r\n");
  const doc=parse(text),document=TextDocument.create(uri,"ini",7,text);
  const wings=await launchWings(doc,catalog,new Materials(path=>path===file.uri?base:undefined));
  const issues=diagnostics(doc,catalog,uri,undefined,catalog,undefined,wings);
  const actions=issues.flatMap(d=>diagnosticFixes(document,doc,catalog,d,false,wings));
  function apply(title:string){
    const action=actions.find(a=>a.title.startsWith(title));
    assert.ok(action,title);
    return TextDocument.applyEdits(document,action.edit.changes[uri]);
  }
  const fixed=apply("Set all scenario counts");
  assert.doesNotMatch(fixed,/LambertExtent/);
  assert.ok(issues.some(d=>d.code==="scenario-bounds"&&d.severity===2));
  assert.match(apply("Use suggested play area"),/LambertExtent=/);
  assert.match(fixed,/NumberOfTriggers=1 # leave\r\n/);
  assert.match(fixed,/NumberOfTaskforce1Vessels=2\r\n/);
  assert.match(fixed,/Taskforce1_NumberOfFormations=1\r\n/);
  assert.ok(issues.some(d=>d.code==="scenario-numbering"));
  assert.doesNotMatch(fixed,/NumberOfTaskforce2Aircraft/);
  assert.match(apply("Remove missing"),/AllowedUnits=jet # note/);
  assert.match(apply("Start disabled"),/Disabled=True/);
  assert.match(apply("Clear opposing"),/HomeBase=\r\n/);
  assert.equal(apply("Face all initial courses").match(/Heading=90/g)?.length,2);
  assert.match(apply("Match station"),/StationPosition=RangeBearing,60\.\d+,90/);
});

test("duplicate and delete a trigger without touching prose or binding a timer to its successor",()=>{
  const src=starter.replace("NumberOfTriggers=0","NumberOfTriggers=3")+
    "\n[Trigger1]\nName=Trigger3\nAction_EnableTriggers=Trigger2,Trigger3\nAction_MissionTimerSourceTrigger=Trigger3\n"+
    "[Trigger2]\nName=Temporary\n[Trigger3]\nName=Survives\nAction_ReactivateTriggers=Trigger3\n"+
    "[EditorLogicLayout]\nTrigger2=10,5\nTrigger3=20,5\n[Language_en2]\nTrigger3=Trigger2\n";
  const text=src.replaceAll("\n","\r\n");
  const copy=triggerPlan(text,{id:"Trigger3",duplicate:true});
  assert.equal(get(find(parse(copy.result),"Trigger4"),"Action_ReactivateTriggers"),"Trigger4");
  assert.throws(()=>triggerPlan(text,{id:"Trigger3"}),/last dependency/);
  const after=triggerPlan(text,{id:"Trigger2"}).result;
  assert.ok(after.includes("Name=Trigger3\r\nAction_EnableTriggers=Trigger2\r\nAction_MissionTimerSourceTrigger=Trigger2"));
  assert.ok(after.includes("[Trigger2]\r\nName=Survives"));
  assert.deepEqual(savedLayout(parse(after)),{2:{x:20,y:5}});
  assert.ok(after.includes("[EditorLogicLayout]\r\nTrigger2=20,5\r\n[Language_en2]\r\nTrigger3=Trigger2"));
});

test("synchronize only contiguous counts, check launch aircraft and update the whole formation's course",()=>{
  const text=starter.replace("[Mission]","[Mission]\nTaskforce1_Formation1=Taskforce1Vessel1,Taskforce1Vessel2|Screen|Loose\nNumberOfTriggers=4")+
    "\n[Taskforce1Vessel1]\nGeoPosition=0,0,0\nHeading=20\nCustomAirGroup=True\nplane=Squadron1,3\n"+
    "[Taskforce1Vessel2]\nGeoPosition=0,1,0\nHeading=0\n[Trigger2]\nName=Gap\n"+
    "[CivilianRoute1]\nUnitType=Aircraft\nStartTime=30\nSpawnInterval=20,40\nSpawnFrom=Taskforce1Vessel1\nAllowedUnits=plane,missing\n";
  const doc=parse(text),{fixes,gaps}=countFixes(doc);
  assert.ok(gaps.includes("Trigger"));
  assert.ok(fixes.some(c=>c.key==="NumberOfTaskforce1Vessels"&&c.value==="2"));
  assert.deepEqual(timeline(doc).map(e=>e.seconds),[30,50,90]);
  assert.ok(missionIssues(doc).some(i=>i.message.includes("missing")));
  const after=parse(editWithCourse(text,[{section:"Taskforce1Vessel1",key:"Waypoints",value:"geo,0,2,0"}]));
  for(const n of [1,2])assert.equal(get(find(after,"Taskforce1Vessel"+n),"Heading"),"90");
});

test("spawn circle settings survive a save and can be changed without losing the generated unit",()=>{
  const r:Recipe={kind:"Spawn circle",name:"Patrol",unitKind:"Aircraft",side:"Neutral",speed:2,altitude:3000,
    routes:[{points:[{lat:0,lon:0}],count:1,enabled:true,types:["plane"],seed:7,spread:5}],
    spawn:{topHeight:5000,topSpeed:3,course:20,endCourse:40,movement:"Hold course",randomVariant:true,repeats:false,chance:60,fuel:true}};
  const text=editTraffic(starter,{recipe:r}),doc=parse(text),s=find(doc,"NeutralAircraft1");
  assert.equal(get(s,"UnlimitedFuel"),"True");
  assert.equal(get(s,"SquadronReference"),"Random");
  assert.equal(get(s,"SpawnChance"),"0.6");
  assert.ok(+get(s,"Heading")>=20&&+get(s,"Heading")<=40);
  const recipe=trafficBatches(doc).get("t1").recipe;
  recipe.spawn.fuel=false;recipe.spawn.randomVariant=false;
  const next=find(parse(editTraffic(text,{id:"t1",recipe})),"NeutralAircraft1");
  assert.equal(get(next,"UnlimitedFuel"),undefined);
  assert.equal(get(next,"SquadronReference"),"Squadron1");
});

test("transfer a leader, compact a dissolved group and retain the destination's station metadata",()=>{
  const ids=[1,2,3,4,5].map(n=>"Taskforce1Vessel"+n);
  const text="[Mission]\nTaskforce1_NumberOfFormations=2\nTaskforce1_Formation1="+ids.slice(0,2).join(",")+"|Local|Patrol|Vic\n"+
    "Taskforce1_Formation2="+ids.slice(2).join(",")+"|Escort|Loose|1.5|Custom\n"+
    ids.map((id,i)=>"["+id+"]\nGeoPosition=0,"+i+",0\nStationPosition=rangebearing,3,5\n").join("");
  const doc=parse(text),dest="Taskforce1_Formation2";
  const plan=transferMembers(doc,[ids[0]],dest);
  const updated=parse(editWithCourse(text,plan.changes));
  assert.equal(get(find(updated,"Mission"),"Taskforce1_NumberOfFormations"),"1");
  assert.equal(formations(updated)[0].key.value,[...ids.slice(2),ids[0]].join(",")+"|Escort|Loose|1.5|Custom");
  assert.equal(get(find(updated,ids[1]),"StationPosition"),undefined);
  assert.match(get(find(updated,ids[0]),"StationPosition"),/^rangebearing,12\d\..*,270$/);
  assert.throws(()=>transferMembers(doc,[ids[3],"Taskforce2Vessel1"],dest),/one side/);
  const split=transferMembers(updated,[ids[3],ids[4]],"new","Screen");
  assert.deepEqual(formations(parse(editWithCourse(updated.lines.join("\n"),split.changes))).map(g=>g.ids),
    [[ids[2],ids[0]],[ids[3],ids[4]]]);
});
