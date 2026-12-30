import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {editScenario,find,get,route,starter} from "../src/scenario";
import {coursePreview} from "../src/scenario-drawing";
import {measure,rad} from "../src/scenario-placement";
import {missionArea,suggestions} from "../src/scenario-passages";
import {shipping} from "../src/scenario-shipping";
import {trafficSamples,editTraffic,trafficBatches,trafficUnits,waterPlacement,type Recipe} from "../src/scenario-traffic";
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

test("port suggestions combine identical local crossings but keep one-way and separate return channels",()=>{
  const a={lat:0,lon:-2},b={lat:0,lon:2},c={lat:.1,lon:0};
  const lane={from:"A",to:"B",points:[a,b],reverse:[b,a],types:["cargo"]};
  const {routes}=suggestions({files:[],zones:[],routes:[
    lane,{...lane,to:"C",types:["tanker"]},{...lane,from:"D",to:"A",points:[b,a],reverse:[a,b]},
    {...lane,to:"E",reverse:[]},{...lane,to:"F",reverse:[b,c,a]}
  ]},area);
  assert.equal(routes.length,3);
  assert.deepEqual(routes[0].aliases,["A → B","A → C","D → A"]);
  assert.deepEqual(routes[0].types,["cargo","tanker"]);
});

test("grid starts and search tracks fit the oval, while course previews leave game orders intact",()=>{
  const center={lat:40,lon:-73};
  const recipe:Recipe={kind:"Spawn area",name:"Search",unitKind:"Vessel",side:"Neutral",speed:2,altitude:0,
    routes:[{points:[center],count:8,enabled:true,types:["ship"],seed:5,spread:20}],
    spawn:{shape:"Oval",heightNm:10,placement:"Grid",topHeight:0,topSpeed:2,course:0,endCourse:360,
      movement:"Spiral",randomVariant:false,repeats:true,chance:100,fuel:false}};
  const saved=trafficBatches(parse(editTraffic(mission,{recipe}))).get("t1").recipe;
  assert.equal(saved.spawn.placement,"Grid");
  const starts=[...trafficUnits(saved).values()].map(u=>u.point);
  assert.equal(new Set(starts.map(p=>JSON.stringify(p))).size,8);
  for(const movement of ["Spiral","Search pattern","Random turns","Hold course"] as const){
    recipe.spawn.movement=movement;
    const units=[...trafficUnits(recipe).values()];
    assert.deepEqual(units.map(u=>u.point),starts);
    for(const u of units){
      if(movement==="Random turns"||movement==="Hold course"){
        const turns=movement==="Random turns";
        assert.equal(coursePreview(u,movement,20,5).length,turns?4:1);
        assert.equal(u.fields.Waypoints,turns?"RandomTurns,4,-45/45,6.666667/20,current":undefined);
        continue;
      }
      const track=route(u.fields.Waypoints);
      assert.equal(track.length,movement==="Spiral"?24:12);
      for(const wp of track){
        const {bearing,range}=measure(center,wp.point);
        assert.ok(Math.hypot(range*Math.sin(bearing*rad)/10,range*Math.cos(bearing*rad)/5)<=1.0001);
      }
    }
  }
});

test("expanding squares fit the grid and preserve an explicit leg count and spacing on update",()=>{
  const recipe:Recipe={kind:"Spawn area",name:"Grid",unitKind:"Vessel",side:"Neutral",speed:2,altitude:0,
    routes:[{points:[{lat:40,lon:-73}],count:20,enabled:true,types:["ship"],seed:5,spread:10}],
    spawn:{shape:"Square",placement:"Grid",topHeight:0,topSpeed:2,course:0,endCourse:0,
      movement:"Search pattern",randomVariant:false,repeats:true,chance:100,fuel:false}};
  const original=editTraffic(mission,{recipe});
  recipe.spawn.searchLegs=12;
  const fitted=editTraffic(original,{id:"t1",recipe});
  for(const u of trafficUnits(trafficBatches(parse(fitted)).get("t1").recipe).values()){
    const points=route(u.fields.Waypoints);
    assert.equal(points.length,12);
    // The shorter side of each cell is 2 NM. Six spacings cover 96% of it.
    assert.ok(Math.abs(measure(u.point,points[0].point).range-.32)<.001);
  }
  recipe.spawn.searchLegs=19;recipe.spawn.searchSpacingNm=.2;
  const changed=parse(editTraffic(fitted,{id:"t1",recipe}));
  const unit=find(changed,"NeutralVessel1"),path=route(get(unit,"Waypoints"));
  assert.equal(path.length,19);
  assert.ok(Math.abs(measure(path[0].point,path[1].point).range-.2)<.001);
  recipe.spawn.searchLegs=1.5;
  assert.throws(()=>trafficUnits(recipe),/search legs/);
});

test("weighted fishing preserves starting slots and keeps the mix through editing and water retries",()=>{
  const points=[{lat:0,lon:0},{lat:0,lon:.5},{lat:.5,lon:.5},{lat:.5,lon:0}];
  const recipe:Recipe={name:"Fleet",side:"Neutral",kind:"Fishing area",unitKind:"Vessel",speed:1,altitude:0,
    routes:[{enabled:true,points,count:10,types:["trawler","seiner"],seed:17,spread:0}]};
  const before=trafficUnits(recipe);
  recipe.fishingWeights={Loop:3,"Trawl passes":2,"Expanding square":1,Spiral:2,Stationary:2};
  const saved=trafficBatches(parse(editTraffic(mission,{recipe}))).get("t1").recipe;
  const next=trafficUnits(saved);
  const legs=(u:ReturnType<typeof before.get>)=>u.fields.Waypoints?.split("|").length??0;
  assert.deepEqual([...next.values()].map(legs).sort((a,b)=>a-b),[0,0,9,9,9,9,9,13,25,25]);
  for(const [key,u] of next){
    assert.deepEqual(u.point,before.get(key).point);assert.equal(u.type,before.get(key).type);
    if(!legs(u))assert.equal(u.fields.Telegraph,"0");
  }
  assert.deepEqual([...trafficUnits({...saved,retries:{r0m1:1}}).values()].map(legs),[...next.values()].map(legs));
  assert.throws(()=>trafficUnits({...saved,fishingWeights:{}}),/positive fishing weight/);
});

test("airport suggestions stay out of port lanes and preserve route-specific loops and aircraft heights",()=>{
  const net=shipping([file("airports.ini","[AAA]\nLocation=0,-2\nDestinations={BBB,1,civ_}\n[BBB]\nLocation=0,2")]);
  assert.equal(net.routes.length,0);
  const [flight]=suggestions({...net,routes:net.corridors},area).routes;
  assert.equal(flight.from,"AAA");assert.ok(flight.points.every(area.contains));
  const lane={points:flight.points,enabled:true,seed:20,types:["civ_air"],count:4,spread:0};
  const recipe:Recipe={name:"Flights",side:"Neutral",kind:"Air corridor",unitKind:"Aircraft",altitude:5000,maxAltitude:18000,speed:3,
    routes:[{...lane,loop:true,direction:"Forward"},{...lane,loop:false}]};
  const generated=trafficUnits(trafficBatches(parse(editTraffic(mission,{recipe}))).get("t1").recipe);
  assert.equal(generated.size,8);
  assert.ok(new Set([...generated.values()].map(u=>u.height)).size>1);
  for(const [key,u] of generated){
    assert.ok(+u.height>=5000&&+u.height<=18000);
    assert.equal(u.fields.Waypoints.endsWith("|Loop"),key.startsWith("r0"));
  }
});

test("terrain checks cover distant legs, bends and starts within a fleet-wide budget",()=>{
  const path=[{lat:0,lon:179.99},{lat:0,lon:-178},{lat:0,lon:-177.99}];
  const samples=trafficSamples(path,8);
  assert.deepEqual(samples.slice(0,3),path);
  assert.equal(samples.length,8);
  assert.ok(samples.slice(3).every(p=>p.lon< -178&&p.lon> -180));
  assert.deepEqual(trafficSamples([path[0]],8),[path[0]]);
  assert.equal(trafficSamples(Array(100).fill(path).flat(),8).length,8);
});

test("circular traffic closes directly, repeats independently and retains the surviving route",()=>{
  const points=[{lat:0,lon:0},{lat:0,lon:1},{lat:1,lon:1}];
  const lane={points,enabled:true,seed:17,count:1,types:["a"],spread:0,circular:true,fromStart:true};
  const recipe:Recipe={kind:"Trade route",side:"Neutral",unitKind:"Vessel",name:"Circuit",speed:2,altitude:0,
    routes:[{...lane,loop:false},{...lane,types:["b"],loop:true}]};
  const text=editTraffic(mission,{recipe});
  const batch=trafficBatches(parse(text)).get("t1");
  const units=trafficUnits(batch.recipe);
  for(const [key,u] of units){
    const path=route(u.fields.Waypoints).flatMap(w=>w.point?[w.point]:[]);
    assert.deepEqual(path.map(p=>[p.lat,p.lon]),[[0,1],[1,1],[0,0]]);
    assert.equal(u.fields.Waypoints.endsWith("|Loop"),key==="r1m0");
  }
  const protectedText=text+"\n[Trigger1]\nAction_Units=NeutralVessel2\n";
  const edited=editTraffic(protectedText,{id:"t1",recipe:{...recipe,routes:recipe.routes.slice(1)},previousRoutes:[1]});
  assert.match(edited,/Action_Units=NeutralVessel1/);
  assert.equal(get(find(parse(edited),"NeutralVessel1"),"Type"),"b");
  assert.throws(()=>editTraffic(edited,{id:"t1",remove:true}),/edits or references/);
  const removed=editTraffic(text,{id:"t1",remove:true});
  assert.doesNotMatch(removed,/traffic-v1|traffic-unit|\[NeutralVessel/);
});

test("moving a saved traffic group carries its references and compacts the old side",()=>{
  const lane={points:[{lat:0,lon:0},{lat:0,lon:1}],enabled:true,seed:17,count:2,types:["ship"],spread:0,loop:true};
  const recipe:Recipe={kind:"Trade route",side:"Neutral",unitKind:"Vessel",name:"Passage",speed:2,altitude:0,routes:[lane]};
  const placed=editTraffic(editTraffic(mission,{recipe}),{recipe:{...recipe,name:"Other"}});
  const linked=placed+"\n[Trigger1]\nAction_Units=NeutralVessel1,NeutralVessel3\n";
  const move={id:"t1",recipe:{...recipe,side:"Taskforce1"}};
  assert.throws(()=>editTraffic(linked.replace("[Mission]","[Mission]\nNeutral_Formation1=NeutralVessel1,NeutralVessel2|LineAhead"),move),/Review references/);
  const moved=editTraffic(linked,move);
  const doc=parse(moved);
  assert.equal(get(find(doc,"Trigger1"),"Action_Units"),"Taskforce1Vessel1,NeutralVessel1");
  assert.equal(get(find(doc,"Mission"),"NumberOfNeutralVessels"),"2");
  assert.equal(trafficBatches(doc).get("t2").members.get("r0m0").section,"NeutralVessel1");
  const air:Recipe={...recipe,unitKind:"Aircraft",kind:"Air corridor",altitude:9000,routes:[{...lane,types:["plane"]}]};
  const converted=parse(editTraffic(moved,{id:"t1",recipe:air}));
  assert.equal(get(find(converted,"Mission"),"NumberOfTaskforce1Vessels"),undefined);
  assert.equal(get(find(converted,"Mission"),"NumberOfNeutralAircraft"),"2");
  assert.equal(get(find(converted,"Trigger1"),"Action_Units"),"NeutralAircraft1,NeutralVessel1");
  const unit=find(converted,"NeutralAircraft1");
  assert.equal(get(unit,"SquadronReference"),"Squadron1");
  assert.equal(get(unit,"VariantReference"),undefined);
  assert.equal(get(unit,"Type"),"plane");
  assert.equal(trafficBatches(converted).get("t1").recipe.kind,"Air corridor");
});

test("retry only grounded traffic and reproduce the corrected positions after reopening",async()=>{
  const lane={points:[{lat:0,lon:0},{lat:0,lon:1}],enabled:true,seed:37,types:["civ_a","civ_b"],count:3,spread:0};
  const recipe:Recipe={name:"Crossing",kind:"Trade route",side:"Neutral",unitKind:"Vessel",speed:2,altitude:0,routes:[lane]};
  const initial=trafficUnits(recipe);
  const {retries}=await waterPlacement(recipe,async ps=>ps.length===3?[-20,10,-20]:[-20]);
  assert.deepEqual(retries,{r0m1:1});
  const placed=editTraffic(mission,{recipe:{...recipe,retries}});
  const saved=trafficBatches(parse(placed)).get("t1").recipe,after=trafficUnits(saved);
  assert.deepEqual(after.get("r0m2"),initial.get("r0m2"));
  assert.notDeepEqual(after.get("r0m1").point,initial.get("r0m1").point);
  assert.equal(after.get("r0m1").type,initial.get("r0m1").type);
  assert.equal(editTraffic(placed,{id:"t1",recipe:saved}),placed);
  await assert.rejects(waterPlacement(recipe,async ps=>ps.map(()=>10)),/No clear water/);
});

test("fishing and whale circuits check the whole loop for dry waypoints",async()=>{
  const lane={points:[{lat:0,lon:0},{lat:1,lon:0},{lat:0,lon:1}],count:1,enabled:true,seed:37,types:["demo"],spread:0};
  for(const kind of ["Fishing area","Biological area"]){
    const recipe:Recipe={name:"Banks",kind,side:"Neutral",unitKind:kind==="Fishing area"?"Vessel":"Biologic",speed:2,altitude:0,routes:[lane]};
    let calls=0;
    const {retries}=await waterPlacement(recipe,async points=>{
      assert.equal(points.length,9);
      return points.map((_,i)=>i===5&&calls++===0?1:-10);
    });
    assert.equal(retries.r0m0,1);
    assert.ok(trafficUnits({...recipe,retries}).get("r0m0").fields.Waypoints.endsWith("|Loop"));
  }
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
  assert.deepEqual(saved.recipe,{...recipe,loopVersion:2});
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
