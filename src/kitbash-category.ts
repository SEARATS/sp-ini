import type {KitPart} from "./kitbash-library";

export const meshCategories=[
  "Terrain buildings","Static installations","Docks & piers","Bridges","Airfields","Air defense sites","Runways","Hangars",
  "Cranes","Containers","Fences","Storage tanks","Chassis","Trailers","Doors","Hatches","Lights","Glass",
  "Cargo","Vehicles","Roads","Pipes","Canvas","Netting","Detail meshes","Transparent details","Dummies",
  "Vegetation","Trees","Countries","Crew","Collider","Damage model","Decals","Serial number","Hull numbers","Modex","Flags",
  "Boats","Decks","Deck elevators","Undersides","Funnel","Rudder","Prop","Masts","Antennas","Barrel",
  "Life rafts","Tie-downs","Signal flags","Emblems","Vents","Submarine sails","Diving planes","Periscopes","Snorkels",
  "Winches","Cradles","Cables","Actuators","Interiors","Hangar doors","Blast deflectors","Deck tractors",
  "Barges","Pontoons","Fishing gear","Navigation lights","Landing lights",
  "Inflatable boats","Fairleads","Cleats","Hangar ceilings","Wheel wells","Air brakes","Strakes","Tails","Canopy frames",
  "Cockpits","Canopies","Landing gear","Wheels","Windshields","Rotors","Wings","Slats","Spoilers","Arresting hooks",
  "Seats","Fuselages","Stabilators","Fuel tanks","Exhausts","Afterburners","Parked aircraft",
  "Ailerons","Elevators","Flaps","VFX","Cavitation","Clouds","Emergency blow","Bubbles","Funnel smoke","Smoke","Fire"
] as const;
type Tag=typeof meshCategories[number];

// Stock part names end in a component followed by optional side, variant and LOD markers.
const components=[
  ["Barrel",/^(?:gun)?barrels?$/],
  ["Boats",/^(?:(?:life|motor|work|fishing|crab|rescue)?boats?|dingh(?:y|ies)|rhibs?|whalers?)$/],
  ["Funnel",/^(?:funnels?|smokestacks?)$/],
  ["Rudder",/^(?:rudders?|ruddervators?)$/],
  ["Prop",/^(?:prop(?:ellers?|[lrs])?)$/]
] as const;
const modifier=/^(?:\d+|[a-dilors]\d*|lod\d*|modern|left|right|port|starboard|inner|outer|disc|simple)$/;

type MeshIdentity=Pick<KitPart,"root"|"folder"|"mesh"|"groundVehicle"|"landSubtype"|"airfield"> & Partial<Pick<KitPart,"role"|"section">>;
export function meshCategory(part:MeshIdentity) {
  const root=part.root.split(/[\\/]/).at(-1).replace(/\.(?:obj|fbx)$/i,"");
  const name=part.mesh.split(/[\\/]/).at(-1);
  if (/(?:^|[\\/_. -])(?:meshcoll(?:iders?)?|colliders?|collisions?|coll?|ucx)\d*(?=$|[\\/_. -])/i.test(part.mesh)) return "Collider";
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

const cachedTags=new WeakMap<MeshIdentity,readonly Tag[]>();
export function meshPartTags(part:MeshIdentity):readonly string[] {
  const cached=cachedTags.get(part);
  if (cached) return cached;
  const primary=meshCategory(part);
  const tags:Tag[]=primary ? [primary] : [];
  const words=(s:string)=>s.replace(/([a-z])([A-Z])/g,"$1 $2").toLowerCase().replace(/[^a-z0-9]+/g," ");
  const scope=words([part.folder,part.root,part.mesh].join("/")),name=words(part.mesh.split(/[\\/]/).at(-1)).trim();
  const section=part.section && part.section!==part.mesh ? words(part.section).trim() : "";
  const aircraft=/^aircraft[\\/]/i.test(part.folder),ship=/^ships[\\/]/i.test(part.folder);
  // Strip export suffixes only at the end. A donor's name is not a part type.
  const leaf=name.replace(/(?: (?:lod *\d+|d\d*|\d+))+$/,"");
  if (/\btrans(?:parent)?\d*$/.test(leaf)) tags.push("Transparent details");
  if (/\b(?:parts|details)\d*$/.test(leaf)) tags.push("Detail meshes");
  if (/\bdumm(?:y|ies)\d*\b/.test(name)) tags.push("Dummies");
  if (/\b(?:canvas|awnings?)\d*\b/.test(name)) tags.push("Canvas");
  if (/\bnetting\b/.test(name) || ship && /\b(?:fishing )?nets$/.test(leaf)) tags.push("Netting");
  if (/\bcargo(?: \d+x\d+(?:x\d+)?)?$/.test(leaf)) tags.push("Cargo");
  if (!aircraft && /\b(?:vehicles?|trucks?|cars?)\d*$/.test(leaf)) tags.push("Vehicles");
  if (/\broads?\d*$/.test(leaf)) tags.push("Roads");
  if (/\b(?:pipes?|pipelines?)\d*$/.test(leaf)) tags.push("Pipes");
  const effects:Tag[]=[];
  if (/\bcavitation\d*\b/.test(scope)) effects.push("Cavitation");
  if (/\b(?:clouds?|overcast)\d*\b/.test(scope)) effects.push("Clouds");
  if (/\bemergency *blow\d*\b/.test(scope)) effects.push("Emergency blow");
  if (/\bbubbles?\d*\b/.test(scope)) effects.push("Bubbles");
  if (/\bfunnel *smoke\d*\b/.test(scope)) effects.push("Funnel smoke");
  if (/\b(?:engine |exhaust *)?smoke(?: *emitters?)?\d*\b/.test(name) && !/\bfunnel smoke/.test(name)) effects.push("Smoke");
  if (/\bfire *emitters?\d*\b|\bengine fire\d*\b/.test(name) || aircraft && /\bfire(?: mesh)?(?: [lr])?$/.test(leaf)) effects.push("Fire");
  if (aircraft && /\bafter *burners?\d*\b/.test(name)) effects.push("Afterburners");
  if (effects.length) {
    tags.push(...effects);
    if (primary!=="VFX") tags.push("VFX");
  }
  const navigation=/\bnav(?:igation)? *lights?\d*\b/.test(name) || /^nav(?:igation)? *lights?$/.test(section);
  const landing=/\blanding *lights?\d*\b/.test(name) || /^landing *lights?$/.test(section);
  if (navigation || landing || /\b(?:lights?|lamps?|lightshaft|searchlights?|spotlights?|floodlights?|headlights?)\d*\b/.test(name)) tags.push("Lights");
  if (navigation) tags.push("Navigation lights");
  if (landing) tags.push("Landing lights");
  if (/\bwinch(?:es)?\d*\b/.test(name)) tags.push("Winches");
  if (/\bcradles?\d*\b/.test(name)) tags.push("Cradles");
  if (/\bcables?\d*\b/.test(name)) tags.push("Cables");
  if (/\bactuators?\d*\b/.test(name)) tags.push("Actuators");
  if (/\binteriors?\d*$/.test(leaf)) tags.push("Interiors");
  if (/\btrees?\d*\b/.test(scope)) tags.push("Trees","Vegetation");
  if (/\b(?:damage(?:d)?(?: *models?)?\d*|wreck(?:ed)?)\b/.test(name) || /\bd\d*(?: \d+)?(?: lod *\d+)?$/.test(name) && !/^d$/.test(name)) tags.push("Damage model");
  const serial=/\bserial(?: *numbers?)?\d*\b/.test(name);
  if (serial) tags.push("Serial number");
  const hullNumber=/\bhull *numbers?\d*\b/.test(name),modex=/\bmodex\d*\b/.test(name);
  if (hullNumber) tags.push("Hull numbers");
  if (modex) tags.push("Modex");
  const emblem=/\b(?:emblems?|logos?|crests?|insignia)\d*(?: flipped)?$/.test(leaf);
  if (emblem) tags.push("Emblems");
  const aircraftNumber=aircraft && /\bnumbers?$/.test(leaf);
  if (serial || hullNumber || modex || emblem || aircraftNumber || /\bdecals?\d*\b/.test(scope)) tags.push("Decals");
  const signals=ship && /\bsignals$/.test(leaf);
  if (signals) tags.push("Signal flags");
  if (signals || /\b(?:animated)?flags?\d*\b/.test(name)) tags.push("Flags");
  const hangarDoor=/\bhangar *doors?\d*\b/.test(name);
  if (hangarDoor || /\bdoors?\d*\b/.test(name)) tags.push("Doors");
  if (hangarDoor) tags.push("Hangar doors");
  if (/\bhatch(?:es)?\d*\b/.test(name)) tags.push("Hatches");
  if (/\bcontainers?\d*\b/.test(name.replace(/\bcontainer port\b/g,""))) tags.push("Containers");
  if (/\bchassis\d*\b/.test(name)) tags.push("Chassis");
  if (/\btrailers?\d*\b/.test(name)) tags.push("Trailers");
  if (ship) {
    if (/\b(?:blast shield|(?:blast )?deflector)s?\d*$/.test(leaf)) tags.push("Blast deflectors");
    if (/\bdeck *tractors?\d*$/.test(leaf)) tags.push("Deck tractors","Vehicles");
    if (/\bbarges?\d*$/.test(leaf)) tags.push("Barges");
    if (/\bpontoons?\d*$/.test(leaf)) tags.push("Pontoons");
    if (/\b(?:fv|fishing *boat|crab *boat|(?:side|stern) *trawler)\b/.test(scope) && /\b(?:fish|nets?)$/.test(leaf)) tags.push("Fishing gear");
    if (/\blife *rafts?\d*\b/.test(name) || /\bone man *rafts?\d*$/.test(leaf)) tags.push("Life rafts");
    if (/\b(?:inflatable|assault raft)s?\d*$/.test(leaf)) tags.push("Boats","Inflatable boats");
    if (/\bfairleads?\d*$/.test(leaf) || /\bfairleads?$/.test(section)) tags.push("Fairleads");
    if (/\bhangar *ceilings?$/.test(leaf)) tags.push("Hangar ceilings");
    if (/\btie *downs?(?: lugs?)?\d*$/.test(leaf)) tags.push("Tie-downs");
    if (/\bvents?\d*$/.test(leaf)) tags.push("Vents");
    if (/\bsail\d*(?: surfaced| submerged)?$/.test(leaf) && /\b(?:ss[nbgk]*|submarines?)\b/.test(scope)) tags.push("Submarine sails");
    if (/\b(?:bow|stern|sail|dive|diving) *planes?\d*\b/.test(name)) tags.push("Diving planes");
    if (/\bperiscopes?\d*\b/.test(name)) tags.push("Periscopes");
    if (/\bsnorkels?\d*\b/.test(name)) tags.push("Snorkels");
    if (/\b(?:flight *)?decks?\d*\b/.test(name)) tags.push("Decks");
    if (/\belevators?\d*\b/.test(name)) tags.push("Deck elevators");
    if (/\bundersides?\d*\b/.test(name)) tags.push("Undersides");
  }
  if (/\b(?:(?:main|fore|aft|mizzen) *)?masts?\d*\b/.test(name)) tags.push("Masts");
  if (/\b(?:antenna[es]?|aerials?)\d*\b/.test(name)) tags.push("Antennas");
  if (/\bcleats?\d*$/.test(leaf)) tags.push("Cleats");
  if (/\bcanop(?:y|ies)(?:glass|frames?)?\d*\b/.test(name)) tags.push("Canopies");
  if (/\bcanopy *frames?\d*\b/.test(name)) tags.push("Canopy frames");
  if (/\b(?:canopy)?glass\d*\b/.test(name)) tags.push("Glass");
  const wheelWell=/\bwheel *wells?\d*\b/.test(name);
  const wheel=!wheelWell && /\b(?:wheels?|tires?|tyres?)\d*\b/.test(name);
  if (/\b(?:landing *gear|undercarriage)\d*\b/.test(name) ||
      aircraft && (wheel || wheelWell || /\b(?:(?:nose|main|tail)?gear|outriggers?)\d*\b/.test(name))) tags.push("Landing gear");
  if (aircraft && wheelWell) tags.push("Wheel wells");
  if ((aircraft || ship) && /\bparked$/.test(leaf)) tags.push("Parked aircraft");
  if (/\bseats?\d*\b/.test(name)) tags.push("Seats");
  if (aircraft) {
    if (/\bfuselages?\d*$/.test(leaf)) tags.push("Fuselages");
    if (/\bstabilators?\d*\b/.test(name)) tags.push("Stabilators");
    if (/\bfuel *tanks?\d*\b/.test(name) && !/\bpylons?\d*$/.test(leaf)) tags.push("Fuel tanks");
    if (/\b(?:exhausts?|nozzles?)\d*\b/.test(name)) tags.push("Exhausts");
    if (/\b(?:air|speed) *br(?:ake|eak)s?\d*\b/.test(name)) tags.push("Air brakes");
    if (/\bstrakes?\d*\b/.test(name)) tags.push("Strakes");
    if (/\btail(?: *fin)?s?\d*$/.test(leaf)) tags.push("Tails");
    if (/\bcockpits?\d*\b/.test(name)) tags.push("Cockpits");
    if (/\bwings?\d*\b/.test(name)) tags.push("Wings");
    if (/\bslats?\d*\b/.test(name)) tags.push("Slats");
    if (/\bspoiler(?:on)?s?\d*\b/.test(name)) tags.push("Spoilers");
    if (/\b(?:arrest(?:er|or|ing)|tail) *hooks?\d*\b/.test(name)) tags.push("Arresting hooks");
    if (/\b(?:aileron|alerion)s?\d*\b/.test(name)) tags.push("Ailerons");
    if (/\belevators?\d*\b/.test(name)) tags.push("Elevators");
    if (/\bflaps?\d*\b/.test(name)) tags.push("Flaps");
  }
  if (wheel) tags.push("Wheels");
  if (/\bwind *(?:shields?|screens?)\d*\b/.test(name)) tags.push("Windshields");
  if (/\b(?:tail|main)?rotor(?:s|hub|disc|blade|shaft)?\d*\b/.test(name) ||
      aircraft && /\bblades? *\d+\b/.test(name) && !/\bprop(?:eller)?\b/.test(name)) tags.push("Rotors");
  if (/\bcranes?\d*\b/.test(name)) tags.push("Cranes");
  if (/\bhangars?\d*\b/.test(name) && !/\b(?:doors?|flags?)\b/.test(name)) tags.push("Hangars");
  if (/\bfences?\d*\b/.test(name)) tags.push("Fences");
  if (!/^(?:ships|aircraft|weapons)[\\/]/i.test(part.folder) && !part.groundVehicle) {
    tagScenery(tags,part,scope,name);
  }
  cachedTags.set(part,tags);
  return tags;
}

function tagScenery(tags:Tag[],part:MeshIdentity,scope:string,name:string) {
  // Exported city tiles often split a building into several MeshPart children.
  const buildingName=name.replace(/(?: (?:mesh *part *\d+|blue|red|green|grey|gray|brown|low|old|small|large|medium|lod\d*|[a-f]|\d+[a-d]?))*$/,"");
  const structure=/\b(?:buildings?|warehouses?|hangars?|high *rises?|houses?|housing|residential|offices?|apartments?|hospitals?|huts?|hotels?|church(?:es)?|blockhouses?|garages?|barns?|barracks|terminals?|factories|factory|shops?|schools?|substations?)\d*$/;
  const generated=/\bautogen\b/.test(scope) && /\b(?:cit(?:y|ies)|cityblock|downtown|market|hall|farm|industrial|commercial|manufacturing|administration|colonial|village|placeholderbuilding|skyscraper|urban density|block \d+ stores|highrise \d+ stores)s?\d*$/.test(buildingName);
  const cityBlock=/^autogen sea (?:large|medium|small) \d+(?: \d+)*(?: lod *\d+)?$/.test(name);
  const annotatedBuilding=/^building \d+ mesh lods\b/.test(name);
  const building=structure.test(buildingName) || /\b(?:smallhouses?|lighthouses?|water *towers?|city(?: chunk)?|shoretown|headquarters)\d*$/.test(buildingName);
  const terrain=/\b(?:autogen|citybiomedata|tileset|shoretown|farmland|farms?|fields|smallvillage)\d*\b|\bcity (?:chunk|fillers?)\b/.test(scope) ||
    /\b(?:(?:asian|vietnam) city|(?:small)?houses?|housing|residential|apartments?|barns?)\d*$/.test(buildingName);
  if (terrain || annotatedBuilding) {
    if (building || generated || cityBlock || annotatedBuilding || /\bautogen sea large storage$/.test(buildingName)) tags.push("Terrain buildings");
    return;
  }
  const subtype=part.landSubtype ?? "";
  const dock=/\b(?:docks?|drydocks?|piers?|wharfs?|quays?)\d*\b/.test(buildingName) &&
    !/\b(?:crew|cargo|cranes?|containers?|trees?|vehicles?|flags?|decals?)$/.test(buildingName);
  const bridge=/^bridge$/i.test(subtype) || /\bbridges?\d*\b/.test(name);
  const airfield=part.airfield || /^airbase$/i.test(subtype) || /\b(?:airbases?|airfields?|airports?|runways?)\d*\b/.test(scope);
  const defense=/^(?:sam|aaa)$/i.test(subtype) || /\b(?:sam|aaa|air defen[cs]e) sites?\d*\b/.test(name) ||
    /\bsam sites?\b/.test(scope) && /\bsite\b/.test(name);
  const tanks=/\b(?:(?:fuel|storage|oil) *tanks?|industry tanks)\d*\b/.test(name);
  // A site's donor also supplies loose props. Only tag permanent scenery and the site body.
  const site=/\b(?:harbou?rs?|ports?|airfields?|airbases?|sites?|installations?)\d*(?: generic)?$/.test(buildingName) ||
    defense && name===part.root.toLowerCase().replace(/[^a-z0-9]+/g," ");
  const infrastructure=/\b(?:refinery|oil *rig|power *plant|revetments?|runways?|taxiways?|aprons?|concrete|platforms?|towers?|dugouts?|bunkers?|hangars?|fences?)\d*$/.test(buildingName);
  if (building || dock || bridge || tanks || site || infrastructure ||
      (part.role==="Body" && /^(?:installation|radar|missilesite|oilrig|port|airbase|sam|aaa)$/i.test(subtype))) tags.push("Static installations");
  if (dock) tags.push("Docks & piers");
  if (bridge) tags.push("Bridges");
  if (airfield) tags.push("Airfields");
  if (defense) tags.push("Air defense sites");
  if (/\brunways?\d*\b/.test(name)) tags.push("Runways");
  if (tanks) tags.push("Storage tanks");
}
