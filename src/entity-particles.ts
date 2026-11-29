import {field, type IniSource, type parse} from "./ini";
import type {Vector} from "./entity-model";
import type {StockAssets} from "./stock-assets";
import {knot} from "./flight-speeds";

export interface ParticleSystemData {
  origins:Vector[];
  transforms:{position:Vector; rotation:[number,number,number,number]; scale:Vector}[];
  shapePosition:Vector;
  shapeRotation:Vector;
  shapeScale:Vector;
  velocity:[number,number][];
  worldVelocity:boolean;
  size:number;
  life:number;
  rate:number;
}
export interface EntityEmitter {
  id:string;
  name:string;
  resource:string;
  source?:IniSource;
  position:Vector;
  speed:number;
  systems:ParticleSystemData[];
}

const names=["Cavitation","BowWave","PropWash","FunnelSmoke","SailWave","Bubbles","ExhaustSmoke"];
export function particleField(key:string) {
  return names.find(name=>name.toLowerCase()===key.replace(/Position$/i,"").toLowerCase());
}
export function particleDetails(emitter:EntityEmitter) {
  const display=(n:number)=>Number(n.toPrecision(3));
  return emitter.systems.map(s=>`${display(s.rate)} particles/s · ${display(s.life)} s lifetime · ${display(s.size)} uu initial size`).join("\n");
}
export async function entityParticles(doc:ReturnType<typeof parse>, stock:StockAssets, warnings:Set<string>, only?:string) {
  const section=doc.sections.find(s=>/^particles$/i.test(s.name));
  const foam=doc.sections.find(s=>/^foam$/i.test(s.name));
  const knots=Number(field(foam,"velocityformaxparticles")?.value ?? 15);
  const speed=Number.isFinite(knots) ? Math.max(0,knots)*knot : 0;
  const emitters:EntityEmitter[]=[];
  for (const name of names) {
    if (only && only!==name) continue;
    const assignment=field(section,name.toLowerCase());
    const resource=assignment?.value;
    if (!resource || /^(?:false|none|null)$/i.test(resource)) continue;
    const atRoot=name==="Bubbles" || name==="ExhaustSmoke";
    const offset=atRoot ? undefined : field(section,name.toLowerCase()+"position")?.value;
    const position=(offset ?? "0,0,0").split(",").map(Number);
    if (position.length!==3 || position.some(v=>!Number.isFinite(v))) {
      warnings.add("Invalid "+name+"Position in [Particles]");
      continue;
    }
    const path=resource.replaceAll("\\","/").replace(/\.prefab$/i,"");
    const systems=await stock.read("ParticlePrefab",path.split("/").pop(),path);
    if (systems?.length) emitters.push({id:"particle:"+name, name,resource,source:assignment.source,position:position as Vector,speed,systems});
    else warnings.add("No particle preview for "+name+" ("+resource+")");
  }
  return emitters;
}
