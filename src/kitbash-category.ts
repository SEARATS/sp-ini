import type {KitPart} from "./kitbash-library";

export const meshCategories=["VFX","Cavitation","Clouds","Emergency blow","Bubbles","Funnel smoke","Lights","Vegetation","Trees","Damage model","Decals","Serial number","Countries","Crew","Barrel","Boats","Collider","Funnel","Rudder","Prop","Masts","Antennas","Canopies","Landing gear","Wheels","Windshields","Rotors","Cranes","Buildings","Ailerons","Elevators","Flaps"] as const;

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
  const words=(s:string)=>s.replace(/([a-z])([A-Z])/g,"$1 $2").toLowerCase().replace(/[^a-z0-9]+/g," ");
  const scope=words([part.folder,part.root,part.mesh].join("/")),name=words(part.mesh.split(/[\\/]/).at(-1)).trim();
  const effects:string[]=[];
  if (/\bcavitation\d*\b/.test(scope)) effects.push("Cavitation");
  if (/\b(?:clouds?|overcast)\d*\b/.test(scope)) effects.push("Clouds");
  if (/\bemergency *blow\d*\b/.test(scope)) effects.push("Emergency blow");
  if (/\bbubbles?\d*\b/.test(scope)) effects.push("Bubbles");
  if (/\bfunnel *smoke\d*\b/.test(scope)) effects.push("Funnel smoke");
  if (effects.length) {
    tags.push(...effects);
    if (primary!=="VFX") tags.push("VFX");
  }
  if (/\b(?:lights?|lightshaft|searchlights?|floodlights?|navlights?|headlights?)\d*\b/.test(name)) tags.push("Lights");
  if (/\btrees?\d*\b/.test(scope)) tags.push("Trees","Vegetation");
  if (/\b(?:damage(?:d)?(?: *models?)?\d*|wreck(?:ed)?)\b/.test(name) || /\bd\d*(?: \d+)?(?: lod *\d+)?$/.test(name) && !/^d$/.test(name)) tags.push("Damage model");
  const serial=/\bserial(?: *numbers?)?\d*\b/.test(name);
  if (serial) tags.push("Serial number");
  if (serial || /\bdecals?\d*\b/.test(scope)) tags.push("Decals");
  if (/\bmasts?\d*\b/.test(name)) tags.push("Masts");
  if (/\b(?:antenna[es]?|aerials?)\d*\b/.test(name)) tags.push("Antennas");
  if (/\bcanop(?:y|ies)\d*\b/.test(name)) tags.push("Canopies");
  const wheelWell=/\bwheel *wells?\d*\b/.test(name);
  const wheel=!wheelWell && /\b(?:wheels?|tires?|tyres?)\d*\b/.test(name);
  if (/\b(?:landing *gear|undercarriage)\d*\b/.test(name) ||
      /^aircraft[\\/]/i.test(part.folder) && (wheel || wheelWell || /\bgear\d*\b/.test(name))) tags.push("Landing gear");
  if (/^aircraft[\\/]/i.test(part.folder)) {
    if (/\bailerons?\d*\b/.test(name)) tags.push("Ailerons");
    if (/\belevators?\d*\b/.test(name)) tags.push("Elevators");
    if (/\bflaps?\d*\b/.test(name)) tags.push("Flaps");
  }
  if (wheel) tags.push("Wheels");
  if (/\bwind *(?:shields?|screens?)\d*\b/.test(name)) tags.push("Windshields");
  if (/\b(?:tail|main)?rotor(?:s|hub|disc|blade|shaft)?\d*\b/.test(name)) tags.push("Rotors");
  if (/\bcranes?\d*\b/.test(name)) tags.push("Cranes");
  const buildingName=name.replace(/(?: (?:blue|red|green|grey|gray|low|old|small|large|medium|lod\d*|[a-d]|\d+[a-d]?))*$/,"");
  const structure=/\b(?:buildings?|warehouses?|hangars?|high *rises?|houses?|housing|residential|offices?|apartments?|hospitals?|huts?|hotels?|church(?:es)?|blockhouses?|garages?|barns?|barracks|terminals?|factories|factory|shops?|schools?|substations?)\d*$/;
  const generated=/\bautogen\b/.test(scope) && /\b(?:cit(?:y|ies)|cityblock|downtown|market|hall|farm|industrial|commercial|manufacturing|administration|colonial|village|placeholderbuilding|skyscraper|urban density|block \d+ stores|highrise \d+ stores)s?\d*$/.test(buildingName);
  const cityBlock=/^autogen sea (?:large|medium|small) \d+(?: \d+)*$/.test(name);
  const annotatedBuilding=/^building \d+ mesh lods\b/.test(name);
  if (structure.test(buildingName) || generated || cityBlock || annotatedBuilding) tags.push("Buildings");
  cachedTags.set(part,tags);
  return tags;
}
