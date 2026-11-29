import {Vector3} from "three";
import {partNode} from "./entity-viewer";
import type {EntityPart, EntityScene} from "./entity-model";
import {metresPerUnit} from "./unit-context";

const resolution = 512;
export type AreaValues = Record<"frontalarea"|"sidearea"|"bottomarea",string>;

export function silhouettePart(part:EntityPart) {
  return part.visible && !part.collider && !!part.meshName && !/^dummy$|_coll|_lod|damage|_d$|cavitation|_dummy|wake/i.test(part.meshName);
}

// Cover each pixel centre once, including where several triangles overlap.
function projectedArea(meshes:Float64Array[], min:number[], max:number[], u:number,v:number) {
  const pitch = Math.max(max[u]-min[u],max[v]-min[v])*1.05/resolution;
  if (!(pitch>0)) return 0;
  const left = (min[u]+max[u]-resolution*pitch)/2, bottom = (min[v]+max[v]-resolution*pitch)/2;
  const stride=resolution+1, spans=new Int32Array(resolution*stride);
  for (const xyz of meshes) for (let i=0;i<xyz.length;i+=9) {
    const x=[0,3,6].map(j=>(xyz[i+j+u]-left)/pitch);
    const y=[0,3,6].map(j=>(xyz[i+j+v]-bottom)/pitch);
    const end=Math.min(resolution,Math.ceil(Math.max(...y)-0.5));
    for (let row=Math.max(0,Math.ceil(Math.min(...y)-0.5));row<end;row++) {
      let lo=Infinity,hi=-Infinity;
      for (let a=0,b=2;a<3;b=a++) {
        const centre=row+0.5;
        if ((y[a]>centre)===(y[b]>centre)) continue;
        const hit=x[a]+(centre-y[a])*(x[b]-x[a])/(y[b]-y[a]);
        lo=Math.min(lo,hit); hi=Math.max(hi,hit);
      }
      const start=Math.max(0,Math.ceil(lo-0.5)),stop=Math.min(resolution,Math.ceil(hi-0.5));
      if (stop>start) {spans[row*stride+start]++;spans[row*stride+stop]--;}
    }
  }
  let pixels=0;
  for (let row=0;row<resolution;row++) {
    let depth=0;
    for (let col=0;col<resolution;col++) {
      depth+=spans[row*stride+col];
      if (depth>0) pixels++;
    }
  }
  return pixels*(pitch*metresPerUnit)**2;
}

export function measureSilhouette(scene:EntityScene):AreaValues | undefined {
  const nodes=new Map(scene.parts.map(p=>[p.id,partNode(p)]));
  for (const p of scene.parts) nodes.get(p.parent)?.add(nodes.get(p.id));
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],meshes:Float64Array[]=[];
  const point=new Vector3();
  for (const part of scene.parts.filter(silhouettePart)) {
    const data=scene.geometry[part.geometry];
    if (!data) return;
    const buffer=Buffer.from(data.positions,"base64");
    if (!buffer.length || buffer.length%36) return;
    const vertices=new Float32Array(buffer.buffer,buffer.byteOffset,buffer.length/4), xyz=new Float64Array(vertices.length);
    const node=nodes.get(part.id);
    node.updateWorldMatrix(true,false);
    for (let i=0;i<xyz.length;i+=3) {
      point.fromArray(vertices,i).applyMatrix4(node.matrixWorld).toArray(xyz,i);
      for (let axis=0;axis<3;axis++) {
        min[axis]=Math.min(min[axis],xyz[i+axis]);max[axis]=Math.max(max[axis],xyz[i+axis]);
      }
    }
    meshes.push(xyz);
  }
  if (!meshes.length || ![...min,...max].every(Number.isFinite)) return;
  const format=(v:number)=>String(Number(v.toFixed(v>=100 ? 0 : v>=10 ? 1 : v>=1 ? 2 : 4)));
  const areas=[projectedArea(meshes,min,max,0,1),projectedArea(meshes,min,max,2,1),projectedArea(meshes,min,max,0,2)];
  if (!areas.some(a=>a>0)) return;
  return {frontalarea:format(areas[0]),sidearea:format(areas[1]),bottomarea:format(areas[2])};
}
