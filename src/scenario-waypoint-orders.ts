import type {IniSection} from "./ini";
import {find,get,unitPattern,type Scenario} from "./scenario";
import {pretty,telegraph} from "./scenario-fields";

// Priority for the map symbol only. Preserve authored order in lists and tooltips.
export const orderTitles={AttackAtWaypoint:"Attack",ReturnToBase:"Return to base",SetSensors:"Sensors",SetWeaponStatus:"Weapons",SetTelegraph:"Speed"};
export type OrderIcon=keyof typeof orderTitles|"other";
const kinds=Object.keys(orderTitles) as (keyof typeof orderTitles)[];
const orderKind=(raw:string)=>kinds.find(k=>k.toLowerCase()===raw.trim().toLowerCase());
export const ordersIn=(suffix:string)=>suffix.split(/[¦/]/).filter(v=>v.trim());

export function waypointIcon(suffix:string){
  if(!suffix)return;
  const orders=ordersIn(suffix);
  if(!orders.length)return;
  const types=orders.map(o=>orderKind(o.split(",")[0]));
  const icon:OrderIcon=kinds.find(k=>types.includes(k))??"other";
  return {icon,count:orders.length};
}

export function waypointContext(s:IniSection){
  const owner=unitPattern.test(s.name)?s.name:get(s,"Action_Units")?.split(",")[0]?.trim()||get(s,"SpawnFrom");
  const kind=unitPattern.exec(owner)?.[2]||get(s,"UnitType");
  const speeds=/Aircraft|Helicopter/i.test(kind)?
    ["Loiter","Cruise","Max",/Helicopter/i.test(kind)?"Emergency":"Afterburner"].map((v,i)=>[String(i+2),v] as [string,string]):
    Object.entries(telegraph).sort(([a],[b])=>+a-+b);
  return {owner,speeds};
}

export function describeOrder(raw:string,doc:Scenario,label:(s:IniSection)=>string,speeds:[string,string][]):[string,string]{
  const [key,...args]=raw.split(",").map(s=>s.trim());
  const kind=orderKind(key),[value,target,qty,...extras]=args;
  const lookup=(id:string)=>{
    const unit=id&&find(doc,id);
    return unit?label(unit):id;
  };
  let detail=args.join(", ");
  if(kind==="SetTelegraph")detail=speeds.find(([id])=>id===value)?.[1]||value;
  if(kind==="SetSensors")detail=args.map(pretty).join(", ");
  if(kind==="ReturnToBase")detail=lookup(value);
  if(kind==="AttackAtWaypoint"){
    const ammo=value==="Auto"?"Automatic":value;
    const area=target?.includes(":");
    const destination=area?target.replace(/^geo:/i,"").replaceAll(":",", "):lookup(target);
    detail=[(area?"":(qty||1)+" × ")+ammo+" → "+(destination||"Choose target"),area&&qty,...extras].filter(Boolean).join(" · ");
  }
  return [kind?orderTitles[kind]:pretty(key),detail||"—"];
}
