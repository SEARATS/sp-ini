import type {KitPart} from "./kitbash-library";

// Resource names are relative to the game's Resources folder. Each root is a
// separate instance of the assembly, even when the geometry is shared.
const assemblies=[
  {
    name:"Pier crane",
    roots:["scenery/ammo_storage_temporary/ammo_storage_temporary","scenery/ammo_storage_temporary/ammo_storage_temporary_pier setup"],
    members:[
      {mesh:"ammo_storage_temporary_cranes",label:"Crane"},
      {mesh:"ammo_storage_temporary_trans",label:"Railing"}
    ]
  }
];

function resource(part:KitPart) {
  return [part.folder,part.root].filter(Boolean).join("/").replaceAll("\\","/").replace(/\/+/g,"/").replace(/^\/|\.(?:fbx|obj)$/gi,"").toLowerCase();
}

export function meshAssembly(part:KitPart) {
  const mesh=part.mesh.split(/[\\/]/).at(-1).toLowerCase();
  return assemblies.find(group=>group.members.some(member=>member.mesh===mesh) && group.roots.includes(resource(part)));
}

export function assemblyMembers(part:KitPart,parts:KitPart[]) {
  const group=meshAssembly(part);
  if (!group) return [];
  const root=resource(part);
  const peers=parts.filter(p=>p.source===part.source && resource(p)===root);
  return group.members.flatMap(member=>{
    const candidates=peers.filter(p=>p.mesh.split(/[\\/]/).at(-1).toLowerCase()===member.mesh);
    const match=candidates.find(p=>p.id===part.id) ?? candidates.find(p=>p.uri===part.uri) ?? candidates.find(p=>p.origin);
    return match ? [{label:member.label,part:match}] : [];
  });
}
