import {assemblies as inferred} from "./kitbash-stock-index.json";
import stockStacks from "./kitbash-assembly-stacks.json";
import type {KitPart} from "./kitbash-library";
import {meshPartTags} from "./kitbash-category";
import {Euler,Matrix4,Quaternion,Vector3} from "three";

// Keep model identifiers in search. The filter describes what the group is.
export function assemblyType(name:string) {
  const label=name.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]/g," ").toLowerCase();
  if (/hangar/.test(label)) return "Hangars";
  if (/aircraft|parked|glazing|canop/.test(label)) return "Aircraft";
  if (/crane|winch|davit|hoist|derrick/.test(label)) return "Cranes & lifting gear";
  if (/elevator|lift\b/.test(label)) return "Elevators";
  if (/hatch|door|ramp|gate/.test(label)) return "Doors & hatches";
  if (/mast|antenna|aerial|radar|director|sight|gfcs|sensor/.test(label)) return "Masts & sensors";
  if (/sail|surfaced|submerged|bowplanes/.test(label)) return "Submarine fittings";
  if (/turret/.test(label)) return "Turrets";
  if (/launcher/.test(label)) return "Launchers";
  if (/mount|base|ciws|cradle/.test(label)) return "Mounts & bases";
  if (/light|lamp|canvas|awning|rail|boat|bin/.test(label)) return "Deck fittings";
  return "Other";
}

// Match whole instances before stacking. A filter must never remove a member
// from the preview or combine evidence from different donors in a stack.
export function assemblyMetadata(group:ReturnType<typeof trackedAssemblies>[number]) {
  const parts=group.members.map(m=>m.part);
  const unique=(values:string[])=>[...new Set(values)];
  return {
    assemblyType:[assemblyType(group.name)],
    memberTypes:unique(parts.flatMap(p=>meshPartTags(p))),
    systemTags:unique(parts.flatMap(p=>p.systemTags??[])),
    shapeTags:unique(parts.flatMap(p=>p.shapeTags??[])),
    donorTypes:unique(parts.map(p=>p.family)),
    classes:unique(parts.map(p=>p.hullClass||"Unspecified")),
    nations:unique(parts.flatMap(p=>p.nations?.length?p.nations:["Unspecified"]))
  };
}

export function matchesTags(tags:readonly string[],rules:{include:string[];exclude:string[]}) {
  return !tags.some(t=>rules.exclude.includes(t)) &&
    (!rules.include.length || tags.some(t=>rules.include.includes(t)));
}

const byRoot=new Map<string,{name:string;stack?:string;members:{mesh:string;label:string}[]}[]>(Object.entries(inferred));
const initialStacks=new Map<string,number>((stockStacks as string[][]).flatMap((keys,i)=>keys.map(key=>[key,i] as const)));

function resource(part:KitPart) {
  return [part.folder,part.root].filter(Boolean).join("/").replaceAll("\\","/").replace(/\/+/g,"/").replace(/^\/|\.(?:fbx|obj)$/gi,"").toLowerCase();
}

function bakedAssembly(part:KitPart) {
  const mesh=part.mesh.split(/[\\/]/).at(-1).toLowerCase();
  return byRoot.get(resource(part))?.find(group=>group.members.some(member=>member.mesh.toLowerCase()===mesh));
}

export function meshAssembly(part:KitPart) {
  return part.assembly ?? bakedAssembly(part);
}

export function assemblyMembers(part:KitPart,parts:KitPart[]|Map<string,KitPart>) {
  if (part.assembly) return declaredMembers(part,Array.isArray(parts)?new Map(parts.map(p=>[p.id,p])):parts);
  const group=meshAssembly(part);
  if (!group) return [];
  const root=resource(part);
  const peers=(Array.isArray(parts)?parts:[...parts.values()]).filter(p=>p.source===part.source && resource(p)===root);
  return group.members.flatMap(member=>{
    const candidates=peers.filter(p=>p.mesh.split(/[\\/]/).at(-1).toLowerCase()===member.mesh.toLowerCase());
    const match=candidates.find(p=>p.id===part.id) ?? candidates.find(p=>p.uri===part.uri) ?? candidates.find(p=>p.origin);
    return match ? [{label:member.label,part:match}] : [];
  });
}

function declaredMembers(part:KitPart,byId:Map<string,KitPart>) {
  return part.assembly.members.flatMap(({id,label})=>{
    const member=byId.get(id);
    return member && member.uri===part.uri ? [{label,part:member}] : [];
  });
}

export function assemblyResourceKey(members:{part:KitPart}[]) {
  return JSON.stringify(members.map(({part:p})=>[resource(p),p.mesh].join(":")).sort());
}

// Compare a multiset of component shapes, independent of donor names, pivots and pose.
function componentStack(members:{part:KitPart}[]) {
  if (members.every(({part})=>part.source==="Vanilla") && members.some(({part})=>!part.profile)) {
    const baked=initialStacks.get(assemblyResourceKey(members));
    if (baked!=null) return "baked:"+baked;
  }
  const keys=members.map(({part:p})=>p.profile?.stackId!=null ? "stack:"+p.profile.stackId :
    p.profile?.geometryId ?? JSON.stringify([p.source,resource(p),p.mesh]));
  return JSON.stringify(keys.sort());
}

export function assemblyTransform({position,rotation,scale}:KitPart["assemblyPose"][number]) {
  const [x,y,z]=rotation.map(v=>v*Math.PI/180);
  const quaternion=new Quaternion().setFromEuler(new Euler(x,y,z,"YXZ")).toArray();
  return {position,scale,quaternion};
}

// Compare distances in assembly space, never axis-aligned world extents.
// A rigid rotation changes the latter without changing the fit of the parts.
function spacing(members:{part:KitPart}[]) {
  if (members.some(m=>!m.part.assemblyPose)) return;
  const points:Vector3[]=[],scales:number[]=[];
  for (const {part} of members) {
    const world=new Matrix4();
    for (const pose of part.assemblyPose) {
      const {position,scale,quaternion}=assemblyTransform(pose);
      world.multiply(new Matrix4().compose(new Vector3(...position),new Quaternion(...quaternion),new Vector3(...scale)));
    }
    points.push(new Vector3().setFromMatrixPosition(world));
    scales.push(...new Vector3().setFromMatrixScale(world).toArray());
  }
  const distances=points.flatMap((a,i)=>points.slice(0,i).map(b=>a.distanceTo(b)));
  return [...scales.sort((a,b)=>a-b),...distances.sort((a,b)=>a-b)];
}

// The baked resource index has one key per mesh set. Multiple placements of
// that same set are resolved later, once the donor poses are available.
export function assemblyGeometryGroups(parts:KitPart[]) {
  const byId=new Map(parts.map(p=>[p.id,p]));
  const declared=parts.flatMap(part=>{
    if (part.assembly?.members[0].id!==part.id) return [];
    const members=declaredMembers(part,byId);
    if (members.length!==part.assembly.members.length) return [];
    return [{name:part.assembly.name,stack:componentStack(members),source:part.source,root:resource(part),members}];
  });
  const covered=new Set(declared.flatMap(g=>g.members.map(({part})=>JSON.stringify([part.source,resource(part),part.mesh]))));
  const instances=new Map<string,KitPart[]>();
  for (const part of parts) {
    if (part.assembly) continue;
    const assembly=meshAssembly(part);
    if (!assembly) continue;
    if (covered.has(JSON.stringify([part.source,resource(part),part.mesh]))) continue;
    const key=JSON.stringify([assembly.members[0].mesh,part.source,resource(part)]);
    if (!instances.has(key)) instances.set(key,[]);
    instances.get(key).push(part);
  }
  const fallback=[...instances.values()].flatMap(peers=>{
    const first=peers.find(p=>p.origin) ?? peers[0];
    const group=meshAssembly(first);
    const members=assemblyMembers(first,peers);
    if (members.length!==group.members.length) return [];
    const stack=members.every(m=>m.part.profile) ? componentStack(members) :
      first.source==="Vanilla" && "stack" in group ? group.stack : undefined;
    return [{name:group.name,stack,source:first.source,root:resource(first),members}];
  });
  const all=[...declared,...fallback];
  // Near-identical exports can straddle a vertex quantization boundary. Only relax the
  // match for the same baked family, checking every labeled member against a representative.
  const families=new Map<string,{stack:string;dims:number[]}[]>();
  const aliases=new Map<string,string>();
  for (const group of all) {
    const baked=bakedAssembly(group.members[0].part);
    if (!baked || baked.members.length!==group.members.length) continue;
    const profiles=baked.members.map(m=>group.members.find(({part})=>part.mesh===m.mesh)?.part.profile);
    if (profiles.some(p=>!p?.triangles)) continue;
    const key=JSON.stringify([baked.name,...profiles.map(p=>p.triangles)]);
    const dims=profiles.flatMap(p=>p.dimensions);
    if (!families.has(key)) families.set(key,[]);
    const matches=families.get(key);
    const same=matches.find(ref=>dims.every((d,i)=>Math.abs(d-ref.dims[i])<=.001*Math.max(d,ref.dims[i])));
    if (same) aliases.set(group.stack,same.stack);
    else matches.push({stack:group.stack,dims});
  }
  // Carry the match over to identical geometry published under another naming convention.
  for (const group of all) group.stack=aliases.get(group.stack) ?? group.stack;
  return all;
}

export function assemblyCardKey(group:{stack?:string;members:{part:KitPart}[]},stackNear:boolean) {
  return stackNear && group.stack ? group.stack : group.members[0].part.id;
}

export function trackedAssemblies(parts:KitPart[]) {
  const all=assemblyGeometryGroups(parts);
  const layouts=new Map<string,number[][]>();
  for (const group of all) {
    if (!group.stack) continue;
    const distances=spacing(group.members);
    if (!distances) continue;
    if (!layouts.has(group.stack)) layouts.set(group.stack,[]);
    const variants=layouts.get(group.stack);
    let index=variants.findIndex(row=>row.length===distances.length && row.every((v,i)=>
      Math.abs(v-distances[i])<=Math.max(1e-5,.01*Math.max(v,distances[i]))));
    if (index<0) index=variants.push(distances)-1;
    if (index) group.stack+=":layout:"+index;
  }
  return all;
}
