import type {EntityObject,EntityScene} from "./entity-model";
import {field,type IniSection} from "./ini";

export type UnitLink={key:string;name:string;target:string};
export type UnitStore={name:string;count?:string};
export interface SystemLinks {links:UnitLink[];stores:UnitStore[]}

// Link only explicit section references. Proximity on a mount, weapon type
// and matching names in another unit do not establish an association.
export function readSystemLinks(section:IniSection,meshKey:RegExp):SystemLinks {
  const links:UnitLink[]=[],stores:UnitStore[]=[];
  for(const entry of section.keys) {
    if(/^ammunition\d*$/i.test(entry.name)) {
      stores.push({name:entry.value,count:field(section,entry.name.toLowerCase()+"_count")?.value});
      continue;
    }
    const system=/^associated(sensors|magazine)$/i.test(entry.name);
    if(!system&&!meshKey.test(entry.name)&&!/^((slave)?(radar|mount)|collider)$/i.test(entry.name))continue;
    for(const value of entry.value.split(",")) {
      const name=value.trim();
      if(!name||/^(dummy|none|null)$/i.test(name))continue;
      links.push({key:entry.name,name,target:(system?"object:":"")+name.toLowerCase()});
    }
  }
  return {links,stores};
}

export function systemIndex(scene:Pick<EntityScene,"objects"|"parts">) {
  const systems=(scene.objects??[]).filter(o=>o.connections);
  const nodes=new Map<string,EntityObject|EntityScene["parts"][number]>();
  for(const item of [...systems,...scene.parts])nodes.set(item.id,item);
  // A mesh name may differ from its INI section. Offer a unique lead without
  // turning it into a confirmed dependency or highlighting every instance.
  const meshNames=new Map<string,string>();
  for(const part of scene.parts)if(part.meshName&&!part.primitive) {
    const key=part.meshName.toLowerCase();
    meshNames.set(key,meshNames.has(key)?undefined:part.id);
  }
  const incoming=new Map<string,Set<string>>(),neighbors=new Map<string,Set<string>>();
  function add(index:Map<string,Set<string>>,from:string,to:string) {
    if(!index.has(from))index.set(from,new Set());
    index.get(from).add(to);
  }
  for(const source of systems)for(const {target} of source.connections.links) {
    if(!nodes.has(target))continue;
    add(incoming,target,source.id);
    add(neighbors,source.id,target);
    add(neighbors,target,source.id);
  }
  return {systems,nodes,incoming,neighbors,meshNames};
}
