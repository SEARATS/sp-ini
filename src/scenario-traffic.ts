import type {FishingZone} from "./scenario-shipping";
import {parse} from "./ini";
import {editScenario,find,get,geo,kinds,sides,unitPattern,valid,type Change,type Scenario} from "./scenario";
import {generateTraffic,trafficKinds,type Traffic} from "./scenario-drawing";
import {spawnBatch,type Spawn} from "./scenario-placement";
import {deletionPlan} from "./scenario-remove";

// The game consumes normal units. Keep one recipe per batch and attach stable
// slots to the sections so renumbering, file moves and sharing preserve identity.
export type Lane=Pick<Traffic,"points"|"reverse"|"direction"|"count"|"types"|"spread"|"seed"|"fromStart"> &
  {source?:string;enabled:boolean;ais?:Omit<import("./scenario-hulls").Track,"points">};
export type Recipe=Pick<Traffic,"kind"|"unitKind"|"altitude"|"speed"|"wander"|"spawn"> &
  {side:string;name:string;routes:Lane[];fishing?:FishingZone};
export type TrafficEdit={id?:string;recipe?:Recipe;replace?:boolean};
type Member={section:string;line:number};
type Batch={id:string;recipe:Recipe;line:number;members:Map<string,Member>;error?:string};
const prefix="; @sp-ini:traffic-v1 ";
const member="; @sp-ini:traffic-unit ";

function validate(doc:Scenario,r:Recipe){
  if(typeof r.name!=="string"||!r.name.trim()||!sides(doc).includes(r.side)||!kinds.includes(r.unitKind)||!trafficKinds.includes(r.kind)||
    !Number.isSafeInteger(r.speed)||!Number.isFinite(r.altitude)||!Array.isArray(r.routes)||!r.routes.length||r.routes.length>500||
    (r.kind!=="Trade route"&&(r.routes.length>1||r.fishing))||(r.kind==="Trade route"&&r.unitKind!=="Vessel"))throw Error("Check traffic settings.");
  for(const lane of r.routes){
    if(typeof lane.enabled!=="boolean"||!Number.isSafeInteger(lane.seed)||!Number.isFinite(lane.spread)||lane.spread<0||lane.spread>500||
      lane.direction&&!["Forward","Reverse","Both"].includes(lane.direction)||
      lane.reverse!==undefined&&!Array.isArray(lane.reverse))throw Error("Check route settings.");
  }
  for(const group of [...r.routes,...r.fishing?[r.fishing]:[]]){
    if(!Number.isInteger(group.count)||group.count<1||group.count>500)throw Error("Choose 1–500 units.");
    for(const path of [group.points,...("reverse" in group&&group.reverse?[group.reverse]:[])])
      if(!Array.isArray(path)||path.length>2048||!path.every(p=>p&&valid(p)&&Number.isFinite(p.lat+p.lon)))
        throw Error("Check traffic path coordinates.");
    if(!Array.isArray(group.types)||!group.types.every(x=>typeof x==="string"&&x.trim()&&!/[\r\n]/.test(x)))
      throw Error("Check traffic unit types.");
  }
}

// Route indices stay fixed when toggling paths. Fishing boats have their own
// slots and seed so rerolling a merchant lane never moves the local fleet.
export function trafficUnits(r:Recipe){
  const units=new Map<string,Spawn>();
  const total=r.routes.reduce((n,p)=>p.enabled?n+p.count:n,0);
  if(!total)throw Error("Enable at least one route.");
  if(total+(r.fishing?.count??0)>500)throw Error("Use at most 500 units across all routes.");
  const {kind,unitKind,altitude,speed,wander,spawn}=r;
  r.routes.forEach((lane,i)=>{
    if(!lane.enabled)return;
    const ships=generateTraffic({...lane,kind,unitKind,altitude,speed,wander,spawn});
    ships.forEach((u,j)=>units.set("r"+i+"m"+j,u));
  });
  if(r.fishing){
    const {points,types,count}=r.fishing;
    if(!types.length)throw Error("No local fishing boats matched this zone.");
    generateTraffic({kind:"Fishing area",unitKind:"Vessel",points,types,count,altitude:0,spread:0,speed:1,seed:0x4f31})
      .forEach((u,j)=>units.set("f"+j,u));
  }
  return units;
}

export const generated=(doc:Scenario,line:number)=>doc.lines[line+1]?.trimStart().startsWith(member);
export function trafficBatches(doc:Scenario){
  const batches=new Map<string,Batch>();
  const owners=new Map(doc.sections.filter(s=>unitPattern.test(s.name)).map(s=>[s.line+1,s.name]));
  const tags:{id:string;key:string;line:number}[]=[];
  doc.lines.forEach((raw,line)=>{
    const text=raw.trim();
    if(text.startsWith(prefix)){
      const [id,...parts]=text.slice(prefix.length).split(" ");
      if(!/^t\d+$/.test(id))return;
      if(batches.has(id)){batches.get(id).error="Duplicate traffic ID.";return;}
      const batch:Batch={id,line,recipe:undefined,members:new Map()};
      batches.set(id,batch);
      try{
        const recipe=JSON.parse(parts.join(" "));
        validate(doc,recipe);batch.recipe=recipe;
      }catch{batch.error="Invalid traffic settings. Check the recipe in source.";}
    }
    if(text.startsWith(member)){
      const [id,key]=text.slice(member.length).split(" ");
      tags.push({id,key,line});
    }
  });
  for(const {id,key,line} of tags){
    const b=batches.get(id);
    if(!b?.recipe)continue;
    const section=owners.get(line),match=unitPattern.exec(section);
    if(!match||match[1]!==b.recipe.side||match[2]!==b.recipe.unitKind||b.members.has(key)||!/^(r\d+m|f)\d+$/.test(key))
      b.error="A traffic marker has moved or is duplicated. Check the unit headers in source.";
    else b.members.set(key,{section,line});
  }
  return batches;
}

function fields(u:Spawn){
  const air=/Aircraft|Helicopter/.test(u.kind);
  return {Type:u.type,[air?"SquadronReference":"VariantReference"]:u.reference||(air?"Squadron1":"Variant1"),
    SpawnChance:u.fields.SpawnChance??null,UnlimitedFuel:u.fields.UnlimitedFuel??null,GeoPosition:geo(u.point)+","+u.height,
    Heading:u.fields.Heading,Telegraph:u.fields.Telegraph,Waypoints:u.fields.Waypoints??null};
}

export function editTraffic(text:string,edit:TrafficEdit){
  let doc=parse(text);
  const groups=trafficBatches(doc),old=groups.get(edit.id);
  if(!find(doc,"Mission")||doc.modifiers.length||edit.id&&!old)throw Error("Reopen the traffic tool on a complete scenario.");
  if(old?.error)throw Error(old.error);
  const r=edit.recipe;
  const eol=text.match(/\r\n|\n|\r/)?.[0]??"\n";
  const lines=()=>text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g);
  if(!r){
    if(!old)throw Error("Select a saved path.");
    const rows=lines();rows[old.line]="";
    for(const m of old.members.values())rows[m.line]="";
    return rows.join("");
  }
  validate(doc,r);
  if(old&&(r.side!==old.recipe.side||r.unitKind!==old.recipe.unitKind))throw Error("Create a separate batch to change side or unit type.");
  const next=trafficUnits(r),before=old?trafficUnits(old.recipe):new Map<string,Spawn>();
  const removed:string[]=[],changes:Change[]=[];
  for(const [key,u] of before){
    const ref=old.members.get(key);
    if(!ref)throw Error("A generated unit is missing. Detach the remaining units before creating a new batch.");
    const s=find(doc,ref.section),prior=fields(u),newUnit=next.get(key);
    if(!newUnit){
      // Never silently remove a hand-edited or referenced unit on a count decrease.
      const initial:Record<string,string>={...prior,CrewSkill:"Trained"};
      if(s.keys.some(k=>initial[k.name]!==k.value)||Object.keys(prior).some(k=>prior[k]!=null&&!get(s,k))||
        doc.sections.some(t=>t!==s&&(t.name.startsWith(s.name+"_")||t.keys.some(k=>k.name.startsWith(s.name)&&!/^\d/.test(k.name.slice(s.name.length))||
          k.value.split(/[,|\s/]/).includes(s.name)))))
        throw Error(s.name+" has edits or references. Keep the count or detach this batch.");
      removed.push(s.name);
      continue;
    }
    next.delete(key);
    for(const [name,value] of Object.entries(fields(newUnit))){
      const current=get(s,name)??null;
      if(prior[name]===value||current===value)continue;
      if(current!==prior[name]&&!edit.replace)throw Error(s.name+" · "+name+" was edited manually. Review before replacing.");
      changes.push({section:s.name,key:name,value});
    }
  }
  if(old&&before.size!==old.members.size)throw Error("Unexpected traffic members. Review the source.");
  if(changes.length)text=editScenario(text,changes);
  if(removed.length){
    const plan=deletionPlan(text,removed[0],removed.slice(1));
    if(plan.blocked.length)throw Error("Resolve references before reducing the count.");
    text=plan.result;
  }
  let id=old?.id;
  if(!id){
    let i=1;
    while(groups.has("t"+i)||text.includes(member+"t"+i+" "))i++;
    id="t"+i;
  }
  const added=new Map<string,string>();
  if(next.size){
    const batch=spawnBatch(parse(text),r.side,[...next.values()]);
    text=editScenario(text,batch.changes);
    const keys=[...next.keys()];
    batch.ids.forEach((name,i)=>added.set(name,keys[i]));
  }
  doc=parse(text);
  const rows=lines(),record=prefix+id+" "+JSON.stringify(r);
  if(old)rows[trafficBatches(doc).get(id).line]=record+eol;
  else rows[find(doc,"Mission").line]+=record+eol;
  for(const [name,key] of added)rows[find(doc,name).line]+=member+id+" "+key+eol;
  return rows.join("");
}
