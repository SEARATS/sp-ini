import type {IniSection} from "./ini";
import {addCondition,find,get,unitPattern,type Change,type Scenario} from "./scenario";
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
