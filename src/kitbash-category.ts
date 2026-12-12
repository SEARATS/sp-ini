import type {KitPart} from "./kitbash-library";

export const meshCategories=["VFX","Cavitation","Countries","Crew","Barrel","Boats","Collider","Funnel","Rudder","Prop"] as const;

// Stock part names end in a component followed by optional side, variant and LOD markers.
const components=[
  ["Barrel",/^(?:gun)?barrels?$/],
  ["Boats",/^(?:(?:life|motor|work|fishing|crab|rescue)?boats?|dingh(?:y|ies)|rhibs?|whalers?)$/],
  ["Funnel",/^(?:funnels?|smokestacks?)$/],
  ["Rudder",/^(?:rudders?|ruddervators?)$/],
  ["Prop",/^(?:prop(?:ellers?|[lrs])?)$/]
] as const;
const modifier=/^(?:\d+|[a-dilors]\d*|lod\d*|modern|left|right|port|starboard|inner|outer|disc|simple)$/;

type MeshIdentity=Pick<KitPart,"root"|"folder"|"mesh">;
export function meshCategory(part:MeshIdentity) {
  const root=part.root.split(/[\\/]/).at(-1).replace(/\.(?:obj|fbx)$/i,"");
  const name=part.mesh.split(/[\\/]/).at(-1);
  if (/(?:^|[\\/_. -])(?:colliders?|collisions?|coll?|ucx)\d*(?=$|[\\/_. -])/i.test(part.mesh)) return "Collider";
  if (/^3d_globe(?:_high[ _]poly)?$/i.test(root) && name && !/^water$/i.test(name) &&
      name.toLowerCase()!==root.toLowerCase()) return "Countries";
  // Match the figure itself, including numbered crew and LOD variants.
  if (/(?:^|[_. -])(?:crew(?:men|man)?|aircrew|pilots?|sailors?|officers?|gunners?|helmsman)\d*(?=$|[_. -])/i.test(name) &&
      !/(?:^|[_. -])(?:seats?|hatch(?:es)?|doors?|ladders?|stations?|cabins?)(?=$|[_. -])/i.test(name)) return "Crew";
  if (/(?:^|[\\/_. -])(?:vfx|fx|emitters?|particles?)(?=$|[\\/_. -])/i.test([part.folder,root,part.mesh].join("/"))) return "VFX";
  const tokens=name.toLowerCase().split(/[_. -]+/);
  while (tokens.length && modifier.test(tokens.at(-1))) tokens.pop();
  const component=tokens.at(-1)?.replace(/\d+$/,"");
  return components.find(([,pattern])=>component && pattern.test(component))?.[0];
}

const cachedTags=new WeakMap<MeshIdentity,readonly string[]>();
export function meshPartTags(part:MeshIdentity):readonly string[] {
  const cached=cachedTags.get(part);
  if (cached) return cached;
  const primary=meshCategory(part);
  const tags:string[]=primary ? [primary] : [];
  if (/(?:^|[\\/_. -])cavitation\d*(?=$|[\\/_. -])/i.test([part.folder,part.root,part.mesh].join("/"))) {
    tags.push("Cavitation");
    if (primary!=="VFX") tags.push("VFX");
  }
  cachedTags.set(part,tags);
  return tags;
}
