// Formation library, station plot and chart measurements inspired by null's Sea Power editor.
// scenario-groups.json contains the factual roster records from null's groups library.
import groups from "./scenario-groups.json";
import {parse,type IniSection} from "./ini";
import {createItem,editRoute,find,format,get,kinds,mapCenter,moved,oldKey,placement,position,route,shiftedSpawn,unitPattern,valid,wrap,type Change,type Point,type Scenario} from "./scenario";
import type {UnitInfo} from "./scenario-details";

export const rad=Math.PI/180,earth=6378/1.852;
export const heading=(angle:number)=>((angle%360)+360)%360;
export function measure(a:Point,b:Point) {
  const d=wrap(b.lon-a.lon)*rad,x=a.lat*rad,y=b.lat*rad;
  const h=Math.sin((x-y)/2)**2+Math.cos(x)*Math.cos(y)*Math.sin(d/2)**2;
  return {range:2*earth*Math.asin(Math.min(1,Math.sqrt(h))),bearing:heading(Math.atan2(Math.sin(d)*Math.cos(y),
    Math.cos(x)*Math.sin(y)-Math.sin(x)*Math.cos(y)*Math.cos(d))/rad)};
}
export function destination(a:Point,range:number,bearing:number):Point {
  const phi=a.lat*rad,d=range/earth,t=bearing*rad;
  const lat=Math.asin(Math.sin(phi)*Math.cos(d)+Math.cos(phi)*Math.sin(d)*Math.cos(t));
  const lon=a.lon+Math.atan2(Math.sin(t)*Math.sin(d)*Math.cos(phi),Math.cos(d)-Math.sin(phi)*Math.sin(lat))/rad;
  return {lat:lat/rad,lon:wrap(lon)};
}
export function circle(center:Point,radius:number) {
  return Array.from({length:97},(_,i)=>destination(center,radius,i*360/96));
}
export type Wing={type:string;squadron?:string;count:number};
export type Member={type:string;hull?:string;reference?:string;kind?:string;airWing?:Wing[]|string;range?:number;bearing?:number;altitude?:string;loadout?:string;facing?:number};
export type Fleet={name:string;shape?:string;spacing?:number;nation?:string;date?:string;units:Member[];missing?:string[];unverified?:boolean;fictional?:boolean;location?:Point;area?:string;sources?:string[];aliases?:string[];inferred?:boolean};
export const historical:Fleet[]=groups;
export const singleShip=(g:Fleet)=>g.units.length===1&&/^(Vessel|Submarine)$/i.test(g.units[0].kind??"Vessel");
export function resolveLabel(info:UnitInfo,token:string) {
  if(!info||!token)return;
  if(/^(default|random)$/i.test(token))return token;
  const match=new RegExp("(^|[^a-z0-9-])"+token.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&")+"($|[^a-z0-9-])","i");
  const hits=Object.entries({...info.english,...info.variants}).filter(([id,label])=>id===token.toLowerCase()||match.test(label)||info.english?.[id]&&match.test(info.english[id]));
  if(hits.length===1)return hits[0][0].replace(/^./,c=>c.toUpperCase());
}
export function readWing(s:IniSection):Wing[] {
  return s?.keys.flatMap(k=>k.value.split("|").flatMap(row=>{
    const [squadron,n]=row.split(",");
    return /^(squadron\d+|default|random)$/i.test(squadron)&&/^\d+$/.test(n)?[{type:k.name,squadron,count:+n}]:[];
  }))??[];
}
export function importGroups(text:string):Fleet[] {
  const doc=parse(text);
  return doc.sections.filter(s=>/^Group\d+$/i.test(s.name)).map(s=>{
    const members=doc.sections.filter(m=>new RegExp("^"+s.name+"Vessel\\d+$","i").test(m.name));
    if(!members.length||members.length!==Number(get(s,"NumberOfVessels")))throw Error("Check "+s.name+" vessel count.");
    if(members.some(m=>!get(m,"Type")))throw Error("Missing vessel type in "+s.name+".");
    return {name:get(s,"Name")||s.name,shape:get(s,"Shape"),nation:get(s,"Nation"),date:get(s,"Date"),
      location:position(get(s,"GeoPosition")),area:get(s,"Area")||get(s,"LocationName"),unverified:/^true$/i.test(get(s,"Unverified")),
      fictional:/^true$/i.test(get(s,"Fictional")),
      missing:get(s,"Missing")?.split("|"),units:members.map(m=>({type:get(m,"Type"),hull:get(m,"Hull"),airWing:get(m,"AirGroup")==="Default"?"default":readWing(m)}))};
  });
}
export type Spawn={type:string;kind:string;point:Point;reference?:string;height?:string;fields?:Record<string,string>};
export function spawnBatch(doc:Scenario,side:string,units:Spawn[],formation?:{name:string;shape:string;spacing:number}) {
  if(!units.length||units.length>500)throw Error("Place 1–500 units at a time.");
  const counts=new Map<string,Change>(),ids:string[]=[],changes:Change[]=[];
  const mission=find(doc,"Mission");
  for(const u of units) {
    if(!valid(u.point)||!kinds.includes(u.kind)||!u.type?.trim())throw Error("Check unit type and location.");
    const initial=createItem(doc,u.kind,side,u.type,u.point,[],u.reference);
    const counter=initial.changes[0];
    if(!counts.has(counter.key)){
      const prefix=side+u.kind;
      const indexes=doc.sections.map(s=>unitPattern.exec(s.name)).filter(m=>m&&(m[1]+m[2]).toLowerCase()===prefix.toLowerCase()).map(m=>+m[3]);
      if(+counter.value!==indexes.length+1||indexes.sort((a,b)=>a-b).some((n,i)=>n!==i+1))throw Error("Repair numbering for "+prefix+" before placing units.");
    }
    const n=counts.has(counter.key)?Number(counts.get(counter.key).value)+1:+counter.value;
    counts.set(counter.key,{...counter,value:String(n)});
    const section=side+u.kind+n;ids.push(section);
    const values=Object.fromEntries(initial.changes.slice(1).map(c=>[c.key,c.value]));
    if(u.height!==undefined)values.GeoPosition=values.GeoPosition.split(",").slice(0,2).join(",")+","+u.height;
    Object.assign(values,u.fields);
    for(const [key,value] of Object.entries(values))changes.push({section,key,value});
  }
  if(formation&&units.length>1) {
    if(!formation.name.trim()||/[|#;\r\n]/.test(formation.name))throw Error("Choose a formation name without delimiters.");
    const group=createItem(doc,"Formation",side,formation.name,units[0].point,ids);
    const last=group.changes.at(-1);
    if(get(mission,last.key)!==undefined)throw Error("Formation already exists.");
    last.value=[ids.join(","),"Local",formation.name,formation.shape||"Loose",format(formation.spacing)].join("|");
    changes.push(...group.changes);
  }
  return {ids,changes:[...counts.values(),...changes]};
}
export function formations(doc:Scenario) {
  return find(doc,"Mission")?.keys.filter(k=>/_Formation\d+$/i.test(k.name)).map(key=>{
    const [list,...tail]=key.value.split("|"),index=/^(Local|FollowLeader)$/i.test(tail[0])?1:0;
    return {key,name:tail[index]||key.name,shape:tail[index+1],spacing:Number(tail[index+2]),tail,ids:list.split(",").map(x=>x.trim())};
  })??[];
}
// Reusing a preset can give several formations the same name. Only number their UI labels.
export function formationChoices(doc:Scenario) {
  const fleets=formations(doc),counts=new Map<string,number>();
  for(const {name} of fleets)counts.set(name,(counts.get(name)??0)+1);
  const seen=new Map<string,number>();
  return fleets.map(fleet=>{
    const {name}=fleet,index=(seen.get(name)??0)+1;
    seen.set(name,index);
    return {...fleet,label:counts.get(name)>1?name+" · "+index:name};
  });
}
export function fleetFromUnits(doc:Scenario,ids:string[],name:string,shape="Loose",allowMissingPositions=false):Fleet {
  const origin=mapCenter(doc);
  let leader:Point,course:number;
  const units=ids.map((id,i)=>{
    const s=find(doc,id);
    let p=s&&placement(s,origin)?.point;
    if(!p&&allowMissingPositions&&leader&&get(s,"PositionRelativeTo")?.toLowerCase()===ids[0].toLowerCase()){
      const key=s.keys.find(k=>oldKey.test(k.name));
      if(key)p=position(key.value,leader,true,/km$/i.test(key.name));
    }
    if(!s||!p&&!allowMissingPositions)throw Error("Cannot resolve "+id);
    if(!i){leader=p;course=Number(get(s,"Heading"))||0;}
    const offset=leader&&p&&measure(leader,p);
    const kind=kinds.find(k=>k.toLowerCase()===unitPattern.exec(id)[2].toLowerCase()),reference=get(s,"VariantReference")||get(s,"SquadronReference");
    return {type:get(s,"Type"),kind,reference,range:offset?.range,bearing:offset&&heading(offset.bearing-course),altitude:p?.height,loadout:get(s,"LoadoutVariant"),
      airWing:/^true$/i.test(get(s,"CustomAirGroup"))?readWing(s):undefined};
  });
  return {name,shape,units};
}
function stationOffset(shape:string,i:number,count:number,spacing:number) {
  if(shape==="Vic")return {range:spacing*Math.ceil(i/2),bearing:i%2?135:225};
  const range=i===0?0:shape==="Circle"?spacing:spacing*i;
  const bearing=shape==="Circle"?(i-1)*360/Math.max(1,count-1):shape==="LineAbreast"?90:180;
  return {range,bearing};
}
// Loose preserves saved stations. Rebase on the first included ship without editing the preset.
export function stationLayout(units:Member[],shape:string,spacing:number) {
  const layout=units.map((m,i)=>shape==="Loose"&&m.range!==undefined&&m.bearing!==undefined
    ?{...m}:{...m,...stationOffset(shape,i,units.length,spacing)});
  const leader=layout[0];
  if(!leader?.range)return layout;
  const x=leader.range*Math.sin(leader.bearing*rad),y=leader.range*Math.cos(leader.bearing*rad);
  for(const m of layout) {
    const dx=m.range*Math.sin(m.bearing*rad)-x,dy=m.range*Math.cos(m.bearing*rad)-y;
    m.range=Math.hypot(dx,dy);m.bearing=heading(Math.atan2(dx,dy)/rad);
  }
  return layout;
}
export function deploy(group:Fleet,center:Point,course:number,spacing:number,catalog:Map<string,UnitInfo>):Spawn[] {
  return group.units.map((member,i)=>{
    const {kind="Vessel",type,airWing}=member;
    const fields:Record<string,string>={Heading:format(heading(course+(member.facing??0)))};
    const preset=stationOffset(group.shape,i,group.units.length,spacing);
    const dist=member.range??preset.range,angle=member.bearing??preset.bearing;
    if(member.loadout)fields.LoadoutVariant=member.loadout;
    if(Array.isArray(airWing)&&airWing.length) {
      fields.CustomAirGroup="True";
      for(const a of airWing) {
        const info=catalog.get(a.type.toLowerCase()),sq=a.squadron?resolveLabel(info,a.squadron):"Default";
        if(!info||!sq)throw Error("Resolve the air wing for "+a.type+" "+(a.squadron||""));
        fields[a.type]=[fields[a.type],sq+","+a.count].filter(Boolean).join("|");
      }
    }
    return {kind,type,reference:member.reference,point:destination(center,dist,course+angle),height:member.altitude,fields};
  });
}
export function moveUnits(doc:Scenario,targets:Map<string,Point>,routes:boolean,spawn:boolean) {
  const origin=mapCenter(doc),changes:Change[]=[];
  const point=(name:string)=>{const s=find(doc,name);return targets.get(name)??(s&&placement(s,origin)?.point);};
  for(const [id,p] of targets) {
    const s=find(doc,id),from=s&&placement(s,origin)?.point;
    if(!from||/^true$/i.test(get(s,"LockPosition")))throw Error(id+" is locked or has no fixed position.");
    changes.push(moved(s,origin,p));
    const center=get(s,"RandomSpawnCenter");
    if(center&&spawn)changes.push({section:id,key:"RandomSpawnCenter",value:shiftedSpawn(center,from,p)});
    let raw=get(s,"Waypoints");
    if(routes&&raw) {
      for(const wp of route(raw,origin))if(wp.point){
        const delta=measure(from,wp.point);
        raw=editRoute(raw,origin,destination(p,delta.range,delta.bearing),wp.index);
      }
      changes.push({section:id,key:"Waypoints",value:raw});
    }
  }
  for(const {ids} of formations(doc))for(const id of ids.slice(1)) {
    if(!targets.has(id)&&!targets.has(ids[0]))continue;
    const change=stationChange(doc,id,point(ids[0]),point(id));
    if(change)changes.push(change);
  }
  return changes;
}

export function stationChange(doc:Scenario,id:string,leader:Point,member:Point):Change|undefined {
  const station=get(find(doc,id),"StationPosition");
  if(!station)return;
  if(!leader||!member)throw Error("Cannot resolve the station for "+id);
  const parts=station.split(",");
  if(/^rangebearing,/i.test(station)){
    const {range,bearing}=measure(leader,member);
    parts.splice(1,2,format(range),format(bearing));
  } else if(parts.length===3&&parts.every(n=>n.trim()&&Number.isFinite(+n))){
    // Legacy X/Z use the same flat units as RelativePositionInNM. Preserve depth.
    const scale=1653.5697936324739;
    parts[0]=format(wrap(member.lon-leader.lon)*scale);
    parts[2]=format((member.lat-leader.lat)*scale);
  }else throw Error("Unsupported station format on "+id+". Review it in source.");
  return {section:id,key:"StationPosition",value:parts.join(",")};
}

export function formationType(id:string){
  const m=unitPattern.exec(id);
  if(!m)return;
  return m[1].toLowerCase()+":"+(/^(vessel|submarine)$/i.test(m[2])?"sea":/^(aircraft|helicopter)$/i.test(m[2])?"air":m[2].toLowerCase());
}

// Move membership separately from the station drag. Keep the destination leader,
// preserve custom formation fields and rebuild only the affected side's numbering.
export function transferMembers(doc:Scenario,ids:string[],target:string,name=""){
  const side=unitPattern.exec(ids[0])?.[1],mission=find(doc,"Mission");
  const count=side+"_NumberOfFormations",prefix=side+"_Formation";
  const groups=formations(doc).filter(g=>g.key.name.toLowerCase().startsWith(prefix.toLowerCase()))
    .sort((a,b)=>Number(a.key.name.slice(prefix.length))-Number(b.key.name.slice(prefix.length)));
  if(doc.sections.filter(s=>/^Mission$/i.test(s.name)).length>1)throw Error("Resolve duplicate [Mission] sections before moving units.");
  if(!side||!mission||ids.some(id=>formationType(id)!==formationType(ids[0])||!find(doc,id))||new Set(ids).size!==ids.length)
    throw Error("Choose compatible units on one side.");
  if(groups.length!==Number(get(mission,count)??0)||groups.some((g,i)=>g.key.repeated||g.key.name.toLowerCase()!==(prefix+(i+1)).toLowerCase()))
    throw Error("Check formation counts and numbering first.");
  const original=groups.flatMap(g=>g.ids.map(id=>id.toLowerCase()));
  if(original.length!==new Set(original).size)throw Error("Resolve overlapping memberships first.");
  const dest=groups.find(g=>g.key.name===target);
  if(target&&!dest&&target!=="new")throw Error("Select a formation on the same side.");
  if(dest&&dest.ids.some(id=>formationType(id)!==formationType(ids[0])))throw Error("Choose a compatible formation.");
  const moved=new Set(ids.map(id=>id.toLowerCase()));
  const changes:Change[]=[],updates:string[]=[],values:string[]=[],origin=mapCenter(doc);
  const changed=new Set<string>();
  const leaders=new Map<string,string>();
  for(const g of groups){
    const after=g===dest?[...g.ids,...ids.filter(id=>!g.ids.some(x=>x.toLowerCase()===id.toLowerCase()))]:
      g.ids.filter(id=>!moved.has(id.toLowerCase()));
    if(after.length===g.ids.length){values.push(g.key.value);continue;}
    for(const id of g===dest?after:g.ids)if(moved.has(id.toLowerCase()))changed.add(id);
    updates.push(g.name+" · "+g.ids.length+" → "+(after.length<2?"dissolve":after.length));
    if(after.length<2){if(after[0])changed.add(after[0]);continue;}
    values.push([after.join(","),...g.tail].join("|"));
    if(after[0]!==g.ids[0])for(const id of after)changed.add(id);
    for(const id of after.slice(1))leaders.set(id,after[0]);
  }
  if(target==="new"){
    if(ids.length<2||/[|\r\n]/.test(name))throw Error("Choose at least two units and a valid formation name.");
    const label=name.trim()||prefix+(values.length+1);
    values.push(ids.join(",")+"|Local|"+label+"|LineAstern|1.5|OverrideSpawnPositions");
    updates.push(label+" · new formation of "+ids.length);
    for(const id of ids)changed.add(id);
    for(const id of ids.slice(1))leaders.set(id,ids[0]);
  }
  if(!updates.length)throw Error("No memberships would change.");
  for(let i=0;i<Math.max(groups.length,values.length);i++){
    if(values[i]!==groups[i]?.key.value)changes.push({section:mission.name,key:prefix+(i+1),value:values[i]??null});
  }
  if(groups.length!==values.length)changes.push({section:mission.name,key:count,value:String(values.length)});
  const point=(id:string)=>placement(find(doc,id),origin)?.point;
  for(const id of changed){
    const s=find(doc,id),leader=leaders.get(id);
    if(!s||/^true$/i.test(get(s,"LockPosition")))throw Error(id+" is missing or locked.");
    if(!get(s,"StationPosition"))continue;
    changes.push(leader?stationChange(doc,id,point(leader),point(id)):{section:id,key:"StationPosition",value:null});
  }
  return {changes,updates};
}
