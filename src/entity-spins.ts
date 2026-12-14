import type { Catalog } from "./catalog";
import { field, type EntityPart, type EntitySpin, type SpinAxis } from "./entity-model";
import { readEntityDefinition } from "./entity-selection";
import type { IniSection, parse } from "./ini";
import type { Materials } from "./materials";

export function searchRadarRpm(section:IniSection | undefined) {
  if (!/^search$/i.test(field(section,"type")?.value ?? "")) return 0;
  const rpm=Number(field(section,"rpm")?.value ?? 15)*Number(field(section,"rotationdirection")?.value ?? 1);
  return Number.isFinite(rpm) ? rpm : 0;
}

export async function entitySpins(doc:ReturnType<typeof parse>, parts:EntityPart[], catalog:Catalog, materials:Materials) {
  const mounts = new Set(parts.filter(p=>!p.collider && p.id!=="models").map(p=>p.id));
  const spins = new Map<string,EntitySpin>();
  function spin(name:string | undefined, axis:SpinAxis, rpm:number) {
    const part = name?.toLowerCase();
    if (mounts.has(part) && Number.isFinite(rpm) && rpm && !spins.has(part)) spins.set(part,{part,axis,rpm});
  }

  const sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
  const propulsion=sections.get("propulsionsystems");
  const shafts=Number(field(propulsion,"numberofpropulsionsystems")?.value ?? 1);
  if (propulsion && Number.isInteger(shafts)) for (const [name,section] of sections) {
    const index=/^propulsionsystem([1-9]\d*)$/.exec(name);
    if (!index || Number(index[1])>shafts) continue;
    const part=field(section,"mount")?.value.toLowerCase();
    if (!mounts.has(part) || part==="dummy") continue;
    const left=(field(section,"rotationdirection")?.value ?? "Left")==="Left";
    spins.set(part,{part,shaft:left ? 1 : -1});
  }

  const controls = sections.get("flightcontrols");
  const props=(key:string)=>(field(controls,key)?.value ?? "").toLowerCase().split(",").map(s=>s.trim()).filter(s=>mounts.has(s));
  const flightProps=new Set(props("propsinflight"));
  for (const part of flightProps) spins.set(part,{part,aircraftProp:"flight"});
  for (const part of props("propsidle")) {
    const section=sections.get(part), axis=field(section,"rotationaxis")?.value.toLowerCase();
    const right=field(section,"rotationdirection")?.value.toLowerCase()==="right";
    spins.set(part,{part,aircraftProp:"idle",axis:axis==="x" || axis==="y" ? axis : "z",
      direction:right ? -1 : 1,inFlight:flightProps.has(part)});
  }
  const count = Number(field(controls,"numberofrotors")?.value ?? 1);
  for (const key of controls?.keys || []) {
    const rotor = /^rotor([1-9]\d*)_model$/i.exec(key.name);
    if (!rotor || !Number.isInteger(count) || Number(rotor[1]) > count) continue;
    const value = (suffix:string)=>field(controls,"rotor"+rotor[1]+"_"+suffix)?.value;
    const axis = value("rotationaxis")?.toLowerCase();
    spin(key.value,axis==="x" || axis==="y" ? axis : "z",Number(value("rpm") ?? 300) * Number(value("direction") ?? -1));
  }

  const sensors = catalog.references.get("sensors");
  const definitions = new Map<string,Awaited<ReturnType<typeof readEntityDefinition>>>();
  for (const sensor of doc.sections) {
    if (!/^sensorsystem\d+$/i.test(sensor.name) || !/^radar$/i.test(field(sensor,"type")?.value ?? "")) continue;
    const mount = field(sensor,"mount")?.value.toLowerCase();
    if (!mounts.has(mount) || mount==="dummy") continue;
    const name = field(sensor,"systemname")?.value.toLowerCase();
    const file = catalog.ordered(sensors?.get(name) || [])[0]?.file;
    if (!file) continue;
    if (!definitions.has(file.uri)) definitions.set(file.uri,await readEntityDefinition(file,catalog,materials));
    const radar = definitions.get(file.uri)?.sections.find(s=>s.name.toLowerCase()===name);
    spin(mount,"y",searchRadarRpm(radar));
  }
  return [...spins.values()];
}
