import {logicLayout,nodeWidth,nodeHeight,routeWires} from "../src/logic-layout";
import {scenarioDocument} from "../src/scenario-content";
import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {scenarioDraftChanges,editScenario,find,get,route,starter} from "../src/scenario";
import {stationLayout,deploy,destination,formations,importGroups,moveUnits,spawnBatch,type Fleet} from "../src/scenario-placement";
import {generateTraffic,playable,graphic,preservePositions,suggestedArea} from "../src/scenario-drawing";
import {missionPresets,uniquePresets} from "../src/scenario-presets";
import {editWithCourse} from "../src/scenario-operations";
import {scenarioBounds} from "../src/scenario-bounds";
import {deletionPlan} from "../src/scenario-remove";
import {activation,edges,linkEdit,timeline} from "../src/scenario-logic";
import {readyTasks,readyChanges} from "../src/scenario-equipment";

const center={lat:12,lon:179.9};
test("resetting scenario properties removes only edited defaults and keeps explicit fog overrides",()=>{
  const text=starter.replace("SeaState=3","SeaState=3\nWeather=Fog\nFogAmount=3");
  const env=find(parse(text),"Environment");
  const apply=(fields:Record<string,string>)=>editScenario(text,scenarioDraftChanges(env,new Map(Object.entries(fields))));
  const result=apply({SeaState:"4",FogAmount:"2",Time:"0,0",Date:"1970,1,1",LoadBackgroundData:"False"});
  assert.doesNotMatch(result,/^(SeaState|FogAmount|Time|Date|LoadBackgroundData)=/m);
  assert.match(result,/Weather=Fog/);
  assert.match(result,/WindDirection=N/);
  assert.match(apply({FogAmount:"0"}),/FogAmount=0/);
  assert.doesNotMatch(apply({Weather:"",FogAmount:"0"}),/^(Weather|FogAmount)=/m);
});

test("resizing bounds removes superseded coordinates but preserves anchored offsets",()=>{
  const text=starter+"\n[Taskforce1Vessel1]\nGeoPosition=10,12,0\nRelativePositionInNM=9,0,9\n"+
    "[Taskforce1Vessel2]\nRelativePositionInNM=2,0,1\nPositionRelativeTo=Taskforce1Vessel1\n";
  const result=editScenario(text,preservePositions(parse(text),{lat:-54,lon:-36.6}));
  assert.doesNotMatch(result,/RelativePositionInNM=9/);
  assert.match(result,/GeoPosition=10,12,0/);
  assert.match(result,/RelativePositionInNM=2,0,1/);
});
test("recenter legacy missions without moving stations, trigger positions, routes or spawn areas",()=>{
  const text=starter+"\n[Taskforce1Vessel1]\nRelativePositionInNM=0,0,0\nHeading=15\nRandomSpawnCenter=2,0,3\n"+
    "Waypoints=6,current,0/SetTelegraph,2|geo,0,1,0|Loop\n[Taskforce1Vessel2]\nPositionRelativeTo=Taskforce1Vessel1\nRelativePositionInNM=1,0,0\n"+
    "[Trigger1]\nCondition_Exit_PositionNM=0,0,0\n";
  const doc=parse(text),area=suggestedArea(doc);
  assert.ok(!scenarioBounds(doc));
  assert.deepEqual(preservePositions(doc,area.center),[]);
  const next={lat:-53,lon:-36.6};
  const updated=parse(editWithCourse(text,[...playable(next,area.edge,0,1),...preservePositions(doc,next)]));
  assert.ok(scenarioBounds(updated));
  const ship=find(updated,"Taskforce1Vessel1");
  assert.equal(get(ship,"GeoPosition"),"-54,-36.6,0");
  assert.equal(get(ship,"Heading"),"15");
  assert.match(get(ship,"Waypoints"),/^geo,-54,-36\.5\d*,current\/SetTelegraph,2\|geo,0,1,0\|Loop$/);
  assert.ok(Math.abs(+get(ship,"RandomSpawnCenter").split(",")[2]+57)<.01);
  assert.equal(get(find(updated,"Trigger1"),"Condition_Exit_PositionNM"),"geo,-54,-36.6,0");
  assert.equal(get(find(updated,"Taskforce1Vessel2"),"RelativePositionInNM"),"1,0,0");
});

test("mission library deduplicates authored flights and keeps inferred sites on their own side",()=>{
  const text=starter.replace("NumberOfTriggers=0","Taskforce1_Formation1=Taskforce1Aircraft1,Taskforce1Aircraft2|Flight|Vic|0.1|OverrideSpawnPositions")+
    ["Taskforce1Aircraft1","Taskforce1Aircraft2","Taskforce1LandUnit1","Taskforce1LandUnit2","Taskforce2LandUnit1"].map((id,i)=>
      "\n["+id+"]\nType="+["plane","plane","wp_sam_site_sa-3","radar","truck"][i]+"\nGeoPosition=-54,-36.6,0\nHeading="+i*10+"\n").join("");
  const doc=parse(text),presets=uniquePresets(["missions/a.ini","campaigns/b.ini"].flatMap(path=>missionPresets(doc,path)));
  assert.equal(presets.length,2);
  const site=presets.find(p=>p.inferred),flight=presets.find(p=>!p.inferred);
  assert.equal(flight.sources.length,2);
  assert.equal(flight.shape,"Vic");
  assert.equal(flight.spacing,.1);
  assert.deepEqual(site.units.map(u=>u.type),["wp_sam_site_sa-3","radar"]);
  assert.deepEqual(deploy(site,center,90,1,new Map()).map(u=>u.fields.Heading),["90","100"]);
});

test("the ground library resolves repeated centers and merges only equivalent site layouts",()=>{
  const env="[Environment]\nMapCenterLatitude=-18.45\nMapCenterLongitude=48.99\n";
  const preset=(n:number,x:number,system=3,spacing=1)=>{
    const text=env+env+"[Mission]\nTaskforce2_Formation1=Taskforce2LandUnit1,Taskforce2LandUnit2|Red SAM Site "+n+"|Loose|1.5\n"+
      "[Taskforce2LandUnit1]\nType=wp_sam_site_sa-"+system+"\nRelativePositionInNM=0,low,"+x+"\n"+
      "[Taskforce2LandUnit2]\nType=wp_p-18_radar\nRelativePositionInNM="+spacing+",low,"+x+"\n";
    return missionPresets(parse(text),"missions/"+n+".ini")[0];
  };
  const a=preset(1,-40),b=preset(3,-10);
  assert.ok(a.units[1].range>.9&&a.units[1].range<1);
  b.units.reverse();
  const sites=uniquePresets([a,b,preset(2,-10,2),preset(4,-10,3,2)]);
  assert.deepEqual(sites.map(g=>g.name),["SA-2 site","SA-3 site","SA-3 site"]);
  assert.deepEqual(sites[1].aliases,["Red SAM Site 1","Red SAM Site 3"]);
  assert.deepEqual(sites[1].sources,["missions/1.ini","missions/3.ini"]);
});

test("preview saved stations with a different leader and place the same ships grouped or independently",()=>{
  const fleet:Fleet={name:"Escort",shape:"Loose",units:stationLayout(["leader","port","starboard"].map(type=>({type})),"LineAbreast",2)};
  const [,port,starboard]=fleet.units;
  port.bearing=270;
  const pair=stationLayout([port,starboard],"Loose",2);
  assert.equal(pair[0].range,0);
  assert.equal(pair[1].range,6);
  assert.equal(stationLayout(fleet.units,"LineAstern",2)[1].bearing,180);
  const batch=deploy(fleet,center,0,2,new Map());
  assert.deepEqual(batch[1].point,destination(center,2,270));
  const place=(grouped:boolean)=>parse(editScenario(starter,spawnBatch(parse(starter),"Taskforce1",batch,
    grouped?{name:fleet.name,shape:fleet.shape,spacing:2}:undefined).changes));
  const grouped=place(true),independent=place(false),[formation]=formations(grouped);
  assert.equal(formation.shape,"Loose");
  assert.equal(formations(independent).length,0);
  for(const id of formation.ids)assert.equal(get(find(grouped,id),"GeoPosition"),get(find(independent,id),"GeoPosition"));
});

test("place a group, move its stations and preview renumbering with cross-section references",()=>{
  const [fleet]=importGroups("[Group1]\nName=Escort\nFictional=True\nShape=LineAstern\nNumberOfVessels=3\n"+
    "[Group1Vessel1]\nType=leader\n[Group1Vessel2]\nType=second\n[Group1Vessel3]\nType=third\n");
  assert.equal(fleet.fictional,true);
  const units=deploy(fleet,center,40,2,new Map());
  units[1].fields.StationPosition="0,-12,0";
  units[2].fields.StationPosition="rangebearing,4,220";
  const {ids,changes}=spawnBatch(parse(starter),"Taskforce1",units,{name:fleet.name,shape:fleet.shape,spacing:2});
  const [a,b,c]=ids;
  const text=editScenario(starter,changes),doc=parse(text);
  assert.deepEqual(formations(doc)[0].ids,ids);
  assert.equal(changes.filter(c=>c.key==="NumberOfTaskforce1Vessels").length,1);
  const moved=parse(editScenario(text,moveUnits(doc,new Map([[b,{...center,lon:-179.9}],[c,destination(center,6,90)]]),false,false)));
  const station=(id:string)=>get(find(moved,id),"StationPosition").split(",").map(Number);
  assert.ok(Math.abs(station(b)[0]-330.714)<.02);
  assert.equal(station(b)[1],-12);
  assert.ok(Math.abs(station(c)[1]-6)<.01);
  const linked=text+"\n[Trigger1]\nName="+b+"\nAction_Units="+b+","+c+"\n["+c+"_WeaponSystem1]\nLoadedAmmunitions=example,12\n";
  const plan=deletionPlan(linked,b);
  assert.deepEqual(plan.blocked,[]);
  const after=parse(plan.result);
  assert.equal(get(find(after,"Trigger1"),"Name"),b);
  assert.equal(get(find(after,"Trigger1"),"Action_Units"),b);
  assert.equal(get(find(after,b),"Type"),"third");
  assert.ok(find(after,b+"_WeaponSystem1"));
  assert.deepEqual(formations(after)[0].ids,[a,b]);
  assert.ok(deletionPlan(linked+"HomeBase="+b+"\n",b).blocked.length);
});

test("a seeded route crosses the date line and loops through both return points",()=>{
  const points=[center,{lat:13,lon:-179.9},{lat:14,lon:-179.5},{lat:15,lon:-179}];
  const options={kind:"Trade route",points,count:9,types:["civ_a","civ_b"],seed:28,spread:0,altitude:0,speed:3,unitKind:"Vessel"};
  const units=generateTraffic(options);
  assert.deepEqual(units,generateTraffic(options));
  for(const u of units){
    const path=route(u.fields.Waypoints).filter(w=>w.point).map(w=>w.point.lat).join(",");
    assert.ok("12,13,14,15,14,13,12,13,14,15,14,13".includes(path));
    assert.equal(path.split(",").length,6);
    assert.ok(Math.abs(u.point.lon)>178);
    assert.ok(u.fields.Waypoints.endsWith("|Loop"));
  }
  const bounds=scenarioBounds(parse(editScenario(starter,playable(center,100,30,1))));
  assert.ok(bounds.contains(center));
  assert.ok(!bounds.contains(points.at(-1)));
  const {section,changes}=graphic(parse(starter),"ThreatArrow",[center,destination(center,2,110)],"Arrow","Taskforce1","Blue");
  assert.ok(Math.abs(+get(find(scenarioDocument(editScenario(starter,changes)),section),"Bearing")-110)<.01);
});

test("adding a prerequisite keeps the original OR grouped and creates a separate activation rule",()=>{
  const text=starter.replace("NumberOfTriggers=0","NumberOfTriggers=2")+
    "[Taskforce1Vessel1]\nType=ship\n[Trigger1]\nName=Start\n[Trigger2]\nCondition_A_Type=Time\nCondition_A_Time=60\n"+
    "Condition_B_Type=OnMissionStart\nConditionsCompleted=<A> OR <B>\nAction_Units=Taskforce1Vessel1\n";
  const change=linkEdit(parse(text),{from:"Trigger1",to:"Trigger2",kind:"Completed"});
  assert.ok(Array.isArray(change));
  const linked=editScenario(text,change),doc=parse(linked);
  assert.equal(get(find(doc,"Trigger2"),"ConditionsCompleted"),"(<A> OR <B>) AND <AfterTrigger1>");
  assert.ok(timeline(doc).some(v=>v.seconds===60&&v.gated));
  const next=parse(editScenario(linked,activation(doc,["Taskforce1Vessel1"],false,"Trigger2")));
  assert.deepEqual(edges(next).map(e=>e.from),["Trigger1","Trigger2"]);
  assert.equal(get(find(next,"Trigger3"),"Action_SetEnabledStatus"),"False");
  assert.equal(get(find(next,"Trigger2"),"Action_SetEnabledStatus"),undefined);
});

test("ready tasks enforce the total but write individual counts and preserve extra fields",()=>{
  const text=starter+"[Taskforce2Vessel1]\nFlightDeck_ReadyUpTasks=2\nFlightDeck_ReadyUpTask1=jet,Default,CAP,2,600\nFlightDeck_ReadyUpTask2=jet,Squadron1,CAP,1,0\n";
  const unit=find(parse(text),"Taskforce2Vessel1"),tasks=readyTasks(unit),wing=[{type:"jet",squadron:"Squadron1",count:3}];
  const patch=()=>readyChanges(unit,tasks,wing,new Map());
  assert.deepEqual(readyTasks(find(parse(editScenario(text,patch())),unit.name)),tasks);
  tasks[1].count++;
  assert.throws(patch,/require 4/);
});

test("a long diagonal bends around a middle card with one curve when clear",()=>{
  const positions=new Map([[28,{x:0,y:0}],[30,{x:0,y:160}],[31,{x:292,y:0}],[29,{x:584,y:0}]]);
  const edges=[{from:28,to:29},{from:30,to:29},{from:30,to:31},{from:31,to:29}];
  const {paths}=routeWires(positions,edges);
  assert.match(paths[0],/ H/); // A straight line would hit 31.
  assert.equal(paths[1].match(/C/g)?.length,1);
  assert.doesNotMatch(paths[1],/ H/);
});

test("logic layout separates unrelated chains and routes skips and cycles around cards",()=>{
  // Two interleaved chains, a shortcut, a return link and an island.
  const nodes=[[],[],[1,5],[2],[1,3],[4],[]].map((parents,i)=>({id:i+1,required:parents,parents}));
  const plan=logicLayout(nodes);
  assert.deepEqual(plan,logicLayout(nodes));
  const {positions,component,edges}=plan;
  assert.equal(component.get(1),component.get(5));
  assert.notEqual(component.get(1),component.get(2));
  assert.equal(positions.get(2).y,positions.get(6).y);
  assert.equal(edges.filter(e=>e.cycle).length,1);
  const {lanes}=routeWires(positions,edges);
  assert.equal(lanes.length,2);
  assert.notEqual(lanes[0].y,lanes[1].y);
  for(const {left,right,y} of lanes)for(const p of positions.values()){
    assert.ok(p.x>=right||p.x+nodeWidth<=left||p.y>y||p.y+nodeHeight<y);
  }
  const saved={7:positions.get(3)};
  const moved=logicLayout(nodes,saved).positions;
  assert.deepEqual(moved.get(7),saved[7]);
  for(const map of [positions,moved])for(const [i,p] of map)for(const [j,q] of map){
    if(i<j)assert.ok(Math.abs(p.x-q.x)>=nodeWidth||Math.abs(p.y-q.y)>=nodeHeight);
  }
});
