import {parse,type IniSection} from "./ini";
import {saveTriggerTree,triggerPlan,triggerTree,type TriggerGroup} from "./scenario-triggers";
import {editScenario,addCondition,find,get,unitPattern,type Change,type Scenario} from "./scenario";
import type {Equipment,Munition} from "./scenario-equipment";
import {members} from "./scenario-operations";
import {triggerCount,triggers} from "./scenario-logic";
import {measure} from "./scenario-placement";
import type {Track} from "./scenario-playback";

export const attackTarget="Action_TargetUnits",ammoKey="Action_AttackAmmunition",salvoKey="Action_AttackSalvo";
export const attackField=/^Action_(TargetUnits|AttackAmmunition|AttackSalvo)$/i;

// Match the mission editor's intersection of onboard stores and both target roles.
export function commonWeapons(equipment:Equipment[],targets:string[]){
  const roles=targets.map(id=>unitPattern.exec(id)?.[2]?.toLowerCase()).map(kind=>
    kind==="vessel"?"asuw":kind==="submarine"?"asw":kind==="aircraft"||kind==="helicopter"?"aaw":"").filter(Boolean);
  return (equipment[0]?.munitions??[]).filter(w=>roles.every(role=>w.targets.includes(role))&&
    equipment.every(eq=>eq?.munitions?.some(m=>m.id.toLowerCase()===w.id.toLowerCase())));
}

export function attackTimer(s:IniSection){
  const timers=s.keys.filter(k=>/^Condition_(?:.+_)?Type$/i.test(k.name)&&/^Time$/i.test(k.value));
  if(timers.length!==1)return;
  const key=timers[0].name.slice(0,-4)+"Time",name=key.slice(10,-5);
  const rule=get(s,"ConditionsCompleted")||"";
  // OR and NOT can fire independently of this timer.
  if(name&&(!rule.includes("<"+name+">")||/\b(OR|NOT)\b/i.test(rule.replace(/<[^>]*>/g,""))))return;
  return key;
}

type Tracks=Map<string,Track>;
// Estimate one route for the first round of a salvo. Sample both vessel tracks
// at their own event times, never extrapolating backwards before mission start.
export function flight(tracks:Tracks,from:string,to:string,weapon:Munition,time:number,arrival=false){
  const shooter=tracks.get(from),target=tracks.get(to),speed=weapon?.knots;
  if(!shooter||!target||!Number.isFinite(speed)||speed<=0||time<0||!Number.isFinite(time))return;
  let launch=time,impact=time;
  for(let i=0;i<12;i++){
    const a=shooter.at(launch),b=target.at(impact);
    const {range,bearing}=measure(a.point,b.point);
    const seconds=range*3600/speed;
    // Orders serialize to whole seconds. Recompute the actual arrival after
    // rounding so the planner and playback show the same estimate.
    if(arrival&&Math.round(time-seconds)===launch)return flight(tracks,from,to,weapon,launch);
    if(!arrival&&Math.abs(impact-launch-seconds)<.001){
      const distance=measure(a.point,target.at(launch).point).range;
      const warning=!a.enabled||!target.at(launch).enabled||!b.enabled?"Inactive unit":
        distance<(weapon.min||0)?"Inside minimum range":weapon.max&&distance>weapon.max?"Beyond maximum range":"";
      return {from,to,launch,impact,start:a.point,end:b.point,bearing,range,distance,warning};
    }
    if(arrival)launch=Math.max(0,Math.round(time-seconds));
    else impact=time+seconds;
  }
}
export type Flight=NonNullable<ReturnType<typeof flight>>;

export type AttackOrder={from:string;launch:number;ammo?:string};

// Each game trigger has a single time and ammunition field. Different types
// from the same unit need separate triggers even when their times coincide.
export function attackGroups(orders:AttackOrder[]){
  const groups=new Map<string,{launch:number;ammo:string;units:string[]}>();
  for(const {from,launch,ammo} of orders){
    const key=launch+":"+(ammo||"").toLowerCase();
    if(!groups.has(key))groups.set(key,{launch,ammo,units:[]});
    groups.get(key).units.push(from);
  }
  return [...groups.values()];
}

function checkedGroups(ids:string[],orders:AttackOrder[]){
  if(!orders.length||orders.some(o=>!Number.isInteger(o.launch)||o.launch<0||o.launch>2147483647))
    throw Error("Choose a valid mission time.");
  // A single order without individual ammunition sets the time for the whole group.
  if(orders.length===1&&!orders[0].ammo&&orders[0].from===ids[0])
    return [{launch:orders[0].launch,ammo:undefined,units:ids}];
  const seen=new Set<string>();
  for(const {from,ammo} of orders){
    const key=from+":"+(ammo||"").toLowerCase();
    if(!ids.includes(from)||seen.has(key))throw Error("Check the schedule for each attacker.");
    seen.add(key);
  }
  if(ids.some(id=>!orders.some(o=>o.from===id)))throw Error("Check the schedule for each attacker.");
  return attackGroups(orders);
}

// Only the mission counter and newly allocated sections change. Playback uses
// the same edits in memory before the user commits the plan.
export function createAttack(doc:Scenario,name:string,attackers:string[],targets:string[],ammo:string,salvo:number,orders:AttackOrder[]):Change[]{
  const count=triggerCount(doc);
  const ids=[...attackers,...targets],side=(id:string)=>unitPattern.exec(id)?.[1].toLowerCase();
  if(!attackers.length||!targets.length||ids.some(id=>!side(id)||!find(doc,id))||new Set(ids).size!==ids.length||
    attackers.some(id=>side(id)!==side(attackers[0]))||targets.some(id=>side(id)===side(attackers[0])))
    throw Error("Select attackers on one side and targets on another.");
  if(!Number.isInteger(salvo)||salvo<1||salvo>2147483647)throw Error("Choose a valid salvo size.");
  const groups=checkedGroups(attackers,orders);
  const changes:Change[]=[{section:"Mission",key:"NumberOfTriggers",value:String(count+groups.length)}];
  for(const [i,group] of groups.entries()){
    const {launch,units}=group,weapon=group.ammo??ammo;
    const section="Trigger"+(count+i+1);
    const values={Name:(name.trim()||"Attack "+(count+1))+(groups.length>1?" · "+(i+1):""),
      Condition_Clock_Type:"Time",Condition_Clock_Time:String(launch),ConditionsCompleted:"<Clock>",
      Action_Units:units.join(","),[attackTarget]:targets.join(","),[salvoKey]:String(salvo),...(weapon?{[ammoKey]:weapon}:{})};
    for(const [key,value] of Object.entries(values))changes.push({section,key,value});
  }
  return changes;
}

export type AttackPlan={
  name:string;attackers:string[];targets:string[];salvo:number;orders:AttackOrder[];arrival:number;original?:string;
};
export type AttackEdit=Change[]|{attack:AttackPlan};

export function readAttack(doc:Scenario,group:TriggerGroup):AttackPlan{
  const orders:AttackOrder[]=[];
  const first=find(doc,group.ids[0]),targets=members(first,attackTarget),salvo=Number(get(first,salvoKey));
  for(const id of group.ids){
    const s=find(doc,id),launch=Number(get(s,"Condition_Clock_Time")),ammo=get(s,ammoKey);
    const units=members(s,"Action_Units");
    if(!ammo||!units.length||!targets.length||!Number.isInteger(launch)||attackTimer(s)!=="Condition_Clock_Time"||
      get(s,"ConditionsCompleted")!=="<Clock>"||members(s,attackTarget).join()!==targets.join()||Number(get(s,salvoKey))!==salvo)
      throw Error(id+" no longer matches this attack. Check the timer, targets, ammunition and salvo.");
    for(const from of units)orders.push({from,ammo,launch});
  }
  const attackers=[...new Set(orders.map(o=>o.from))];
  if([...attackers,...targets].some(id=>!unitPattern.test(id)||!find(doc,id)))throw Error("Resolve missing units in this attack first.");
  return {name:group.name,attackers,targets,salvo,orders,arrival:group.arrival,original:group.ids[0]};
}

// Match the whole wave before reusing any remaining slots. A changed missile
// must not take the ID of an unchanged launch later in the list.
function matchLaunches(doc:Scenario,ids:string[],orders:AttackOrder[]){
  const old=ids.map(id=>({id,units:members(find(doc,id),"Action_Units"),ammo:get(find(doc,id),ammoKey)}));
  const groups=attackGroups(orders);
  const candidates=groups.flatMap(({units,ammo},index)=>old.map(prior=>{
    const common=units.filter(id=>prior.units.includes(id)).length;
    const same=prior.ammo.toLowerCase()===ammo.toLowerCase();
    return {index,id:prior.id,same,common,exact:same&&common===units.length&&common===prior.units.length};
  }));
  const used=new Set<string>(),matches=new Map<number,string>();
  candidates.sort((a,b)=>Number(b.exact)-Number(a.exact)||Number(b.same&&!!b.common)-Number(a.same&&!!a.common)||
    b.common-a.common||Number(b.same)-Number(a.same));
  for(const {id,index} of candidates)if(!matches.has(index)&&!used.has(id)){
    matches.set(index,id);used.add(id);
  }
  return {matches,removed:ids.filter(id=>!used.has(id))};
}

export function writeAttack(text:string,plan:AttackPlan){
  const doc=parse(text),tree=triggerTree(doc),count=triggerCount(doc);
  const {attackers,targets,orders,salvo,arrival,original}=plan;
  if(!Number.isSafeInteger(arrival)||arrival<0||arrival>2147483647||targets.length!==1||
    orders.some(o=>!o.ammo||o.launch>arrival))throw Error("Check the time on target and missile choices.");
  const previous=tree.find((row):row is TriggerGroup=>typeof row!=="string"&&row.arrival!==undefined&&row.ids[0]===original);
  if(original&&!previous)throw Error("Reopen this attack from the trigger list.");
  if(previous)readAttack(doc,previous);
  const name=plan.name.trim()||previous?.name||"Attack "+(count+1);
  const changes=createAttack(doc,name,attackers,targets,"",salvo,orders);
  const {matches,removed}=matchLaunches(doc,previous?.ids??[],orders);
  let last=count;
  const ids=attackGroups(orders).map((_,i)=>matches.get(i)??"Trigger"+(++last));
  changes[0].value=String(last);
  for(const change of changes.slice(1)){
    const index=Number(change.section.slice(7))-count-1;
    change.section=ids[index];
  }
  const generated=new Set(changes.slice(1).map(c=>c.key.toLowerCase()));
  for(const id of removed){
    if(find(doc,id).keys.some(k=>!generated.has(k.name.toLowerCase()))||
        doc.sections.some(s=>s.name!==id&&s.keys.some(k=>members(s,k.name).some(v=>v.toLowerCase()===id.toLowerCase()))))
      throw Error(id+" has extra fields or references. Resolve them before removing this launch.");
  }
  const next={name,ids,arrival};
  if(previous)tree[tree.indexOf(previous)]=next;else tree.push(next);
  let result=saveTriggerTree(editScenario(text,changes),tree);
  for(const id of removed.sort((a,b)=>Number(b.slice(7))-Number(a.slice(7))))
    result=triggerPlan(result,{id}).result;
  const focus="Trigger"+(Number(ids[0].slice(7))-removed.filter(id=>Number(id.slice(7))<Number(ids[0].slice(7))).length);
  return {result,focus};
}

export function schedule(doc:Scenario,s:IniSection,orders:AttackOrder[]):Change[]{
  const key=attackTimer(s),section=s.name;
  const ids=members(s,"Action_Units"),groups=checkedGroups(ids,orders);
  const ammoField=s.keys.find(k=>k.name.toLowerCase()===ammoKey.toLowerCase())?.name??ammoKey;
  const timing=(seconds:number)=>{
    if(key)return [{section,key,value:String(seconds)}];
    if(s.keys.some(k=>/^Condition_(?:.+_)?Type$/i.test(k.name)&&/^Time$/i.test(k.value)))
      throw Error("Choose a single required Time condition in When first.");
    return addCondition(s,"Time","AND",undefined,true).map(c=>/_Time$/i.test(c.key)?{...c,value:String(seconds)}:c);
  };
  const first=timing(groups[0].launch);
  if(groups[0].ammo&&groups[0].ammo!==get(s,ammoField))first.push({section,key:ammoField,value:groups[0].ammo});
  if(groups.length===1)return first;
  // Only split pure attacks. Copying other actions could double rewards,
  // messages or operations. Keep the original trigger ID for the first boat.
  if(new Set(ids).size!==ids.length||
    s.keys.some(k=>/^Action_/i.test(k.name)&&!attackField.test(k.name)&&!/^Action_Units$/i.test(k.name))||
    /^true$/i.test(get(s,"Repeat")))throw Error("Use a separate, non-repeating attack trigger for this schedule.");
  const count=triggerCount(doc);
  const extra=groups.slice(1).map((_,i)=>"Trigger"+(count+i+1));
  const changes:Change[]=[...first,{section,key:"Action_Units",value:groups[0].units.join(",")},
    {section:"Mission",key:"NumberOfTriggers",value:String(count+extra.length)}];
  for(const other of triggers(doc))for(const k of other.keys){
    if(!members(other,k.name).some(id=>id.toLowerCase()===section.toLowerCase()))continue;
    if(/^Action_(Enable|Disable|Reactivate)Triggers$/i.test(k.name))
      changes.push({section:other.name,key:k.name,value:[k.value,...extra].join(",")});
    else if(/_Triggers$|MissionTimerSourceTrigger$/i.test(k.name))
      throw Error(other.name+" depends on this trigger. Resolve that dependency before splitting it.");
  }
  for(const [i,id] of extra.entries()){
    const {units,launch,ammo}=groups[i+1];
    const fields=new Map(s.keys.map(k=>[k.name,k.value]));
    for(const edit of timing(launch))fields.set(edit.key,edit.value);
    fields.set(s.keys.find(k=>/^action_units$/i.test(k.name)).name,units.join(","));
    if(ammo)fields.set(ammoField,ammo);
    fields.set(s.keys.find(k=>/^name$/i.test(k.name))?.name??"Name",(get(s,"Name")||section)+" · "+units.join(", ")+(ammo?" · "+ammo:""));
    for(const [key,value] of fields)changes.push({section:id,key,value});
  }
  return changes;
}
