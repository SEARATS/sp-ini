import {assemblies as inferred} from "./kitbash-stock-index.json";
import type {KitPart} from "./kitbash-library";

const byRoot=new Map<string,{name:string;stack?:string;members:{mesh:string;label:string}[]}[]>(Object.entries(inferred));

function resource(part:KitPart) {
  return [part.folder,part.root].filter(Boolean).join("/").replaceAll("\\","/").replace(/\/+/g,"/").replace(/^\/|\.(?:fbx|obj)$/gi,"").toLowerCase();
}

export function meshAssembly(part:KitPart) {
  const mesh=part.mesh.split(/[\\/]/).at(-1).toLowerCase();
  return byRoot.get(resource(part))?.find(group=>group.members.some(member=>member.mesh.toLowerCase()===mesh));
}

export function assemblyMembers(part:KitPart,parts:KitPart[]) {
  const group=meshAssembly(part);
  if (!group) return [];
  const root=resource(part);
  const peers=parts.filter(p=>p.source===part.source && resource(p)===root);
  return group.members.flatMap(member=>{
    const candidates=peers.filter(p=>p.mesh.split(/[\\/]/).at(-1).toLowerCase()===member.mesh.toLowerCase());
    const match=candidates.find(p=>p.id===part.id) ?? candidates.find(p=>p.uri===part.uri) ?? candidates.find(p=>p.origin);
    return match ? [{label:member.label,part:match}] : [];
  });
}

export function trackedAssemblies(parts:KitPart[]) {
  const instances=new Map<string,KitPart[]>();
  for (const part of parts) {
    const assembly=meshAssembly(part);
    if (!assembly) continue;
    const key=JSON.stringify([assembly.members[0].mesh,part.source,resource(part)]);
    if (!instances.has(key)) instances.set(key,[]);
    instances.get(key).push(part);
  }
  return [...instances.values()].flatMap(peers=>{
    const first=peers.find(p=>p.origin) ?? peers[0];
    const group=meshAssembly(first);
    const members=assemblyMembers(first,peers);
    if (members.length!==group.members.length) return [];
    return [{name:group.name,stack:first.source==="Vanilla" ? group.stack : undefined,source:first.source,root:resource(first),members}];
  });
}
