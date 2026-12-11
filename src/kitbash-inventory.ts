import type {KitPart} from "./kitbash-library";

type InventoryRow=[id:string,mesh:string,pickCount:number,size:number|null,shapeTags?:string[]];
type InventoryGroup={source:Omit<KitPart,"id"|"mesh"|"section"|"pickCount"|"meshSize"|"shapeTags">;rows:InventoryRow[]};
export type KitInventory={groups:InventoryGroup[];metrics:Record<string,{meshSize?:number;pickCount:number}>};

// Raw meshes in one model share all of their source information. Send it once across both IPC boundaries.
export function packInventory(entries:KitPart[],metrics:KitInventory["metrics"]):KitInventory {
  const groups=new Map<string,InventoryGroup>();
  for (const p of entries) {
    let group=groups.get(p.uri);
    if (!group) {
      const {id,mesh,section,pickCount,meshSize,shapeTags,...source}=p;
      group={source,rows:[]};groups.set(p.uri,group);
    }
    const row:InventoryRow=[p.id,p.mesh,p.pickCount??1,p.meshSize??null];
    if (p.shapeTags) row.push(p.shapeTags);
    group.rows.push(row);
  }
  return {groups:[...groups.values()],metrics};
}

export function* inventoryParts(groups:InventoryGroup[]) {
  for (const {source,rows} of groups) for (const [id,mesh,pickCount,size,shapeTags] of rows) {
    yield {id,mesh,section:mesh,pickCount,meshSize:size??undefined,...(shapeTags && {shapeTags}),...source};
  }
}
