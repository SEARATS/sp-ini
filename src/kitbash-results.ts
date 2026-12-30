import type {KitPart} from "./kitbash-library";
import {meshStacks} from "./kitbash-stacks";
import {matchesTags,meshAssembly} from "./kitbash-assemblies";
import {meshPartTags} from "./kitbash-category";

export type Rules={include:string[];exclude:string[]};
export const meshRoles=["Model meshes","Helper meshes","Cargo volumes"] as const;
export function meshRole(part:KitPart) {
  const path=part.mesh.replaceAll("\\","/"),name=path.split("/").at(-1);
  if (/^_?cargo_volume(?:_|$)/i.test(name) || /^cargo_volumes(?:\.\w+)?$/i.test(part.root)) return meshRoles[2];
  if (/(?:^|[/_. -])helper(?:$|[/_. -])/i.test(path) ||
      (/(?:^|\/)_root\//i.test(path) && name.startsWith("_"))) return meshRoles[1];
  return meshRoles[0];
}
export const baseMesh="Base mesh";
export function defaultMeshFilters() {
  return {
    stackNear:true,
    meshRole:{include:[meshRoles[0]],exclude:[]} as Rules,
    meshDetail:{include:[baseMesh],exclude:[]} as Rules,
    category:{include:[],exclude:["Countries","VFX","Collider"]} as Rules
  };
}
export function meshDetail(name:string) {
  const level=/(?:^|[/_. -])lod[_ -]?(\d+)(?=$|[/_. -])/i.exec(name);
  return level ? "LOD"+Number(level[1]) : baseMesh;
}
export const compare=new Intl.Collator(undefined,{numeric:true}).compare;
// VS Code IDs include the absolute install path. Baked cards must match
// across installations and languages, including identically named variants.
export function stockCardKey(p:KitPart,assembly=false) {
  if (p.source!=="Vanilla") return;
  if (assembly || p.role==="Body")
    return JSON.stringify([assembly?"assembly":"unit",p.rel.replaceAll("\\","/"),p.section,p.mesh]);
  return JSON.stringify([p.folder,p.root,p.mesh,p.materialFolder,p.material,p.diffuse]);
}

export const title=(p:KitPart)=>p.role==="Body" ? p.hullName || p.donor : p.mesh.split("/").at(-1);
export function shuffleRank(id:string,seed:number) {
  let x=parseInt(id.slice(0,8),16)^seed;
  x=Math.imul(x^(x>>>16),0x21f0aaad);
  x=Math.imul(x^(x>>>15),0x735a2d97);
  return (x^(x>>>15))>>>0;
}
function sortMetric(a:KitPart,b:KitPart,state:Sort) {
  if (state.order==="random") return shuffleRank(a.id,state.seed)-shuffleRank(b.id,state.seed);
  if (state.order==="name" || state.order==="duplicates") return 0;
  const size=state.order==="size";
  const x=size?a.meshSize:a.pickCount,y=size?b.meshSize:b.pickCount;
  if (x==null || y==null) return Number(x==null)-Number(y==null);
  return state.descending ? y-x : x-y;
}
export function matchesRule(rules:Rules,value:string) {
  return !rules.exclude.includes(value) && (!rules.include.length || rules.include.includes(value));
}

type Sort={order:string;descending:boolean;seed:number};
type Filters=Rules & {tab:string;reference:string;donorTypes:Rules;classes:Rules;meshDetail:Rules;meshRole:Rules;category:Rules;systemTags:Rules;shapeTags:Rules};
export function compareParts(a:KitPart,b:KitPart,state:Sort) {
  return sortMetric(a,b,state) || (state.order==="name" && state.descending?-1:1)*compare(title(a),title(b))
    || compare(a.donor,b.donor) || compare(a.section,b.section) || a.id.localeCompare(b.id);
}
export function filterParts(pool:KitPart[],state:Filters,units:boolean,tokens:string[],searchFields:WeakMap<KitPart,string>) {
  return pool.filter(p=>{

    if (!units && !matchesRule(state.meshRole,meshRole(p))) return false;
    if (!units && !matchesRule(state.meshDetail,meshDetail(p.mesh))) return false;
    if (!units) for (const facet of ["category","systemTags","shapeTags"] as const) {
      const rules=state[facet],tags=facet==="category" ? meshPartTags(p) : p[facet] ?? [];
      if (!matchesTags(tags,rules)) return false;
    }
    if (state.tab==="parts" && !matchesRule(state.donorTypes,p.family)) return false;
    if (state.tab==="parts" && state.reference && (state.reference==="model")!==Boolean(p.origin)) return false;
    if (units && !matchesRule(state.classes,p.hullClass || "Unspecified")) return false;
    if (state.include.length || state.exclude.length) {
      const nations=p.nations?.length?p.nations:["Unspecified"];
      if (nations.some(n=>state.exclude.includes(n)) || state.include.length && !nations.some(n=>state.include.includes(n))) return false;
    }
    if (!tokens.length) return true;
    let fields=searchFields.get(p);
    if (fields===undefined) {
      fields=[meshAssembly(p)?.name,...meshPartTags(p),p.mesh,p.donor,p.material,p.section,p.root,p.rel,p.source,p.hullName,p.hullClass,p.landSubtype,...(p.systemLabels??[]),...(p.shapeTags??[]),...(p.nations??[])].join("\0").toLowerCase();
      searchFields.set(p,fields);
    }
    return tokens.every(t=>fields.includes(t));
  });
}

export function stackCards(filteredParts:KitPart[],state:{tab:string;order:string;descending:boolean;stackNear?:boolean}) {
  const stacks=state.tab==="parts" ? meshStacks(filteredParts,!!state.stackNear) : [];
  const duplicateCounts=new Map<string,number>();
  if (state.tab==="parts" && state.order==="duplicates") {
    for (const members of state.stackNear?stacks:meshStacks(filteredParts,true)) {
      const count=new Set(members.map(p=>JSON.stringify([p.source,p.folder,p.root,p.mesh]))).size-1;
      for (const p of members) duplicateCounts.set(p.id,count);
    }
    stacks.sort(([a],[b])=>(duplicateCounts.get(a.id)-duplicateCounts.get(b.id))*(state.descending?-1:1));
  }
  const groups=new Map(stacks.map(rows=>[rows[0].id,rows]));
  const cards=state.tab==="parts"?stacks.map(rows=>rows[0]):filteredParts;
  return {cards,groups,duplicateCounts};
}

/** Select the initial cards without dropping hidden or stacked inventory members. */
export function starterParts(parts:KitPart[]) {
  const any:Rules={include:[],exclude:[]};
  const defaults={...defaultMeshFilters(),...any,tab:"parts",reference:"",classes:any,
    donorTypes:any,systemTags:any,shapeTags:any,order:"name",descending:false,seed:0};
  const pool=parts.filter(p=>p.role==="Submodel" && p.source==="Vanilla");
  const filtered=filterParts(pool,defaults,false,[],new WeakMap());
  filtered.sort((a,b)=>compareParts(a,b,defaults));
  const {cards}=stackCards(filtered,defaults);
  // Non-leaf references can still share the same portable asset key.
  const seen=new Set<string>();
  return cards.filter(part=>{
    const key=stockCardKey(part);
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  });
}

// Keep at least 24 cards and include the last partially visible row.
export function gridCapacity(columns:number,height:number,cardHeight:number,gap:number) {
  const rows=Math.ceil((height+gap)/(cardHeight+gap));
  return columns*Math.max(Math.ceil(24/columns),rows);
}

export function cardPage<T>(cards:T[],requested:number,size=24) {
  const pages=Math.max(1,Math.ceil(cards.length/size));
  const page=Math.max(0,Math.min(requested,pages-1));
  const start=page*size;
  return {page,pages,visible:cards.slice(start,start+size),next:cards.slice(start+size,start+2*size)};
}
