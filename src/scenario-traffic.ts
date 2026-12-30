import type {FishingZone} from "./scenario-shipping";
import {parse} from "./ini";
import {editScenario,find,get,geo,kinds,mapCenter,placement,route,sides,unitPattern,valid,type Change,type Point,type Scenario} from "./scenario";
import {aisTraffic,generateTraffic,searchMovement,trafficKinds,trafficShape,waterAttempts,type Traffic} from "./scenario-drawing";
import {destination,measure,spawnBatch,type Spawn} from "./scenario-placement";
import {deletionPlan,transferTraffic} from "./scenario-remove";

// The game consumes normal units. Keep one recipe per batch and attach stable
// slots to the sections so renumbering, file moves and sharing preserve identity.
export type Lane=Pick<Traffic,"points"|"reverse"|"direction"|"count"|"types"|"spread"|"seed"|"fromStart"|"loop"|"circular"> &
  {source?:string;enabled:boolean;ais?:Omit<import("./scenario-hulls").Track,"points">};
export type Recipe=Pick<Traffic,"kind"|"unitKind"|"altitude"|"maxAltitude"|"speed"|"wander"|"spawn"|"fishingWeights"> &
  {side:string;name:string;routes:Lane[];fishing?:FishingZone;hulls?:Record<string,string>;
    retries?:Record<string,number>;loopVersion?:1|2};
export type TrafficEdit={id?:string;recipe?:Recipe;replace?:boolean;remove?:boolean;previousRoutes?:number[]};
type Member={section:string;line:number};
export type Batch={id:string;recipe:Recipe;line:number;members:Map<string,Member>;error?:string};
const prefix="; @sp-ini:traffic-v1 ";
const member="; @sp-ini:traffic-unit ";

function validate(doc:Scenario,r:Recipe){
  if(r.retries&&Object.values(r.retries).some(n=>!Number.isInteger(n)||n<1||n>waterAttempts))throw Error("Invalid traffic retry count.");
  if(typeof r.name!=="string"||!r.name.trim()||!sides(doc).includes(r.side)||!kinds.includes(r.unitKind)||!trafficKinds.includes(r.kind)||
    !Number.isSafeInteger(r.speed)||!Number.isFinite(r.altitude)||!Array.isArray(r.routes)||!r.routes.length||r.routes.length>500||
    (r.routes.length>1&&trafficShape(r.kind)!=="route")||(r.fishing&&r.kind!=="Trade route")||
    ([aisTraffic,"Trade route"].includes(r.kind)&&r.unitKind!=="Vessel")||
    (r.kind==="Air corridor"&&r.unitKind!=="Aircraft"))throw Error("Check traffic settings.");
  for(const lane of r.routes){
    if([lane.loop,lane.circular].some(v=>v!==undefined&&typeof v!=="boolean"))throw Error("Invalid route loop setting.");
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
  const {kind,unitKind,altitude,maxAltitude,speed,wander,spawn}=r;
  r.routes.forEach((lane,i)=>{
    if(!lane.enabled)return;
    const ships=generateTraffic({...lane,kind,unitKind,altitude,maxAltitude,speed,wander,spawn,fishingWeights:r.fishingWeights},j=>r.retries?.["r"+i+"m"+j],r.loopVersion===1);
    ships.forEach((u,j)=>units.set("r"+i+"m"+j,u));
  });
  if(r.fishing){
    const {points,types,count}=r.fishing;
    if(!types.length)throw Error("No local fishing boats matched this zone.");
    generateTraffic({kind:"Fishing area",unitKind:"Vessel",points,types,count,altitude:0,spread:0,speed:1,seed:0x4f31,fishingWeights:r.fishingWeights},
      j=>r.retries?.["f"+j],r.loopVersion===1)
      .forEach((u,j)=>units.set("f"+j,u));
  }
  for(const [key,u] of units){
    const retained=r.hulls?.[key];
    if(retained&&pool(r,key).includes(retained))u.type=retained;
  }
  return units;
}

// Include every start. Reserve some of each track's budget for bends and
// distribute the rest by distance so a long crossing gets more than a short leg.
export function trafficSamples(path:Point[],limit:number){
  const samples=[path[0]];
  const legs=path.slice(1).map((p,i)=>measure(path[i],p));
  const total=legs.reduce((n,l)=>n+l.range,0);
  if(!total||limit<=1)return samples;
  const corners=Math.min(legs.length,Math.floor(limit/2));
  for(let i=1;i<=corners;i++)samples.push(path[Math.ceil(i*legs.length/corners)]);
  const n=Math.min(limit-samples.length,Math.ceil(total*2));
  let leg=0,offset=0;
  for(let i=0;i<n;i++){
    const distance=total*(i+.5)/n;
    while(leg<legs.length-1&&offset+legs[leg].range<distance)offset+=legs[leg++].range;
    samples.push(destination(path[leg],distance-offset,legs[leg].bearing));
  }
  return samples;
}

// Save only the successful retry numbers. Reopening a mission can then
// reproduce the same placement without loading terrain or storing extra paths.
export async function waterPlacement(recipe:Recipe,heights:(points:Point[])=>Promise<number[]>,cancelled=()=>false) {
  const retries:Record<string,number>={};
  let pending:string[],unknown=0;
  for(let attempt=0;attempt<=waterAttempts;attempt++){
    const units=trafficUnits({...recipe,retries});
    pending??=[...units].filter(([,u])=>["Vessel","Submarine","Biologic"].includes(u.kind)).map(([key])=>key);
    const samples:{key:string;point:Point}[]=[];
    for(const key of pending){
      const u=units.get(key);
      samples.push({key,point:{lat:+u.point.lat.toFixed(6),lon:+u.point.lon.toFixed(6)}});
      if(key.startsWith("f")||recipe.kind==="Fishing area"||recipe.kind==="Biological area"||searchMovement(recipe.spawn?.movement)){
        for(const wp of route(u.fields.Waypoints||""))if(wp.point)samples.push({key,point:wp.point});
      }
    }
    const land=new Set<string>(),missing=new Set<string>();
    for(let i=0;i<samples.length;i+=500){
      const batch=samples.slice(i,i+500);
      const data=await heights(batch.map(s=>s.point));
      if(cancelled())return;
      batch.forEach(({key},j)=>{
        if(!Number.isFinite(data?.[j]))missing.add(key);
        else if(data[j]>=0)land.add(key);
      });
    }
    for(const key of missing)if(!land.has(key)){
      if(attempt)land.add(key); // Never replace a known land start with an unverified one.
      else unknown++;
    }
    if(!land.size)return {retries:Object.keys(retries).length?retries:undefined,unknown};
    if(attempt===waterAttempts)throw Error("No clear water found for "+land.size+" units. Adjust the drawing or reroll.");
    pending=[...land];
    for(const key of pending)retries[key]=attempt+1;
  }
}

function pool(r:Recipe,key:string){
  return key.startsWith("f")?r.fishing.types:r.routes[Number(lane(key).slice(1))].types;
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
        if(recipe.kind==="Spawn circle")recipe.kind="Spawn area";
        // Regenerate old paths exactly when comparing against hand edits.
        recipe.loopVersion??=1;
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

// Keep each route (and its fishing fleet) independent. Reserve places for
// referenced and hand-edited ships first, then take the nearest unused pairs.
const lane=(key:string)=>key.split("m")[0].replace(/^f\d+$/,"f");
function matchTraffic(doc:Scenario,old:Batch,before:Map<string,Spawn>,next:Map<string,Spawn>,previousRoutes?:number[]){
  const pairs:{key:string;target:string;distance:number;keep:boolean}[]=[];
  const assignments=new Map<string,string>(),taken=new Set<string>(),required=new Map<string,string>();
  const origin=mapCenter(doc);
  // Removing a route shifts later indices. Match survivors to their original lanes.
  const origins=new Map([...next.keys()].map(key=>{
    const id=lane(key);
    return [key,previousRoutes&&id!=="f"?"r"+previousRoutes[Number(id.slice(1))]:id];
  }));
  for(const [key,u] of before){
    const ref=old.members.get(key);
    if(!ref)throw Error("A generated unit is missing. Detach the remaining units before creating a new batch.");
    const s=find(doc,ref.section),prior=fields(u);
    const initial:Record<string,string>={...prior,CrewSkill:"Trained"};
    const token=new RegExp("(?<![a-z0-9])"+s.name+"(?![0-9])","i");
    const keep=s.keys.some(k=>initial[k.name]!==k.value)||Object.keys(prior).some(k=>prior[k]!=null&&!get(s,k))||
      doc.sections.some(t=>t!==s&&(token.test(t.name)||t.keys.some(k=>token.test(k.name)||token.test(k.value))));
    if(keep)required.set(key,s.name);
    const point=placement(s,origin)?.point??u.point;
    for(const [target,ship] of next)if(lane(key)===origins.get(target)){
      pairs.push({key,target,keep,distance:measure(point,ship.point).range});
    }
  }
  pairs.sort((a,b)=>Number(b.keep)-Number(a.keep)||a.distance-b.distance);
  for(const {key,target} of pairs)if(!assignments.has(key)&&!taken.has(target)){
    assignments.set(key,target);
    taken.add(target);
  }
  for(const [key,name] of required)if(!assignments.has(key))
    throw Error(name+" has edits or references. Keep more units on this route or detach the group.");
  return assignments;
}

export function editTraffic(text:string,edit:TrafficEdit){
  let doc=parse(text);
  const groups=trafficBatches(doc),old=groups.get(edit.id);
  if(!find(doc,"Mission")||doc.modifiers.length||edit.id&&!old)throw Error("Reopen the traffic tool on a complete scenario.");
  if(old?.error)throw Error(old.error);
  const r:Recipe=edit.recipe&&{...edit.recipe,loopVersion:edit.recipe.loopVersion??2,hulls:undefined};
  if(r?.kind==="Spawn circle")r.kind="Spawn area";
  const eol=text.match(/\r\n|\n|\r/)?.[0]??"\n";
  const lines=()=>text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g);
  if(!r){
    if(!old)throw Error("Select a saved path.");
    const rows=lines();rows[old.line]="";
    if(edit.remove){
      const before=trafficUnits(old.recipe);
      if(before.size!==old.members.size)throw Error("Review the traffic members before deletion.");
      matchTraffic(doc,old,before,new Map());
      const ids=[...old.members.values()].map(m=>m.section);
      const plan=deletionPlan(rows.join(""),ids[0],ids.slice(1));
      if(plan.blocked.length)throw Error("Resolve references before deleting this group.");
      return plan.result;
    }
    for(const m of old.members.values())rows[m.line]="";
    return rows.join("");
  }
  validate(doc,r);
  const transfer=old&&(r.side!==old.recipe.side||r.unitKind!==old.recipe.unitKind);
  const next=trafficUnits(r),before=old?trafficUnits(old.recipe):new Map<string,Spawn>();
  const removed:string[]=[],changes:Change[]=[];
  const assignments=matchTraffic(doc,old,before,next,edit.previousRoutes);
  for(const [key,u] of before){
    const ref=old.members.get(key),s=find(doc,ref.section),prior=fields(u);
    const target=assignments.get(key),newUnit=next.get(target);
    if(!newUnit){removed.push(s.name);continue;}
    next.delete(target);
    // A reroll moves an existing vessel without changing its hull unless
    // the author changed the pool or asked for distinct randomly drawn types.
    if(u.type!==newUnit.type&&pool(r,target).includes(u.type)&&(!r.spawn||r.spawn.repeats)){
      newUnit.type=u.type;
      (r.hulls??={})[target]=u.type;
    }
    const updated:Record<string,string|null>=fields(newUnit);
    if(u.kind!==newUnit.kind){
      for(const key of Object.keys(prior))if(!(key in updated))updated[key]=null;
    }
    for(const [name,value] of Object.entries(updated)){
      const current=get(s,name)??null;
      if(prior[name]===value||current===value)continue;
      if(current!==(prior[name]??null)&&!edit.replace)throw Error(s.name+" · "+name+" was edited manually. Review before replacing.");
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
  const moving:string[]=[];
  if(old){
    const batch=trafficBatches(doc).get(id);
    rows[batch.line]=record+eol;
    for(const [key,m] of batch.members){
      if(transfer)moving.push(m.section);
      const target=assignments.get(key);
      if(!target)throw Error("Traffic membership changed. Review the group in source.");
      if(key!==target)rows[m.line]=member+id+" "+target+eol;
    }
  }else rows[find(doc,"Mission").line]+=record+eol;
  for(const [name,key] of added)rows[find(doc,name).line]+=member+id+" "+key+eol;
  const result=rows.join("");
  return moving.length?transferTraffic(result,moving,r.side,r.unitKind):result;
}
