import type {KitPart} from "./kitbash-library";

export const meshCategories=["VFX","Countries"] as const;

export function meshCategory(part:Pick<KitPart,"root"|"folder"|"mesh">) {
  const root=part.root.split(/[\\/]/).at(-1).replace(/\.(?:obj|fbx)$/i,"");
  const name=part.mesh.split(/[\\/]/).at(-1);
  if (/^3d_globe(?:_high[ _]poly)?$/i.test(root) && name && !/^water$/i.test(name) &&
      name.toLowerCase()!==root.toLowerCase()) return "Countries";
  if (/(?:^|[\\/_. -])(?:vfx|fx|emitters?|particles?)(?=$|[\\/_. -])/i.test([part.folder,root,part.mesh].join("/"))) return "VFX";
}
