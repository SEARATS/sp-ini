import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {editScenario,find,get,starter} from "../src/scenario";
import {missionArea,suggestions} from "../src/scenario-passages";
import {shipping} from "../src/scenario-shipping";
import {editTraffic,trafficBatches,trafficUnits,type Recipe} from "../src/scenario-traffic";
import {aisReader} from "../src/scenario-ais";
import {matchHull} from "../src/scenario-hulls";

const mission=starter.replace("=-54","=0").replace("=-36.6","=0");
const area=missionArea(parse(mission),{lat:0,lon:0});
const file=(target:string,text:string)=>({target,uri:target,doc:parse(text)});
test("suggest a crossing with both ports outside, preserve a separate return channel and clip a fishing zone",()=>{
  const net=shipping([
    file("ports.ini","[A]\nLocation=0,-2\nDestinations={B,1,civ_ms_}\n[B]\nLocation=0,2\n[C]\nLocation=0,0\n"),
    file("sea_points.ini","[North]\nLocation=.2,0\n"),
    file("sea_links.ini","[out]\nStartPoint=A\nEndPoint=B\nBidirectional=False\n"+
      "[back]\nStartPoint=B\nEndPoint=North\nBidirectional=False\n[in]\nStartPoint=North\nEndPoint=A\nBidirectional=False"),
    file("patrol_areas.ini","[Banks]\nRole=Fishing\nPoint1=-2,0\nPoint2=2,0\nPoint3=0,2\nLinkedSpawns={A,1,civ_fv_}")
  ]);
  const {routes,zones}=suggestions(net,area);
  assert.equal(routes.length,1);
  assert.equal(routes[0].points.length,2);
  assert.equal(routes[0].reverse.length,3);
  assert.deepEqual(routes[0].types,["civ_ms_"]);
  assert.deepEqual(zones[0].types,["civ_fv_"]);
  assert.ok([...routes[0].points,...routes[0].reverse,...zones[0].points].every(area.contains));
  const directed=shipping([file("ports.ini","[A]\nLocation=0,-2\n[B]\nLocation=0,2"),
    file("sea_links.ini","[one]\nStartPoint=A\nEndPoint=B\nBidirectional=False")]);
  assert.deepEqual(suggestions(directed,area).routes[0].reverse,[]);
});

test("multi-route generation survives reload, respects manual edits, renumbers safely and detaches",()=>{
  const points=[{lat:0,lon:-.5},{lat:0,lon:.5}];
  const lane={points,count:3,enabled:true,seed:37,types:["civ_a"],spread:0};
  const recipe:Recipe={name:"Crossing",kind:"Trade route",side:"Neutral",unitKind:"Vessel",speed:2,altitude:0,
    routes:[{...lane,direction:"Forward"},{...lane,seed:12,spread:1,direction:"Both",types:["civ_b"]}],
    fishing:{name:"Banks",points:[...points,{lat:.5,lon:0}],types:["civ_f"],count:2}};
  const initial=trafficUnits(recipe);
  assert.equal(initial.size,8);
  assert.ok(!initial.get("r0m0").fields.Waypoints.includes("Loop"));
  assert.ok(initial.get("r1m0").fields.Waypoints.endsWith("|Loop"));
  assert.ok(Math.abs(initial.get("r1m0").point.lat)<.017);
  const text=editTraffic(mission.replaceAll("\n","\r\n"),{recipe});
  assert.ok(!/(?<!\r)\n/.test(text));
  const saved=trafficBatches(parse(text)).get("t1");
  assert.deepEqual(saved.recipe,recipe);
  assert.equal(saved.members.size,8);
  const edit={id:"t1",recipe:saved.recipe};
  edit.recipe.routes[0].enabled=false;
  assert.throws(()=>editTraffic(text+"\r\n[Trigger1]\r\nAction_Units=NeutralVessel1,NeutralVessel7\r\n",edit),/references/);
  const manual=editScenario(text,[{section:"NeutralVessel4",key:"Heading",value:"16"}]);
  const less=editTraffic(manual,edit),batch=trafficBatches(parse(less)).get("t1");
  assert.equal(batch.members.get("r1m0").section,"NeutralVessel1");
  assert.equal(get(find(parse(less),"NeutralVessel1"),"Heading"),"16");
  assert.equal(batch.members.size,5);
  assert.ok(!batch.recipe.routes[0].enabled);
  assert.deepEqual(trafficUnits(batch.recipe).get("f1"),initial.get("f1"));
  batch.recipe.routes[1].direction="Reverse";
  assert.throws(()=>editTraffic(less,{id:"t1",recipe:batch.recipe}),/manually/);
  const detached=editTraffic(less,{id:"t1"});
  assert.ok(!detached.includes("@sp-ini:"));
  assert.equal(get(find(parse(detached),"Mission"),"NumberOfNeutralVessels"),"5");
});

test("AIS matches civilian role before size, splits reporting gaps, prefers observed passages and retains their start",()=>{
  const reader=aisReader(area),feed=reader.file();
  const report=(minute:number,lon:number,status=0)=>'123456789,2025-01-01T'+(minute>=60?"03":"00")+":"+String(minute%60).padStart(2,"0")+':00,0,'+lon+',80,"Tanker, A",182,26,'+status;
  const csv=["MMSI,BaseDateTime,LAT,LON,VesselType,VesselName,Length,Width,Status",
    report(0,-.3,5),report(2,-.29),report(5,-.28),report(12,-.25),report(16,-.24,5),report(62,.6),report(67,.65)].join("\n")+"\n";
  feed(csv.slice(0,93));feed(csv.slice(93));
  const [track]=reader.finish();
  assert.equal(track.name,"Tanker, A");
  assert.equal(track.complete,true);
  assert.deepEqual(track.points,[{lat:0,lon:-.29},{lat:0,lon:-.25}]);
  const hull=(name:string,category:string,length:number)=>({name,kinds:["vessel"],category,length,beam:26});
  const best=matchHull(track,[hull("civ_big","Tanker",349),hull("civ_a","Container Ship",182),
    hull("civ_small","Tanker",179),hull("navy","Tanker",182)]);
  assert.equal(best.name,"civ_small");
  const units=trafficUnits({name:"AIS",kind:"Trade route",unitKind:"Vessel",side:"Neutral",altitude:0,speed:2,
    routes:[{points:track.points,enabled:true,count:1,types:[best.name],fromStart:true,direction:"Forward",spread:0,seed:7}]});
  assert.ok(Math.abs(units.get("r0m0").point.lon+.29)<1e-7);
});

test("shrinking a fishing region reserves linked ships, reuses the closest hull and keeps the new slots on reload",()=>{
  const points=[{lat:0,lon:0},{lat:.3,lon:0},{lat:0,lon:.3}];
  const lane={points,count:5,enabled:true,seed:17,types:["civ_a","civ_b","civ_c"],spread:0};
  const recipe:Recipe={name:"Trawlers",kind:"Fishing area",side:"Neutral",unitKind:"Vessel",speed:2,altitude:0,routes:[lane]};
  const placed=editTraffic(mission,{recipe});
  const before=parse(placed),last=find(before,"NeutralVessel5");
  const linked=placed+"\n[Trigger1]\nCondition_Type=UnitDetected\nCondition_Units=NeutralVessel5\n"+
    "Action_Units=NeutralVessel2,NeutralVessel5\nAction_SetEnabledStatus=True\n";
  lane.count=1;
  assert.throws(()=>editTraffic(linked,{id:"t1",recipe}),/references/);
  lane.count=3;
  const reduced=editTraffic(linked,{id:"t1",recipe}),doc=parse(reduced);
  // Ships 2 and 5 are required. The surviving free ship is one already at
  // a requested point, and no reference can silently change its target.
  const trigger=find(doc,"Trigger1");
  assert.equal(get(trigger,"Condition_Units"),"NeutralVessel3");
  assert.ok(get(trigger,"Action_Units").endsWith(",NeutralVessel3"));
  assert.equal(get(find(doc,"NeutralVessel3"),"Type"),get(last,"Type"));
  const batch=trafficBatches(doc).get("t1");
  assert.equal(batch.members.size,3);
  const targets=trafficUnits(batch.recipe);
  for(const [key,m] of batch.members)assert.equal(get(find(doc,m.section),"Type"),targets.get(key).type);
  assert.equal(editTraffic(reduced,{id:"t1",recipe:batch.recipe}),reduced);
  lane.count=6;
  const expanded=parse(editTraffic(reduced,{id:"t1",recipe}));
  assert.equal(trafficBatches(expanded).get("t1").members.size,6);
  assert.equal(get(find(expanded,"Trigger1"),"Condition_Units"),"NeutralVessel3");
});
