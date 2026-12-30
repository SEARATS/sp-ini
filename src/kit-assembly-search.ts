import {assemblyGeometryGroups,assemblyType} from "./kitbash-assemblies";
import {meshFilter} from "./kit-search";
import type {KitPart} from "./kitbash-library";

export type AssemblyHit={id:string;mesh:string;donor:string;count:number};
export type KitHit=KitPart|AssemblyHit;

export function assemblyHit(first:KitPart,name:string,count:number):AssemblyHit {
  return {id:"assembly:"+first.id,mesh:name,donor:first.donor,count};
}

// Build once per inventory revision. A member can match without replacing the
// individual mesh in the results, even if that mesh is already in My kit.
export function assemblyIndex(parts:Map<string,KitPart>,labels:(p:KitPart)=>string[]=p=>p.systemLabels??[]) {
  const groups=assemblyGeometryGroups([...parts.values()]).map(({name,members,stack})=>{
    const first=members[0].part;
    const item=assemblyHit(first,name,members.length);
    const fields=["subassembly",...members.flatMap(({label,part})=>
      [label,part.mesh,part.section,part.material,part.hullName,...labels(part)])].join(" ");
    return {item,fields,category:assemblyType(name),stack};
  });
  return (query:string,limit=4)=>{
    if (!query.trim()) return [];
    const matches=meshFilter(query);
    const ranked:typeof groups[]=[[],[],[]];
    for (const group of groups) {
      const {item,fields,category}=group;
      if (matches(item)) ranked[0].push(group);
      else if (matches(item,fields)) ranked[1].push(group);
      else if (matches(item,category)) ranked[2].push(group);
    }
    const seen=new Set<string>(),result:AssemblyHit[]=[];
    for (const {item,stack} of ranked.flat()) {
      if (stack && seen.has(stack)) continue;
      if (stack) seen.add(stack);
      result.push(item);
      if (result.length>=limit) break;
    }
    return result;
  };
}
