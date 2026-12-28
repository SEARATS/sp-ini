import {field,parse,type IniSection} from "./ini";
import {point,type Vector} from "./entity-model";

const positions=["Position","RidePosition","SpawnPosition","RecoveryPosition","HoldPosition","ExitPosition"] as const;
export type TaxiKey=typeof positions[number];
export interface TaxiNode {
  name:string;
  positions:Partial<Record<TaxiKey,Vector>>;
  rotation?:number;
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
export interface TaxiLayout {nodes:TaxiNode[]; paths:TaxiPath[]}

function requireValue(ok:unknown,message:string):asserts ok {
  if (!ok) throw Error(message);
}

// Only edit literal, locally defined sections. A resolved preview can contain
// inherited or repeated keys which don't have a unique writable source.
export function taxiLayout(doc:ReturnType<typeof parse>):TaxiLayout | undefined {
  const sections=new Map<string,IniSection>();
  for (const section of doc.sections) {
    const name=section.name.toLowerCase();
    if (!/^(flightdeck|(?:taxipoint|taxipath|elevator|launchpoint|recoverypoint)[1-9]\d*)$/.test(name)) continue;
    requireValue(!sections.has(name),"Duplicate section ["+section.name+"].");
    sections.set(name,section);
  }
  const deck=sections.get("flightdeck");
  if (!deck) return;
  function get(section:IniSection,key:string) {
    const entries=section.keys.filter(k=>k.name.toLowerCase()===key.toLowerCase());
    requireValue(entries.length<2 && !entries[0]?.repeated,"Expand repeated "+key+" in ["+section.name+"] before editing.");
    return entries[0]?.value;
  }
  function numbered(kind:string) {
    const count=Number(get(deck,"NumberOf"+kind+"s")??0);
    requireValue(Number.isSafeInteger(count) && count>=0 && count<=sections.size,"Check NumberOf"+kind+"s in [FlightDeck].");
    return Array.from({length:count},(_,i)=>{
      const name=kind+(i+1), section=sections.get(name.toLowerCase());
      requireValue(section,"Missing local section ["+name+"].");
      return section;
    });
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
      nodes.push(node);
    }
  }
  const names=new Map(nodes.map(n=>[n.name.toLowerCase(),n.name]));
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
  return {nodes,paths};
}

export function taxiEdits(text:string,next:TaxiLayout) {
  const doc=parse(text),base=taxiLayout(doc);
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
      if (k) edits.push({line:k.line,start:k.valueStart,length:k.value.length,value});
      else insert.push(key+"="+value);
    }
    if (create) append.push(...insert);
    else if (insert.length) edits.push({line:s.line,start:doc.lines[s.line].length,length:0,value:eol+insert.join(eol)});
  }
  const counts:Record<string,string>={};
  let points=base.nodes.filter(n=>/^taxipoint/i.test(n.name)).length;
  requireValue(next.nodes.length>=base.nodes.length && next.paths.length>=base.paths.length,"Missing original sections.");
  next.nodes.forEach((node,i)=>{
    const old=base.nodes[i], name=old?.name??("TaxiPoint"+(++points));
    requireValue(node.name===name,"Invalid taxi point number.");
    const changes:Record<string,string>={};
    for (const key of positions) {
      const before=old?.positions[key];
      if (!before && (old || key!=="Position")) continue;
      const xyz=node.positions[key];
      requireValue(valid(xyz),"Invalid "+key+" in "+name+".");
      if (xyz.join()!==before?.join()) changes[key]=xyz.join();
    }
    if (old?.rotation!==undefined && node.rotation!==old.rotation) {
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
  if (next.nodes.length>base.nodes.length) counts.NumberOfTaxiPoints=String(points);
  if (next.paths.length>base.paths.length) counts.NumberOfTaxiPaths=String(next.paths.length);
  write("FlightDeck",counts);
  if (append.length) {
    const line=doc.lines.length-1;
    edits.push({line,start:doc.lines[line].length,length:0,value:eol+append.join(eol)+eol});
  }
  return edits;
}
