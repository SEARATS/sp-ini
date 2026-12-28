import {field,parse,type IniSection} from "./ini";
import {point,type Vector} from "./entity-model";
import {airKeys,departureKeys,propertyNames,routePoints,stationType,stationTypes,type DeckValues,type DeckZone,type deckFields} from "./deck-fields";

const positions=["Position","RidePosition","SpawnPosition","RecoveryPosition","HoldPosition","ExitPosition","HelicopterRidePosition","HelicopterRecoveryPosition"] as const;
export type TaxiKey=typeof positions[number];
export interface TaxiNode {
  name:string;
  positions:Partial<Record<TaxiKey,Vector>>;
  rotation?:number;
  settings?:DeckValues;
}
export interface TaxiPath {
  name:string;
  from:string;
  to:string;
  waypoints:Vector[];
  slow:boolean;
  backwards:boolean;
  queue:boolean;
  clearance:number;
}
export interface TaxiLayout {
  nodes:TaxiNode[]; paths:TaxiPath[]; zones:DeckZone[]; settings:DeckValues;
  counts:Record<string,number>; newDeck?:boolean; hifr?:DeckValues; helicopter?:boolean;
}
export function emptyDeck():TaxiLayout {
  return {nodes:[],paths:[],zones:[],settings:{},counts:{},newDeck:true};
}

function requireValue(ok:unknown,message:string):asserts ok {
  if (!ok) throw Error(message);
}

// Only edit literal, locally defined sections. A resolved preview can contain
// inherited or repeated keys which don't have a unique writable source.
export function taxiLayout(doc:ReturnType<typeof parse>):TaxiLayout | undefined {
  const sections=new Map<string,IniSection>();
  for (const section of doc.sections) {
    const name=section.name.toLowerCase();
    if (!/^(flightdeck|hifr|(?:deckzone|taxipoint|taxipath|elevator|launchpoint|recoverypoint)[1-9]\d*)$/.test(name)) continue;
    requireValue(!sections.has(name),"Duplicate section ["+section.name+"].");
    sections.set(name,section);
  }
  const deck=sections.get("flightdeck");
  const refuel=sections.get("hifr");
  if(!deck)return refuel&&!doc.modifiers.length?{...emptyDeck(),hifr:settings(refuel,"HIFR")}:undefined;
  function get(section:IniSection,key:string) {
    const entries=section.keys.filter(k=>k.name.toLowerCase()===key.toLowerCase());
    requireValue(entries.every(k=>!k.repeated && k.value===entries[0].value),"Resolve repeated "+key+" in ["+section.name+"] before editing.");
    return entries[0]?.value;
  }
  const counts:Record<string,number>={};
  function numbered(kind:string) {
    const count=Number(get(deck,"NumberOf"+kind+"s")??0);
    requireValue(Number.isSafeInteger(count) && count>=0 && count<=sections.size,"Check NumberOf"+kind+"s in [FlightDeck].");
    return Array.from({length:count},(_,i)=>{
      const name=kind+(i+1), section=sections.get(name.toLowerCase());
      requireValue(section,"Missing local section ["+name+"].");
      return section;
    });
  }
  function settings(s:IniSection,kind:keyof typeof deckFields) {
    const options=propertyNames(kind),values:DeckValues={};
    for (const k of s.keys) {
      if (!/^[a-z]\w*$/i.test(k.name) || /^(?:NumberOf(?:Points|Elevators|LaunchPoints|RecoveryPoints|TaxiPoints|TaxiPaths|DeckZones)|Point\d+|Position|(?:Spawn)?Rotation|(?:Hold|Exit|Spawn|Ride|Recovery|HelicopterRide|HelicopterRecovery)Position)$/i.test(k.name)) continue;
      const name=options.find(key=>key.toLowerCase()===k.name.toLowerCase())??k.name;
      if (!Object.hasOwn(values,name)) values[name]=k.value;
    }
    return values;
  }
  const nodes:TaxiNode[]=[],paths:TaxiPath[]=[];
  for (const kind of ["Elevator","LaunchPoint","RecoveryPoint","TaxiPoint"]) {
    for (const s of numbered(kind)) {
      const node:TaxiNode={name:s.name,positions:{}};
      const elevator=kind==="Elevator";
      if (elevator && /^true$/i.test(get(s,"Unused"))) continue;
      for (const key of positions) {
        const value=get(s,key);
        if (!value) continue;
        const xyz=point(value);
        requireValue(xyz,"Check "+key+" in ["+s.name+"].");
        node.positions[key]=xyz;
      }
      if (!(elevator ? node.positions.RidePosition || node.positions.SpawnPosition : node.positions.Position)) continue;
      const rotation=get(s,elevator ? "SpawnRotation" : "Rotation");
      if (rotation && Number.isFinite(Number(rotation))) node.rotation=Number(rotation);
      const values=settings(s,stationType(s.name));
      if (Object.keys(values).length) node.settings=values;
      nodes.push(node);
    }
  }
  const names=new Map(nodes.map(n=>[n.name.toLowerCase(),n.name]));
  // Preserve occupied ordinals for inactive elevators without renumbering the rest.
  for (const kind of stationTypes) {
    const skipped=Number(get(deck,"NumberOf"+kind+"s")??0)-nodes.filter(n=>stationType(n.name)===kind).length;
    if (skipped) counts[kind]=skipped;
  }
  for (const s of numbered("TaxiPath")) {
    const from=names.get(get(s,"From")?.toLowerCase()),to=names.get(get(s,"To")?.toLowerCase());
    requireValue(from && to,"Check From and To in ["+s.name+"].");
    const via=get(s,"Waypoints");
    const waypoints=via ? via.split("|").map(point) : [];
    const clearance=Number(get(s,"QueueClearance")||0);
    requireValue(waypoints.every(Boolean) && Number.isFinite(clearance),"Check Waypoints and QueueClearance in ["+s.name+"].");
    const flag=(key:string)=>/^true$/i.test(get(s,key));
    paths.push({name:s.name,from,to,waypoints,slow:flag("IsSlow"),backwards:flag("IsBackwards"),queue:flag("AllowQueue"),clearance});
  }
  // Some units declare a zone count with no zone definitions. Keep that
  // count unchanged until the author explicitly draws the first zone.
  const zoneSections=[...sections.keys()].some(k=>k.startsWith("deckzone"))?numbered("DeckZone"):[];
  const zones=zoneSections.map(s=>{
    const count=Number(get(s,"NumberOfPoints"));
    requireValue(Number.isInteger(count) && count>=3 && count<=s.keys.length,"Check NumberOfPoints in "+s.name+".");
    const points=Array.from({length:count},(_,i)=>point(get(s,"Point"+(i+1))));
    requireValue(points.every(Boolean),"Check points in "+s.name+".");
    return {name:s.name,points,settings:settings(s,"DeckZone")};
  });
  return {nodes,paths,zones,counts,settings:settings(deck,"FlightDeck"),...(refuel?{hifr:settings(refuel,"HIFR")}:{})};
}

export function taxiEdits(text:string,next:TaxiLayout) {
  const doc=parse(text),base=taxiLayout(doc)??(next.newDeck && !doc.modifiers.length ? emptyDeck():undefined);
  requireValue(base,"No local flight deck.");
  const sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
  const edits:{line:number;start:number;length:number;value:string}[]=[];
  const eol=text.match(/\r\n?|\n/)?.[0]??"\n";
  const append:string[]=[];
  const valid=(p:Vector)=>Array.isArray(p) && p.length===3 && p.every(Number.isFinite);
  function write(name:string,fields:Record<string,string>,create=false) {
    const s=sections.get(name.toLowerCase());
    if (create) {
      requireValue(!s,"["+name+"] already exists outside the deck count.");
      append.push("","["+name+"]");
    }
    const insert:string[]=[];
    for (const [key,value] of Object.entries(fields)) {
      const k=field(s,key.toLowerCase());
      if (k) {
        for (const entry of s.keys.filter(e=>e.name.toLowerCase()===key.toLowerCase())) {
          requireValue(!entry.repeated && entry.value===k.value,"Ambiguous "+key+" in "+name+".");
          if (value===undefined) edits.push({line:entry.line,start:entry.start,length:entry.valueStart+entry.value.length-entry.start,value:""});
          else edits.push({line:entry.line,start:entry.valueStart,length:entry.value.length,value});
        }
      }
      else insert.push(key+"="+value);
    }
    if (create) append.push(...insert);
    else if (insert.length) edits.push({line:s.line,start:doc.lines[s.line].length,length:0,value:eol+insert.join(eol)});
  }
  function changed(kind:keyof typeof deckFields,before:DeckValues={},after:DeckValues={}) {
    const result:DeckValues={},allowed=propertyNames(kind);
    for (const [key,value] of Object.entries(after)) {
      if (before[key]===value) continue;
      const numbered=kind==="FlightDeck" && /^FlightDeck_AccountableAmmunitionCategory_[1-9]\d*$/.test(key) ||
        kind==="LaunchPoint" && /^LaunchProfileCurveKey[1-9]\d*(?:InTangent|OutTangent)?$/.test(key);
      requireValue((Object.hasOwn(before,key)||allowed.includes(key)||numbered) && typeof value==="string" &&
        !/[\r\n#;]|\x2f\x2f/.test(value),"Invalid "+key+" in "+kind+".");
      if (airKeys.includes(key)) {
        const coords=routePoints(value);
        requireValue(!departureKeys.includes(key) || coords.length<=1,"Only one initial waypoint is allowed.");
      }
      result[key]=value;
    }
    for (const key of Object.keys(before)) if (!Object.hasOwn(after,key)) result[key]=undefined;
    return result;
  }
  if(next.hifr){
    const changes=changed("HIFR",base.hifr,next.hifr);
    for(const [key,value] of Object.entries(changes)){
      if(value===undefined)continue;
      if(["Connection","Pickup","Station"].includes(key))requireValue(point(value),"Enter X,Y,Z for HIFR "+key+".");
      if(key==="Rate")requireValue(+value>=.1&&+value<=10,"HIFR rate must be between 0.1 and 10.");
      if(key==="MaxSeaState")requireValue(/^[0-6]$/.test(value),"HIFR sea state must be between 0 and 6.");
    }
    if(Object.keys(changes).length)write("HIFR",changes,!base.hifr);
  }
  const counts=changed("FlightDeck",base.settings,next.settings);
  const numbers=Object.fromEntries(stationTypes.map(kind=>[kind,(base.counts[kind]??0)+base.nodes.filter(n=>stationType(n.name)===kind).length]));
  requireValue(next.nodes.length>=base.nodes.length && next.paths.length>=base.paths.length,"Missing original sections.");
  next.nodes.forEach((node,i)=>{
    const old=base.nodes[i],kind=stationType(node.name);
    requireValue(kind,"Invalid station type.");
    if (!old) counts["NumberOf"+kind+"s"]=String(++numbers[kind]);
    const name=old?.name??(kind+numbers[kind]);
    requireValue(node.name===name,"Invalid station number.");
    const changes=changed(kind,old?.settings,node.settings);
    requireValue(kind==="Elevator" ? node.positions.SpawnPosition || node.positions.RidePosition : node.positions.Position,"Missing position for "+name+".");
    for (const key of positions) {
      const before=old?.positions[key];
      const xyz=node.positions[key];
      if (!before && !xyz) continue;
      if (before && !xyz) {changes[key]=undefined;continue;}
      requireValue(valid(xyz),"Invalid "+key+" in "+name+".");
      if (xyz.join()!==before?.join()) changes[key]=xyz.join();
    }
    if (node.rotation!==old?.rotation) {
      requireValue(Number.isFinite(node.rotation),"Invalid rotation.");
      changes[/^elevator/i.test(name)?"SpawnRotation":"Rotation"]=String(node.rotation);
    }
    write(name,changes,!old);
  });
  const names=new Set(next.nodes.map(n=>n.name));
  next.paths.forEach((path,i)=>{
    const old=base.paths[i], name=old?.name??"TaxiPath"+(i+1);
    requireValue(path.name===name && names.has(path.from) && names.has(path.to) && path.from!==path.to,
      "Choose two different endpoints for "+name+".");
    requireValue(Array.isArray(path.waypoints) && path.waypoints.every(valid) && Number.isFinite(path.clearance),"Invalid values in "+name+".");
    const changes:Record<string,string>={};
    if (old?.from!==path.from) changes.From=path.from;
    if (old?.to!==path.to) changes.To=path.to;
    if (JSON.stringify(path.waypoints)!==JSON.stringify(old?.waypoints??[]))
      changes.Waypoints=path.waypoints.map(p=>p.join()).join("|");
    for (const [key,id] of [["IsSlow","slow"],["IsBackwards","backwards"],["AllowQueue","queue"]] as const) {
      requireValue(typeof path[id]==="boolean","Invalid "+key+".");
      if ((old?.[id]??false)!==path[id]) changes[key]=path[id]?"True":"False";
    }
    if ((old?.clearance??0)!==path.clearance) changes.QueueClearance=String(path.clearance);
    write(name,changes,!old);
  });
  requireValue(next.zones.length>=base.zones.length,"Missing original deck zone.");
  next.zones.forEach((z,i)=>{
    const old=base.zones[i],name=old?.name??"DeckZone"+(i+1);
    requireValue(z.name===name && z.points.length>=3 && z.points.every(valid),"A deck zone needs at least three points.");
    const changes=changed("DeckZone",old?.settings,z.settings);
    if (old?.points.length!==z.points.length) changes.NumberOfPoints=String(z.points.length);
    for (let j=0;j<Math.max(old?.points.length??0,z.points.length);j++) {
      if (z.points[j]?.join()!==old?.points[j]?.join()) changes["Point"+(j+1)]=z.points[j]?.join();
    }
    write(name,changes,!old);
  });
  if (next.zones.length!==base.zones.length) counts.NumberOfDeckZones=String(next.zones.length);
  if (next.paths.length>base.paths.length) counts.NumberOfTaxiPaths=String(next.paths.length);
  if(!base.newDeck||Object.keys(counts).length)write("FlightDeck",counts,base.newDeck);
  if (append.length) {
    const line=doc.lines.length-1;
    edits.push({line,start:doc.lines[line].length,length:0,value:eol+append.join(eol)+eol});
  }
  return edits;
}
