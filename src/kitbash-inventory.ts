import type {KitPart} from "./kitbash-library";

// The library crosses two JSON boundaries. In particular a group of N parts
// used to send its entire N-member list N times. Keep poses on each part.
type Donor=Pick<KitPart,"uri"|"rel"|"source"|"family"|"donor"|"nations"|"hullName"|"hullClass"|"airfield"|"groundVehicle"|"landSubtype">;
type PartRow=Omit<KitPart,keyof Donor|"assembly"> & {owner:number;group?:number};
export type KitLibrary={donors:Donor[];assemblies:KitPart["assembly"][];rows:PartRow[]};

export function packLibrary(parts:KitPart[]):KitLibrary {
  const donors:Donor[]=[],assemblies:KitPart["assembly"][]=[];
  const owners=new Map<string,number>(),groups=new Map<string,number>();
  const rows=parts.map(({uri,rel,source,family,donor,nations,hullName,hullClass,airfield,groundVehicle,landSubtype,assembly,...part})=>{
    if (!owners.has(uri)) owners.set(uri,donors.push({uri,rel,source,family,donor,nations,hullName,hullClass,airfield,groundVehicle,landSubtype})-1);
    const anchor=assembly?.members[0].id;
    if (anchor && !groups.has(anchor)) groups.set(anchor,assemblies.push(assembly)-1);
    return {...part,owner:owners.get(uri),group:groups.get(anchor)};
  });
  return {donors,assemblies,rows};
}

export function libraryParts({donors,assemblies,rows}:KitLibrary):KitPart[] {
  return rows.map(({owner,group,...part})=>({...donors[owner],...part,...(group!=null && {assembly:assemblies[group]})}));
}

type InventoryRow=[id:string,mesh:string,pickCount:number,size:number|null,shapeTags?:string[],profile?:KitPart["profile"]];
type InventoryGroup={source:Omit<KitPart,"id"|"mesh"|"section"|"pickCount"|"meshSize"|"shapeTags"|"profile">;rows:InventoryRow[]};
export type KitInventory={groups:InventoryGroup[];metrics:Record<string,{meshSize?:number;pickCount:number}>};

// Raw meshes in one model share all of their source information. Send it once across both IPC boundaries.
export function packInventory(entries:KitPart[],metrics:KitInventory["metrics"]):KitInventory {
  const groups=new Map<string,InventoryGroup>();
  for (const p of entries) {
    let group=groups.get(p.uri);
    if (!group) {
      const {id,mesh,section,pickCount,meshSize,shapeTags,profile,...source}=p;
      group={source,rows:[]};groups.set(p.uri,group);
    }
    const row:InventoryRow=[p.id,p.mesh,p.pickCount??1,p.meshSize??null];
    if (p.shapeTags || p.profile) row.push(p.shapeTags);
    if (p.profile) row.push(p.profile);
    group.rows.push(row);
  }
  return {groups:[...groups.values()],metrics};
}

export function* inventoryParts(groups:InventoryGroup[]) {
  for (const {source,rows} of groups) for (const [id,mesh,pickCount,size,shapeTags,profile] of rows) {
    yield {id,mesh,section:mesh,pickCount,meshSize:size??undefined,...(shapeTags && {shapeTags}),...(profile && {profile}),...source};
  }
}
