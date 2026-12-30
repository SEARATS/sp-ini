import test from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {measure} from "../src/scenario-placement";
import {simulation,separation} from "../src/scenario-playback";
import {steering,telegraphKnots} from "../src/scenario-speeds";
import {triggerTree,triggerPlan,saveTriggerTree} from "../src/scenario-triggers";
import {attackTimer,commonWeapons,createAttack,flight,schedule,writeAttack,readAttack} from "../src/scenario-attacks";
import {starter,find,get,editScenario} from "../src/scenario";

const speeds=telegraphKnots(parse("[Physics]\nTelegraphVelocities=-5,0,3,6,12,23,28"),"vessel");
const catalog=new Map([["test",{name:"test",kinds:["vessel"],speeds}]]);
const vessel="[Taskforce1Vessel1]\nType=test\nGeoPosition=0,179.9,0\nHeading=90\nTelegraph=3\n";

test("playback compares active tracks across the date line and honors short activation windows",async()=>{
  const second="[Taskforce1Vessel2]\nType=test\nGeoPosition=0,-179.9,0\nHeading=270\nTelegraph=3\n";
  const compare=(extra="",signal=new AbortController().signal)=>{
    const sim=simulation(parse(starter+vessel+second+extra),catalog);
    return separation(sim.tracks.get("Taskforce1Vessel1"),sim.tracks.get("Taskforce1Vessel2"),7200,sim.cues,signal);
  };
  const pass=await compare();
  assert.ok(Math.abs(pass.closest.seconds-1800)<5);
  assert.ok(pass.closest.range<.005);
  assert.equal((await compare("Disabled=True")).closest,undefined);
  const brief=await compare("Disabled=True\n[Trigger1]\nCondition_Type=Time\nCondition_Time=31\nAction_Units=Taskforce1Vessel2\nAction_SetEnabledStatus=True\n"+
    "[Trigger2]\nCondition_Type=Time\nCondition_Time=33\nAction_Units=Taskforce1Vessel2\nAction_SetEnabledStatus=False\n");
  assert.equal(brief.closest.seconds,32);
  assert.equal(await compare("",AbortSignal.abort()),undefined);
});

test("route playback crosses the date line, executes speed orders, loops and rewinds without drift",()=>{
  const text=starter+vessel+"Waypoints=geo,0,-179.9,0¦SetTelegraph,2|geo,0,179.9,0/SetTelegraph,3|Loop\n";
  const tr=simulation(parse(text),catalog).tracks.get("Taskforce1Vessel1");
  const first=tr.at(0),leg=first.eta;
  const home=tr.at(leg*2);
  assert.equal(first.knots,12);
  assert.equal(home.knots,6);
  assert.ok(Math.abs(Math.abs(home.point.lon)-180)<1e-5);
  assert.ok(measure(tr.at(leg*302).point,home.point).range<1e-5);
  assert.deepEqual(tr.at(0),first);
  assert.deepEqual(tr.at(leg*2),home);
  const zero=simulation(parse(starter+vessel+"Waypoints=geo,0,179.9,0|Loop"),catalog);
  assert.equal(zero.tracks.get("Taskforce1Vessel1").at(86400).knots,0);
});

test("only unconditional timers activate and reroute a formation member from its current station",()=>{
  const src=starter.replace("[Mission]","[Mission]\nTaskforce1_Formation1=Taskforce1Vessel1,Taskforce1Vessel2|Screen|Loose\n")+
    vessel+"[Taskforce1Vessel2]\nType=test\nDisabled=True\nGeoPosition=0.01,179.9,0\nTelegraph=2\n"+
    "[Trigger1]\nCondition_Type=Time\nCondition_Time=60\nAction_Units=Taskforce1Vessel2\nAction_SetEnabledStatus=True\n"+
    "[Trigger2]\nCondition_Go_Type=Time\nCondition_Go_Time=600\nConditionsCompleted=<Go>\nAction_Units=Taskforce1Vessel2\nAction_UnitWaypoints=geo,1,179.93,0\nAction_UnitTelegraph=4\n"+
    "[Trigger3]\nCondition_Late_Type=Time\nCondition_Late_Time=700\nConditionsCompleted=<Late> AND <Detected>\nAction_Units=Taskforce1Vessel2\nAction_SetEnabledStatus=False\n";
  const doc=parse(src),before=doc.lines.join("\n");
  const {tracks,cues}=simulation(doc,catalog),wing=tracks.get("Taskforce1Vessel2");
  assert.equal(wing.at(59).enabled,false);
  assert.equal(wing.at(60).leader,"Taskforce1Vessel1");
  assert.ok(measure(wing.at(599).point,wing.at(600).point).range<.01);
  assert.equal(wing.at(710).knots,23);
  assert.equal(cues.at(-1).gated,true);
  assert.equal(wing.at(60).knots,0);
  assert.ok(wing.at(70).knots>0&&wing.at(70).knots<12);
  assert.equal(wing.at(70).leader,"Taskforce1Vessel1");
  assert.equal(doc.lines.join("\n"),before);
});

test("nominal speed tables use the physics section and accept both Mach and knot aircraft profiles",()=>{
  assert.deepEqual(telegraphKnots(parse("[Physics]\nMaxForwardVelocity=30\n[Other]\nMaxForwardVelocity=4"),"vessel"),[-6,0,6,12,18,24,30]);
  const jet=telegraphKnots(parse("[Performance]\nSpeedAndRange_Cruise=0.7,2000\nSpeedAndRange_Loiter=172,3000"),"aircraft");
  assert.equal(jet[3],172);
  assert.ok(jet[4]>460&&jet[4]<470);
});

test("line astern turns in sequence, respects the slowest ship and rewinds through the bend",()=>{
  const physics=parse("[Physics]\nMaxForwardVelocity=11\nRudderTurnRate=0.5\nRudderForce=0.15\nMaxAccelerationFactor=0.23");
  const tanker={name:"tanker",kinds:["vessel"],speeds:telegraphKnots(physics,"vessel"),steering:steering(physics)};
  const units=new Map([...catalog,["tanker",tanker] as const]);
  const text=starter.replace("[Mission]","[Mission]\nTaskforce1_Formation1=Taskforce1Vessel1,Taskforce1Vessel2|Convoy|LineAstern|1.5")+
    vessel+"Waypoints=geo,0,179.92,0|geo,1,179.92,0\n"+
    "[Taskforce1Vessel2]\nType=tanker\nGeoPosition=0,179.875,0\nHeading=90\nTelegraph=4\n";
  const tracks=simulation(parse(text),units).tracks;
  const lead=tracks.get("Taskforce1Vessel1"),tail=tracks.get("Taskforce1Vessel2");
  const bend=lead.at(0).eta;
  assert.equal(lead.at(0).knots,10);
  assert.ok(lead.at(bend+120).course<20);
  assert.ok(Math.abs(tail.at(bend+120).course-90)<1);
  const before=tail.at(bend+550);
  assert.ok(before.course>45&&before.course<90);
  let last=tail.at(0);
  for(let t=1;t<=1500;t++){
    const next=tail.at(t);
    assert.ok(measure(last.point,next.point).range*3600<=11.01);
    assert.ok(Math.abs((next.course-last.course+540)%360-180)<1);
    last=next;
  }
  assert.ok(last.course<10||last.course>350);
  assert.deepEqual(tail.at(bend+550),before);
});

test("manual trigger groups survive empty missions and losing their last trigger",()=>{
  const text=saveTriggerTree("[Mission]\nNumberOfTriggers=0\n",[{name:"Later",ids:[]}]);
  const empty=[{name:"Later",ids:[],arrival:undefined}];
  assert.deepEqual(triggerTree(parse(text)),empty);
  const one=saveTriggerTree("[Mission]\nNumberOfTriggers=1\n[Trigger1]\nName=Start\n",[{name:"Later",ids:["Trigger1"]}]);
  assert.deepEqual(triggerTree(parse(triggerPlan(one,{id:"Trigger1"}).result)),empty);
});

test("coordinate two gated missile orders across the date line and keep mission shutdown links",()=>{
  const text="[Mission]\nNumberOfTriggers=2\n"+vessel+
    "[Taskforce1Vessel2]\nType=test\nGeoPosition=0,179.8,0\nTelegraph=0\n"+
    "[Taskforce2Vessel1]\nType=test\nGeoPosition=0,-179.8,0\nHeading=0\nTelegraph=3\n"+
    "[Trigger1]\nCondition_Late_Type=Time\nCondition_Late_Time=100\nCondition_Contact_Type=UnitDetected\n"+
    "Condition_Contact_Units=Taskforce2Vessel1\nConditionsCompleted=<Late> AND <Contact>\n"+
    "Action_Units=Taskforce1Vessel1,Taskforce1Vessel2\nAction_TargetUnits=Taskforce2Vessel1\n"+
    "Action_AttackAmmunition=test\nAction_AttackSalvo=4\n[Trigger2]\nAction_DisableTriggers=Trigger1\n";
  const doc=parse(text),source=find(doc,"Trigger1"),sim=simulation(doc,catalog);
  const w={id:"test",title:"Test",knots:600,targets:["aaw","asuw"]};
  const eq={wing:[],stores:[],rings:[],munitions:[w]};
  const to="Taskforce2Vessel1",weapons=commonWeapons([eq,{...eq,munitions:[w,{...w,id:"other"}]}],[to]);
  assert.deepEqual(weapons,[w]);
  assert.deepEqual(commonWeapons([eq],["Taskforce2Submarine1"]),[]);
  const shots=["Taskforce1Vessel1","Taskforce1Vessel2"].map(id=>flight(sim.tracks,id,to,w,300,true));
  assert.equal(flight(sim.tracks,shots[0].from,to,w,1,true),undefined);
  assert.notEqual(shots[0].launch,shots[1].launch);
  const attackers=shots.map(o=>o.from);
  const planned=parse(editScenario(text,createAttack(doc,"Wave",attackers,[to],"test",2,shots)));
  assert.equal(get(find(planned,"Mission"),"NumberOfTriggers"),"4");
  assert.equal(get(find(planned,"Trigger1"),"Action_AttackSalvo"),"4");
  for(const [i,order] of shots.entries()){
    const t=find(planned,"Trigger"+(3+i));
    assert.equal(get(t,"Action_Units"),order.from);
    assert.equal(get(t,"Action_TargetUnits"),to);
    assert.equal(get(t,attackTimer(t)),String(order.launch));
  }
  const sameTime=parse(editScenario(text,createAttack(doc,"Wave",attackers,[to],"",2,[shots[0]])));
  assert.equal(get(find(sameTime,"Trigger3"),"Action_Units"),attackers.join(","));
  assert.equal(get(find(sameTime,"Mission"),"NumberOfTriggers"),"3");
  assert.throws(()=>createAttack(doc,"Wave",attackers,[attackers[0]],"",2,shots),/another/);
  // One ship fires two types, and the second shares just one of those orders.
  const volley=[{from:attackers[0],launch:100,ammo:"fast"},
    {from:attackers[0],launch:100,ammo:"other"},{from:attackers[1],launch:100,ammo:"fast"}];
  const wave=parse(editScenario(text,createAttack(doc,"Mixed",attackers,[to],"",2,volley)));
  const manual=saveTriggerTree(text,[{name:"Events",ids:["Trigger2","Trigger1"]}]);
  const planText=writeAttack(manual,{name:"Mixed",attackers,targets:[to],arrival:300,salvo:2,orders:volley}).result;
  const tree=triggerTree(parse(planText)),group=tree[1];
  assert.deepEqual(tree[0],{name:"Events",ids:["Trigger2","Trigger1"],arrival:undefined});
  assert.ok(typeof group!=="string");
  const plan=readAttack(parse(planText),group);
  assert.equal(plan.arrival,300);
  assert.equal(plan.orders.length,3);
  const again=writeAttack(planText,{...plan,arrival:400,salvo:5,orders:[...volley].reverse().map(o=>({...o,launch:210}))});
  assert.equal(get(find(parse(again.result),"Trigger3"),"Action_AttackAmmunition"),"fast");
  assert.equal(get(find(parse(again.result),"Trigger4"),"Action_AttackSalvo"),"5");
  assert.equal(get(find(parse(again.result),"Mission"),"NumberOfTriggers"),"4");
  const reduced={...plan,orders:volley.filter(o=>o.ammo==="fast")};
  assert.throws(()=>writeAttack(planText+"Action_EndMission=True\n",reduced),/extra fields/);
  assert.throws(()=>writeAttack(planText.replace("Action_DisableTriggers=Trigger1","Action_DisableTriggers=Trigger1,Trigger4"),reduced),/references/);
  const smaller=writeAttack(planText,reduced);
  assert.equal(get(find(parse(smaller.result),"Mission"),"NumberOfTriggers"),"3");
  assert.deepEqual(triggerTree(parse(triggerPlan(smaller.result,{id:"Trigger2"}).result)).at(-1),
    {name:"Mixed",ids:["Trigger2"],arrival:300});
  const updated=parse(editScenario(text,schedule(doc,source,volley)));
  for(const [a,b] of [[find(wave,"Trigger3"),find(wave,"Trigger4")],[find(updated,"Trigger1"),find(updated,"Trigger3")]]){
    assert.equal(get(a,"Action_Units"),attackers.join(","));
    assert.equal(get(a,"Action_AttackAmmunition"),"fast");
    assert.equal(get(b,"Action_Units"),attackers[0]);
    assert.equal(get(b,"Action_AttackAmmunition"),"other");
    assert.equal(get(b,attackTimer(b)),"100");
  }
  assert.equal(get(find(updated,"Trigger2"),"Action_DisableTriggers"),"Trigger1,Trigger3");
  assert.throws(()=>schedule(doc,source,volley.slice(0,2)),/each attacker/);
  const saved=parse(editScenario(text,schedule(doc,source,shots)));
  assert.equal(get(find(saved,"Mission"),"NumberOfTriggers"),"3");
  assert.equal(get(find(saved,"Trigger2"),"Action_DisableTriggers"),"Trigger1,Trigger3");
  for(const id of ["Trigger1","Trigger3"]){
    const s=find(saved,id);
    assert.equal(get(s,"ConditionsCompleted"),"<Late> AND <Contact>");
    assert.equal(get(s,"Action_AttackSalvo"),"4");
    const path=flight(sim.tracks,get(s,"Action_Units"),to,w,+get(s,attackTimer(s)));
    assert.ok(Math.abs(path.impact-300)<.55);
  }
  const mixed=parse(text.replace("Action_Units=","Action_SetEnabledStatus=True\nAction_Units="));
  assert.throws(()=>schedule(mixed,find(mixed,"Trigger1"),shots),/separate/);
});
