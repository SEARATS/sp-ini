import {readSystemLinks,type SystemLinks} from "./system-links";
import type {PreviewColor} from "./preview-colors";
import { colliderLists, field, parse, sectionDetail, type IniSection, type IniSource } from "./ini";
import { submodelOrder } from "./submodel-order";
import { elevatorRidePath } from "./elevator-motion";
import type { FlightDeckLayout } from "./flight-traffic";

export type Vector = [number, number, number];
export interface ElevatorPose {
  time:number; position:Vector; rotation:Vector; linear?:boolean; vectorPosition?:boolean; quaternionRotation?:boolean;
}
export interface DoorTrack {part:string; steps:ElevatorPose[]}
export interface HangarDoors {id:string; open:DoorTrack[]; close:DoorTrack[]}
export type DoorMotion="open"|"close";
export function doorDuration(doors:HangarDoors,motion:DoorMotion) {
  return Math.max(0,...doors[motion].map(track=>track.steps.at(-1).time));
}
export interface EntityElevator {
  name:string; part?:string; doors?:HangarDoors; raise:ElevatorPose[]; lower:ElevatorPose[]; raisedRide?:Vector;
}
export type SpinAxis = "x" | "y" | "z";
export type EntitySpin = {part:string} & (
  {axis:SpinAxis; rpm:number} |
  {shaft:1 | -1} |
  {aircraftProp:"idle"; axis:SpinAxis; direction:1 | -1; inFlight:boolean} |
  {aircraftProp:"flight"}
);
export type ObjectGroup = "Sensors" | "Weapons" | "Decoys" | "Combat systems" | "Ship systems" | "Flight deck" | "Magazines";
export const deckZoneTypes=["Deck","Runway","Parking","NoPark"] as const;
type DeckZoneType=typeof deckZoneTypes[number];
export interface EntityObject {
  connections?:SystemLinks;
  zone?: {type:DeckZoneType; points:Vector[]};
  id: string; name: string; group: ObjectGroup; system?: string; source?: IniSource;
  anchor?: string; position?: Vector; heading?:number; placement: string;
  firingArcs?: string; elevationArc?: string; viewArcs?: string;
  unitRelativeView?: boolean; mountRotation?: Vector;
  route?: {kind:"taxiPaths" | "airPaths"; points:Vector[]; runwayExit?:Vector; taxiEnd?:number; queueClearance?:number; elevator?:string; operation?:"launch"|"recovery"; taxiSpeed?:"forward"|"backward"|"slow"; from?:string; to?:string; types?:string[]; arrivals?:string[]; ride?:{start:number; end:number}};
}
export function recoveryExit(start:Vector,exit?:Vector) {
  if (exit?.some(Boolean) && Math.hypot(start[0]-exit[0],start[1]-exit[1],start[2]-exit[2])>0.14880937) return exit;
}
export function visibleRoutePoints(route:EntityObject["route"]) {
  const points=route?.taxiEnd===undefined ? route?.points : route.points.slice(0,route.taxiEnd+1);
  return route?.runwayExit ? [points[0],route.runwayExit,...points.slice(1)] : points;
}
export interface EntityPart {
  id: string; name: string; parent?: string; geometry?: number; texture?: number;
  collider: boolean; inactiveReason?:string; primitive?: "box" | "sphere"; visible: boolean;
  position: Vector; rotation: Vector; scale: Vector;
  source?: IniSource; meshName?: string; materialName?: string; blurHash?: string;
  paint?: {color:string; uri?:string; stock?:{shader:string; references:Record<string,string>}};
  missingDiffuse?: boolean;
  inheritedKeys?:boolean;
  castShadows?:boolean;
  meshRole?: PreviewColor;
  referencedBy?: string[];
  hullCollider?: boolean;
  meshCollider?: boolean;
  kinematic?: boolean;
}
export interface EntityScene {
  hull?:ReturnType<typeof import("./hull-lift").hullPhysics>;
  notes?:import("./preview-notes").PreviewNote[];
  particles?:import("./entity-particles").EntityEmitter[];
  flightDeck?:FlightDeckLayout;
  parts: EntityPart[];
  elevators?: EntityElevator[];
  aircraftClips?: {label:string;tracks:DoorTrack[]}[];
  spins?: EntitySpin[];
  objects?: EntityObject[];
  geometry: {positions: string; uvs: string; normals?:string}[];
  textures: {png:string; alpha:"opaque"|"cutout"|"blend"}[];
  warnings: string[];
  dependencies?:string[];
}
export type EntityChunk =
  | {kind:"parts"; parts:EntityPart[]}
  | {kind:"geometry"; part:string; index:number; blurHash?:string; digest?:string; data?:EntityScene["geometry"][number]}
  | {kind:"texture"; part:string; index:number; digest?:string; data?:EntityScene["textures"][number]};
export type EntityProgress = EntityChunk | {kind:"watch";uri:string} | {kind:"resolving";message?:string} |
  {kind:"choices";choices:{entity:string;appearance?:string;loadout?:string;loadouts?:{id:string;label:string}[];modelSources:import("./entity-resources").ModelSourceChoice[]}};
export {field};
export const deckPointSection = /^(elevator|launchpoint|recoverypoint|taxipoint)\d+$/i;

export function point(text:string | undefined):Vector | undefined {
  const coords = text?.split(",").map(v=>v.trim() ? Number(v) : NaN);
  if (coords?.length===3 && coords.every(Number.isFinite)) return coords as Vector;
}

function airborneRoutes(sections:Map<string,IniSection>, anchor:string | undefined) {
  const deck = sections.get("flightdeck"), routes:EntityObject[] = [];
  if (!deck || !anchor) return routes;
  // FlightDeck and RecoveryPoint use different vertical conversions in the game.
  const mile = 27.559496, holdFoot = 0.00453571, circuitFoot = mile * 0.000189394;
  function waypoints(text:string | undefined, foot:number):Vector[] {
    const points = text?.split("|").map(point);
    return points?.every(Boolean) ? points.map(([x,y,z])=>[x*mile,y*foot,z*mile]) : [];
  }
  function add(section:IniSection, label:string, points:Vector[], types:string[]) {
    routes.push({id:"object:"+section.name.toLowerCase()+"/"+label.toLowerCase(),name:section.name+" · "+label,
      group:"Flight deck",source:section.source,anchor,position:points[0],placement:label,
      route:{kind:"airPaths",points,types,to:section===deck ? undefined : section.name.toLowerCase()}});
  }
  for (const key of ["HoldWaypoints","LargeHoldWaypoints","HelicopterHoldWaypoints"]) {
    const points = waypoints(field(deck,key.toLowerCase())?.value,holdFoot);
    if (points.length) add(deck,key,points.length>1 ? [...points,points[0]] : points,key==="HelicopterHoldWaypoints" ? ["helicopter"] : ["plane","stol","vtol"]);
  }
  const count = Number(field(deck,"numberofrecoverypoints")?.value ?? 0);
  for (const section of sections.values()) {
    const index = /^recoverypoint([1-9]\d*)$/i.exec(section.name);
    if (!index || Number(index[1])>count) continue;
    const touchdown = point(field(section,"position")?.value);
    if (!touchdown) continue;
    const [x,y,z] = touchdown;
    const types = (field(section,"allowedtype")?.value ?? "").toLowerCase().split(",").map(type=>type.trim());
    const plane = types.includes("plane") || types.includes("stol");
    const circuit = field(section,"circuitwaypoints")?.value;
    if (plane) {
      const yaw = Number(field(section,"rotation")?.value ?? 0)*Math.PI/180;
      if (Number.isFinite(yaw)) {
        // Approach.CreateWaypoints lays out four fixes behind the recovery point.
        const final:Vector[] = [1,0.75,0.5,0.25].map(f=>{
          const distance = f*2*mile;
          return [x-distance*Math.sin(yaw),y+distance*Math.tan(3.5*Math.PI/180),z-distance*Math.cos(yaw)];
        });
        add(section,"Fixed-wing approach",[...waypoints(circuit,circuitFoot),...final,touchdown],["plane","stol","vtol"]);
        const large = field(section,"largecircuitwaypoints")?.value;
        if (large && large!==circuit) add(section,"Large aircraft approach",[...waypoints(large,circuitFoot),...final,touchdown],["plane","stol","vtol"]);
      }
    }
    if (types.includes("helicopter") || (!plane && types.includes("vtol"))) {
      const [dx,dy,dz] = point(field(section,"exitposition")?.value) ?? [-0.0744,0.372,-0.0744];
      const final:Vector[] = [[x+dx,y+dy,z+dz],touchdown];
      const heli = field(section,"helicoptercircuitwaypoints")?.value ?? circuit;
      const shared = types.includes("helicopter") && !plane && types.includes("vtol") && heli===circuit;
      if (types.includes("helicopter")) add(section,shared ? "Helicopter / VTOL approach" : "Helicopter approach",[...waypoints(heli,circuitFoot),...final],shared ? ["helicopter","vtol"] : ["helicopter"]);
      if (!plane && types.includes("vtol") && !shared)
        add(section,"VTOL approach",[...waypoints(circuit,circuitFoot),...final],["vtol"]);
    }
  }
  return routes;
}

function taxiRoute(section:IniSection, sections:Map<string,IniSection>, lifts:ReadonlyMap<string,EntityElevator>) {
  function endpoint(key:"from" | "to") {
    const name = field(section,key)?.value.toLowerCase();
    const target = sections.get(name);
    if (!target) return;
    const endpoint=/^(elevator|launchpoint|recoverypoint|taxipoint)([1-9]\d*)$/.exec(name);
    if (!endpoint) return;
    const count=field(sections.get("flightdeck"),"numberof"+endpoint[1]+"s")?.value;
    if (count!==undefined && /^\d+$/.test(count) && Number(endpoint[2])>Number(count)) return;
    if (/^elevator\d+$/i.test(name)) {
      const recovery = key==="to" && field(target,"recoveryposition");
      const raised=lifts.get(name)?.raisedRide;
      if (key==="from" && raised) return raised;
      const p = point((recovery || field(target,"rideposition") || field(target,"spawnposition"))?.value ?? "0,0,0");
      const origin = field(section,"from")?.value.toLowerCase();
      if (p && key==="to" && /^recoverypoint\d+$/.test(origin)) {
        const touchdown = point(field(sections.get(origin),"position")?.value);
        if (touchdown) p[1] = touchdown[1];
      }
      return p;
    }
    if (/^(launchpoint|recoverypoint|taxipoint)\d+$/i.test(name)) return point(field(target,"position")?.value);
  }
  const via = field(section,"waypoints")?.value;
  const points = [endpoint("from"),...(via ? via.split("|").map(point) : []),endpoint("to")];
  if (!points.every(p=>p!==undefined)) return;
  return points;
}

// Several recovery points can share the final taxi segment. Each retains its own deck height.
function recoveryOrigins(from:string, incoming:Map<string,string[]>, sections:Map<string,IniSection>) {
  const found:IniSection[]=[], visited=new Set<string>(), pending=[from];
  while (pending.length) {
    const id=pending.pop();
    if (visited.has(id)) continue;
    visited.add(id);
    const s=sections.get(id);
    if (!s) continue;
    const index=/^recoverypoint([1-9]\d*)$/.exec(id);
    if (index && Number(index[1])<=Number(field(sections.get("flightdeck"),"numberofrecoverypoints")?.value ?? 0)) found.push(s);
    else if (/^taxipoint\d+$/.test(id)) for (const prior of incoming.get(id) ?? []) pending.push(prior);
  }
  return found;
}

function hangarRoutes(elevator:IniSection, origins:IniSection[], lift:EntityElevator | undefined, parts:Map<string,EntityPart>) {
  const routes=new Map<string,{label:string; points:Vector[]; destination:string; arrivals:string[]; rideEnd?:number}>();
  const get=(key:string)=>field(elevator,key)?.value;
  const parkingKey=get("despawnposition")===undefined ? "SpawnPosition" : "DespawnPosition";
  const parking=point(get(parkingKey.toLowerCase()) ?? "0,0,0");
  const generic=get("recoveryposition") ?? get("rideposition") ?? get("spawnposition") ?? "0,0,0";
  const expectsMotion=!/^(?:none|false|)$/i.test(get("movedownanimation") ?? "") && !/^dummy$/i.test(get("mesh") ?? "");
  const platform=lift && parts.get(lift.part);
  for (const origin of origins) {
    const associated=field(origin,"associatedelevators")?.value.split(",");
    if (!associated?.some(index=>"elevator"+index.trim()===elevator.name.toLowerCase())) continue;
    const touchdown=point(field(origin,"position")?.value);
    if (!touchdown) continue;
    const types=(field(origin,"allowedtype")?.value ?? "").toLowerCase().split(",").map(t=>t.trim());
    const candidates:{label:string;position:string}[]=[];
    if (types.some(t=>["plane","stol","vtol"].includes(t))) candidates.push({label:origin.name,position:generic});
    if (types.includes("helicopter")) candidates.push({label:origin.name+" · Helicopter",position:get("helicopterrecoveryposition") ?? generic});
    for (const candidate of candidates) {
      const board=point(candidate.position);
      if (!board) continue;
      board[1]=touchdown[1];
      const key=board.join(",");
      const helicopter=candidate.label!==origin.name;
      const arrivals=types.filter(t=>(t==="helicopter")===helicopter).map(t=>origin.name.toLowerCase()+"/"+t);
      if (routes.has(key)) { routes.get(key).arrivals.push(...arrivals); continue; }
      const ride=platform && elevatorRidePath(board,platform,parts,lift.lower,"path");
      const rideEnd=ride && ride.length-1;
      const points=ride ?? [board];
      let destination="";
      if (parking && (ride || !expectsMotion)) {
        if (parking.some((v,i)=>Math.abs(v-points.at(-1)[i])>1e-9)) points.push(parking);
        destination=parkingKey+"="+parking.join(",");
      }
      routes.set(key,{label:candidate.label,points,destination,arrivals,rideEnd});
    }
  }
  return [...routes.values()];
}

export function expandEntityIni(text: string, uri?: string) {
  const doc = parse(text), output: string[] = [];
  const originalLines: number[] = [];
  function emit(line: number, value = doc.lines[line]) {
    output.push(value);
    originalLines.push(line);
  }
  let start = 0;
  for (const repeat of doc.modifiers.filter(m => m.name === "repeat")) {
    const end = doc.modifiers.find(m => m.line > repeat.line && m.name === "end");
    if (!end || repeat.line < start) throw Error("Invalid #!repeat block at line " + (repeat.line + 1));
    const vars = new Map([...repeat.args.matchAll(/(\w+)=([^\s;#]+)/g)].map(m => [m[1], m[2].split("|")]));
    const count = Math.max(0,...Array.from(vars.values(), v => v.length));
    if (!count || [...vars.values()].some(v => v.length !== 1 && v.length !== count))
      throw Error("Mismatched #!repeat values at line " + (repeat.line + 1));
    if (output.length + count * (end.line-repeat.line) > 200000) throw Error("Entity preview repeat expansion is too large.");
    for (; start < repeat.line; start++) emit(start);
    for (let i = 0; i < count; i++) for (let line = repeat.line+1; line < end.line; line++) {
      emit(line,doc.lines[line].replace(/\{(\w+)\}/g, (match,key) => vars.get(key)?.[i] ?? vars.get(key)?.[0] ?? match));
    }
    start = end.line+1;
  }
  const expanded = start ? parse(output.concat(doc.lines.slice(start)).join("\n")) : doc;
  const authoredLine=(line:number)=>originalLines[line] ?? start+line-output.length;
  if (uri) for (const section of expanded.sections) {
    const line = authoredLine(section.line);
    const header = doc.lines[line].trimStart().split("]",1)[0].slice(1);
    section.source = {uri,line,header};
    for (const key of section.keys) {
      const keyLine=authoredLine(key.line);
      key.source={uri,header,line:keyLine,property:{headerLine:line,name:doc.lines[keyLine].split("=",1)[0].trim()}};
    }
    const detail=sectionDetail(section);
    if (detail) section.source.detail=detail;
  }
  return expanded;
}

export const systemMeshKey=/^(?:mount|containerbase|(?:gun|container)\d+)$/i;

// A direct INI can draw its own primitive colliders before the game index is ready.
// Inherited definitions need the server to resolve their parents first.
export function localColliderParts(text:string) {
  if (!/^\s*\[colliders\]/im.test(text)) return;
  const doc=parse(text);
  if (doc.modifiers.length || !doc.sections.some(s=>/^models$/i.test(s.name))) return;
  const parts=entityParts(doc,new Set()).map(d=>d.part);
  if (parts.some(p=>p.primitive)) return parts;
}

export function entityParts(doc: ReturnType<typeof parse>, warnings: Set<string>) {
  const sections = new Map(doc.sections.map(s => [s.name.toLowerCase(),s]));
  const models = sections.get("models");
  if (!models) throw Error("This INI has no [Models] section to preview.");
  const hull = field(models,"resourcesmesh") || field(models,"mesh") || field(models,"assetbundlemesh");
  const hullColliders = new Set(models.keys.filter(key=>/^(resources|assetbundle)meshhullcollider$/i.test(key.name))
    .map(key=>key.value.toLowerCase()));
  const inactive=new Map<string,string>();
  const registrations=sections.get("colliders");
  if (registrations && !doc.modifiers.length && !registrations.keys.some(k=>k.repeated) &&
      doc.sections.filter(s=>/^colliders$/i.test(s.name)).length===1) {
    const active=new Set<string>();
    for (const list of colliderLists) {
      const counts=registrations.keys.filter(k=>k.name.toLowerCase()===list.count.toLowerCase());
      const count=counts.length===1 && /^\d+$/.test(counts[0].value) ? counts[0] : undefined;
      for (const k of registrations.keys) {
        const match=list.keys.exec(k.name);
        if (!match) continue;
        const id=k.value.toLowerCase();
        if (count && Number(match[1])>Number(count.value))
          inactive.set(id,"Inactive: "+k.name+" exceeds "+count.name+"="+count.value);
        else active.add(id);
      }
    }
    for (const id of active) inactive.delete(id);
  }
  const list = [{section:models,root:true,collider:false,meshCollider:false,inactiveReason:undefined}];
  const seen = new Set([models.name.toLowerCase()]);
  for (const [section, keys, collider] of [
    [sections.get("submodels") || models, sections.has("submodels") ? /./ : /^submodel(?:\d|_)/i, false],
    [sections.get("colliders"), /^(?:mesh)?collider\d+$/i, true]
  ] as const) for (const entry of section?.keys || []) {
    if (!keys.test(entry.name)) continue;
    const id = entry.value.toLowerCase();
    const target = sections.get(id);
    const inactiveReason=collider && !hullColliders.has(id) && !hullColliders.has(field(target,"collider")?.value.toLowerCase())
      ? inactive.get(id) : undefined;
    if (seen.has(id)) continue;
    seen.add(id);
    if (inactiveReason) warnings.add("["+entry.value+"] "+inactiveReason);
    if (target) list.push({section:target, root:false, collider,inactiveReason,meshCollider:collider && /^meshcollider\d+$/i.test(entry.name)});
    else warnings.add("Missing section ["+entry.value+"]");
  }
  const {late}=submodelOrder(doc);
  const parts = list.map(({section,root,collider,meshCollider,inactiveReason}) => {
    const mesh = root ? hull : field(section,collider ? "collider" : "mesh");
    const shape = collider && (mesh?.value || "Box").toLowerCase();
    const parent = field(section,"parent")?.value.toLowerCase();
    const lateParent=!collider && late.has(section.name.toLowerCase());
    if (lateParent) warnings.add("Parent ["+parent+"] loads after ["+section.name+"]. Attached to the model root.");
    function vector(key: string, fallback: Vector): Vector {
      const entry = field(section,key);
      if (!entry) return fallback;
      const numbers = point(entry.value);
      if (numbers) return numbers;
      warnings.add("Invalid "+key+" in ["+section.name+"]");
      return fallback;
    }
    const part: EntityPart = {
      id: section.name.toLowerCase(), name: root ? hull?.value || "Model" : section.name,
      parent: root ? undefined : lateParent || !parent || /^(rootobject|visibleparent)$/.test(parent) || parent === hull?.value.toLowerCase() ? "models" : parent,
      collider, source:section.source, meshName:mesh?.value, primitive: shape === "box" || shape === "sphere" ? shape : undefined,
      position: vector("position",[0,0,0]), rotation: vector("rotation",[0,0,0]), scale: root ? [1,1,1] : vector("scale",[1,1,1]),
      inactiveReason,visible: !inactiveReason && !/^false$/i.test(field(section,"isvisible")?.value || "")
    };
    if (section.source && section.keys.some(k=>k.source && k.source.uri!==section.source.uri)) part.inheritedKeys=true;
    if (/^false$/i.test(field(section,"castshadows")?.value || "")) part.castShadows = false;
    if (meshCollider) {
      part.meshCollider=true;
      if (/^true$/i.test(field(section,"kinematic")?.value ?? "")) part.kinematic=true;
    }
    if (collider) part.hullCollider = [section.name,mesh?.value].some(name => name &&
      (hullColliders.has(name.toLowerCase()) || /(?:^|[^a-z]|collider|coll|col)hull(?:$|[^a-z]|col)/i.test(name)));
    return {part, mesh, material:field(section,root ? "resourcesmaterial" : "material") || (root && field(section,"assetbundlematerial")) || undefined};
  });
  const byId = new Map(parts.map(({part}) => [part.id,part]));
  for (const section of doc.sections) {
    const role=/^WeaponSystem\d+$/i.test(section.name) ? "weapon" : /^SensorSystem\d+$/i.test(section.name) ? "sensor" : undefined;
    if (role) for (const key of section.keys.filter(k=>systemMeshKey.test(k.name))) {
      const name=key.value.toLowerCase(),part=byId.get(name);
      if (part && !part.collider && part.id!=="models" && name!=="dummy" && part.meshRole!=="weapon") part.meshRole=role;
    }
    // In a collider definition, Collider names the shape or mesh. Elsewhere it links to definitions.
    if (byId.get(section.name.toLowerCase())?.collider) continue;
    const refs = field(section,"collider")?.value;
    if (!refs) continue;
    for (const id of new Set(refs.split(",").map(value=>value.trim().toLowerCase()))) {
      const collider = byId.get(id);
      if (collider?.collider) (collider.referencedBy ??= []).push(section.name);
    }
  }
  for (const {part} of parts) {
    const ancestors = new Set([part.id]);
    let parent = part.parent;
    while (parent) {
      if (ancestors.has(parent) || !byId.has(parent)) {
        warnings.add("Unresolved parent of ["+part.name+"]: "+parent);
        part.parent = "models";
        break;
      }
      ancestors.add(parent);
      parent = byId.get(parent).parent;
    }
  }
  for (const {part} of parts) {
    if (part.collider || part.meshRole) continue;
    for (let parent=byId.get(part.parent); parent; parent=byId.get(parent.parent)) {
      if (parent.meshRole) { part.meshRole=parent.meshRole; break; }
    }
  }
  return parts;
}

/** An export snippet supplies the children of the implicit VisibleParent. */
export function exportRigScene(ini: string, geometry: ReadonlyMap<string, number>): EntityScene {
  const warnings = new Set<string>();
  const parts = entityParts(parse("[Models]\n" + ini), warnings).map(({part, mesh}) => {
    if (mesh && !part.primitive && !/^dummy$/i.test(mesh.value)) {
      part.geometry = geometry.get(mesh.value);
      if (part.geometry === undefined) warnings.add("Missing mesh " + mesh.value);
    }
    return part;
  });
  return {parts, geometry:[], textures:[], warnings:[...warnings]};
}

export function entityObjects(doc: ReturnType<typeof parse>, parts: EntityPart[], elevators:EntityElevator[] = []): EntityObject[] {
  const lifts = new Map(elevators.map(lift=>[lift.name.toLowerCase(),lift]));
  const anchors = new Map(parts.map(part => [part.id,part.id]));
  const root = parts.find(part => part.id === "models");
  if (root) anchors.set(root.name.toLowerCase(),root.id);
  const magazines = new Set(doc.sections.flatMap(section => (field(section,"associatedmagazine")?.value || "")
    .toLowerCase().split(",").map(name=>name.trim()).filter(Boolean)));
  const groups: [RegExp, ObjectGroup][] = [
    [/^SensorSystem\d+$/i,"Sensors"], [/^WeaponSystem\d+$/i,"Weapons"], [/^CombatSystem\d+$/i,"Combat systems"],
    [/^(?:ControlSystem|MainPowerSystem|(?:PropulsionSystem|RudderSystem)\d+)$/i,"Ship systems"],
    [/^DecoySystem\d+$/i,"Decoys"], [/^(?:FlightDeck|(?:LaunchPoint|RecoveryPoint|Elevator|TaxiPoint|TaxiPath|DeckZone)\d+)$/i,"Flight deck"],
    [/^Magazine\d+$/i,"Magazines"]
  ];
  const objects: EntityObject[] = [];
  const sections = new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
  const refuel=sections.get("hifr");
  if(refuel)for(const key of ["Connection","Pickup","Station"]){
    const position=point(field(refuel,key.toLowerCase())?.value);
    if(position)objects.push({id:"object:hifr/"+key.toLowerCase(),name:"HIFR · "+key,group:"Flight deck",
      source:refuel.source,position,anchor:root?.id,placement:key});
  }
  const taxiPaths = Number(field(sections.get("flightdeck"),"numberoftaxipaths")?.value ?? 0);
  const zoneCount = Number(field(sections.get("flightdeck"),"numberofdeckzones")?.value);
  const partById=new Map(parts.map(p=>[p.id,p]));
  const liftSegments=new Map<string,EntityObject>();
  function liftPath(section:IniSection,label:string,points:Vector[],operation:"launch"|"recovery",types:string[],arrivals?:string[]) {
    if (!points?.some(p=>p.some((v,i)=>Math.abs(v-points[0][i])>1e-9))) return;
    const elevator=section.name.toLowerCase(), key=JSON.stringify([elevator,label,points]);
    const prior=liftSegments.get(key)?.route;
    if (prior) {
      prior.types=[...new Set([...prior.types,...types])];
      if (arrivals) prior.arrivals=[...new Set([...prior.arrivals,...arrivals])];
      return;
    }
    const prefix="object:"+elevator+"/"+label.toLowerCase().replaceAll(" ","-");
    const suffix=arrivals?.[0] ?? types[0];
    const id=[...liftSegments.values()].some(row=>row.id===prefix) ? prefix+"/"+suffix : prefix;
    liftSegments.set(key,{id,name:section.name+" · "+label+(id===prefix ? "" : " · "+suffix),group:"Flight deck",source:section.source,
      position:points[0],anchor:root?.id,placement:label,route:{kind:"taxiPaths",points,elevator,operation,types,arrivals:arrivals?.slice()}});
  }
  const incoming=new Map<string,string[]>();
  for (const section of doc.sections) {
    const index=/^taxipath([1-9]\d*)$/i.exec(section.name);
    if (!index || Number(index[1])>taxiPaths) continue;
    const from=field(section,"from")?.value.toLowerCase(), to=field(section,"to")?.value.toLowerCase();
    if (!from || !to) continue;
    if (!incoming.has(to)) incoming.set(to,[]);
    incoming.get(to).push(from);
  }
  for (const section of doc.sections) {
    const magazine = magazines.has(section.name.toLowerCase()) || /magazine$/i.test(field(section,"moduletype")?.value || "");
    const group = magazine ? "Magazines" : groups.find(([pattern]) => pattern.test(section.name))?.[1];
    if (!group) continue;
    const obj: EntityObject = {id:"object:"+section.name.toLowerCase(),name:section.name,group,source:section.source,
      firingArcs:group==="Weapons" ? field(section,"firingarcs")?.value : undefined,
      elevationArc:group==="Weapons" ? field(section,"elevationarc")?.value : undefined,
      system:field(section,"systemname")?.value || field(section,"type")?.value,placement:"No spatial reference"};
    if(["Sensors","Weapons","Decoys","Magazines"].includes(group))obj.connections=readSystemLinks(section,systemMeshKey);
    const zoneIndex = /^deckzone(\d+)$/i.exec(section.name);
    if (zoneIndex) {
      if (!Number.isInteger(zoneCount) || Number(zoneIndex[1])<1 || Number(zoneIndex[1])>zoneCount) continue;
      const kind = field(section,"type")?.value.toLowerCase() ?? "deck";
      const type = deckZoneTypes.find(t=>t.toLowerCase()===kind);
      const count=Number(field(section,"numberofpoints")?.value);
      if (!type || !Number.isInteger(count) || count<3 || count>section.keys.length) continue;
      const points=Array.from({length:count},(_,i)=>point(field(section,"point"+(i+1))?.value));
      if (!points.every((v):v is Vector=>!!v)) continue;
      obj.zone={type,points};
      obj.position=points[0];
      obj.anchor=root?.id;
      obj.system = field(section,"name")?.value || type;
      obj.placement = type+" · "+points.length+" points";
      objects.push(obj);
      continue;
    }
    objects.push(obj);
    const taxi = /^taxipath([1-9]\d*)$/i.exec(section.name);
    if (taxi) {
      const from = field(section,"from")?.value, to = field(section,"to")?.value;
      const points = Number(taxi[1])<=taxiPaths && taxiRoute(section,sections,lifts);
      const origin=sections.get(from?.toLowerCase());
      const exit=origin && /^recoverypoint\d+$/i.test(origin.name) && point(field(origin,"exitposition")?.value);
      if (points) obj.route = {kind:"taxiPaths",points,runwayExit:recoveryExit(points[0],exit || undefined),
        queueClearance:/^true$/i.test(field(section,"allowqueue")?.value) ? Number(field(section,"queueclearance")?.value) || 0 : undefined,
        taxiSpeed:/^true$/i.test(field(section,"isbackwards")?.value) ? "backward" :
        /^true$/i.test(field(section,"isslow")?.value) ? "slow" : "forward",from:from.toLowerCase(),to:to.toLowerCase()};
      obj.placement = [from,to].filter(Boolean).join(" -> ");
      obj.position = obj.route?.points[0];
      obj.anchor = root?.id;
      const elevator=/^elevator([1-9]\d*)$/i.exec(to);
      if (points && elevator && Number(elevator[1])<=Number(field(sections.get("flightdeck"),"numberofelevators")?.value ?? 0)) {
        const target=sections.get(to.toLowerCase());
        if (/^true$/i.test(field(target,"unused")?.value ?? "")) continue;
        const routes=hangarRoutes(target,recoveryOrigins(from.toLowerCase(),incoming,sections),lifts.get(to.toLowerCase()),partById);
        const placement=obj.placement;
        routes.forEach(({label,points:tail,destination,arrivals,rideEnd},i)=>{
          const variant=i ? {...obj,id:obj.id+"/"+label.toLowerCase(),name:section.name+" · "+label} : obj;
          const start=points.length-1;
          const types=arrivals.map(a=>a.split("/")[1]);
          const end=rideEnd ?? 0;
          liftPath(target,"Ride to hangar",tail.slice(0,end+1),"recovery",types,arrivals);
          liftPath(target,"Taxi to despawn",tail.slice(end),"recovery",types,arrivals);
          variant.route={...obj.route,points:[...points.slice(0,-1),...tail],taxiEnd:start,arrivals,
            ride:rideEnd===undefined ? undefined : {start,end:start+rideEnd}};
          variant.placement=[placement,routes.length>1 ? label : "",destination].filter(Boolean).join(" → ");
          if (i) objects.push(variant);
        });
      }
      continue;
    }
    if (deckPointSection.test(section.name)) {
      const key = /^elevator/i.test(section.name) ? "SpawnPosition" : "Position";
      const value = field(section,key.toLowerCase())?.value;
      obj.anchor = root?.id;
      obj.position = point(value);
      obj.placement = obj.position ? key+"="+value : "Missing or invalid "+key;
      if (/^elevator/i.test(section.name) && obj.position && !/^true$/i.test(field(section,"unused")?.value)) {
        const lift=lifts.get(section.name.toLowerCase()), part=partById.get(lift?.part);
        const board=point(field(section,"rideposition")?.value) ?? obj.position;
        for (const heli of [false,true]) {
          const seat=(heli && point(field(section,"helicopterrideposition")?.value)) || board;
          const types=heli ? ["helicopter"] : ["plane","stol","vtol"];
          liftPath(section,"Spawn to platform",[obj.position,seat],"launch",types);
          if (part) liftPath(section,"Ride to deck",elevatorRidePath(seat,part,partById,lift.raise,"path"),"launch",types);
        }
      }
      if (/^(launchpoint|recoverypoint)/i.test(section.name)) {
        const heading=Number(field(section,"rotation")?.value ?? 0);
        if (Number.isFinite(heading)) obj.heading=heading;
      }
      continue;
    }
    const mount = field(section,"mount")?.value;
    const namedMount = mount && !/^dummy$/i.test(mount);
    const offset = !namedMount && (field(section,"mountposition") || field(section,"attachmentpointposition") ||
      field(section,"position") || field(section,"spawnposition"));
    const collider = !namedMount && !offset && field(section,"collider")?.value;
    const anchor = namedMount ? mount : collider || field(section,"mountparent")?.value || "models";
    const dummySensor=group==="Sensors" && !namedMount;
    if (!namedMount && !collider && !offset && !dummySensor) continue;
    obj.anchor = anchors.get(anchor.toLowerCase());
    if (!obj.anchor) { obj.placement = "Unresolved anchor: "+anchor; continue; }
    obj.position = offset ? point(offset.value) : [0,0,0];
    if (!obj.position) { obj.placement = "Invalid "+offset.name; continue; }
    if (dummySensor) obj.mountRotation=point(field(section,"mountrotation")?.value);
    obj.placement = namedMount ? "Mount="+mount : collider ? "Collider="+collider : offset ? offset.name+"="+offset.value : "Mount=Dummy";
  }
  objects.push(...liftSegments.values(),...airborneRoutes(sections,root?.id));
  return objects;
}
