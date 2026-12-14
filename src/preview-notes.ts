import {Box3,Euler,Matrix4,Vector3} from "three";
import type {EntityPart,EntityScene} from "./entity-model";
import type {IniSource} from "./ini";

export interface PreviewNote {message:string; links:{name:string;source:IniSource}[]}

export function note(scene:EntityScene,message:string,part:EntityPart,source=part.source) {
  const notes=scene.notes??=[];
  let group=notes.find(n=>n.message===message);
  if (!group) notes.push(group={message,links:[]});
  if (source) group.links.push({name:part.name,source});
}

export function levels(value:string|undefined,name:string) {
  const count=Number(value);
  if (/nav_lights|landing_lights/i.test(name) || !Number.isInteger(count) || count<1) return [];
  return Array.from({length:Math.min(count,16)},(_,i)=>i+1);
}

export function worldMatrix(part:EntityPart,parts:EntityPart[]) {
  const world=new Matrix4(), seen=new Set<string>();
  while (part && !seen.has(part.id)) {
    seen.add(part.id);
    const [x,y,z]=part.rotation.map(v=>v*Math.PI/180);
    const local=new Matrix4().makeRotationFromEuler(new Euler(x,-y,-z,"YXZ"));
    local.scale(new Vector3(...part.scale));
    local.setPosition(-part.position[0],part.position[1],part.position[2]);
    world.premultiply(local);
    part=parts.find(p=>p.id===part.parent);
  }
  return world;
}

export function extent(encoded:string,world:Matrix4) {
  const bytes=Buffer.from(encoded,"base64");
  const box=new Box3(), point=new Vector3();
  for (let i=0;i+12<=bytes.length;i+=12)
    box.expandByPoint(point.set(bytes.readFloatLE(i),bytes.readFloatLE(i+4),bytes.readFloatLE(i+8)).applyMatrix4(world));
  return box.getSize(point);
}

// Ignore small details that intentionally disappear in a simplified silhouette.
export function sizeMismatch(base:Vector3,other:Vector3) {
  const largest=Math.max(...base.toArray());
  return largest>0 && base.toArray().some((size,i)=>size>=largest*.15 &&
    (other.getComponent(i)>size*1.5 || other.getComponent(i)<size*.6));
}
