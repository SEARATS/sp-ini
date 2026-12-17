import {Euler, Matrix3, Matrix4, Quaternion, Vector3} from "three";
import type {parseObj} from "./meshes";

type Model=ReturnType<typeof parseObj>;
type ObjectMesh=Model["objects"][number];
export type Pose={position:number[];rotation:number[];scale:number[]};
export type Shape={points:Vector3[];normals:Vector3[];layout:string;triangles:number};
const cache=new WeakMap<ObjectMesh,Map<boolean,Shape>>();

// Canonicalize OBJ indices in encounter order. Preserve seams, winding, face
// boundaries and usemtl assignments, even for coincident positions.
export function objShape(model:Model,object:ObjectMesh,mirrorObjX:boolean):Shape|undefined {
  const cached=cache.get(object)?.get(mirrorObjX);
  if (cached) return cached;
  const points:Vector3[]=[], normals:Vector3[]=[], layout=[];
  const maps=[new Map<number,number>(),new Map<number,number>(),new Map<number,number>()];
  let triangles=0;
  for (const face of object.faces) {
    const corners=[];
    triangles+=face.indices.length-2;
    for (let i=0;i<face.indices.length;i++) {
      const corner=[];
      for (const [slot,index] of [face.indices[i],face.texcoords[i],face.normalIndices[i]].entries()) {
        if (slot && (Number.isNaN(index) || index===-1)) {corner.push(null); continue;}
        const map=maps[slot];
        if (!map.has(index)) {
          const v=[model.vertices,model.uvs,model.normals][slot][index];
          if (!v?.every(x=>Number.isFinite(Math.fround(x)))) return;
          map.set(index,map.size);
          if (slot===1) layout.push(v.map(Math.fround));
          else {
            const point=new Vector3().fromArray(v.map(Math.fround));
            if (!mirrorObjX) point.x*=-1; // Unity local space, before the preview's X reflection
            if (slot===2 && !point.lengthSq()) return;
            (slot===0 ? points : normals).push(point);
          }
        }
        corner.push(map.get(index));
      }
      corners.push(corner);
    }
    layout.push([face.material,corners]);
  }
  if (!triangles) return;
  const result={points,normals,layout:JSON.stringify(layout),triangles};
  if (!cache.has(object)) cache.set(object,new Map());
  cache.get(object).set(mirrorObjX,result);
  return result;
}

const rad=Math.PI/180;
export function localMatrix(pose:Pose) {
  const [x,y,z]=pose.rotation.map(n=>Math.fround(n)*rad);
  return new Matrix4().compose(new Vector3().fromArray(pose.position.map(Math.fround)),
    new Quaternion().setFromEuler(new Euler(x,y,z,"YXZ")),new Vector3().fromArray(pose.scale.map(Math.fround)));
}

// Use the widest baseline, then largest area and volume. A planar mesh has
// no observable thickness, so complete the basis with its oriented normal.
function mapping(a:Vector3[],b:Vector3[]) {
  const delta=(points:Vector3[],i:number)=>points[i].clone().sub(points[0]);
  const best=(score:(v:Vector3)=>number)=>{
    let index=0,max=0;
    for (let i=1;i<a.length;i++) {
      const n=score(delta(a,i));
      if (n>max) {max=n; index=i;}
    }
    return index;
  };
  const i=best(v=>v.lengthSq()),x=delta(a,i);
  const j=best(v=>v.cross(x).lengthSq()),z=x.clone().cross(delta(a,j));
  if (!x.lengthSq() || z.length()<1e-7*x.lengthSq()) return;
  z.normalize();
  const k=best(v=>Math.abs(v.dot(z)));
  const planar=Math.abs(delta(a,k).dot(z))<=1e-7*x.length();
  function basis(points:Vector3[]) {
    const u=delta(points,i),v=delta(points,j);
    const w=planar ? u.clone().cross(v).setLength(u.length()) : delta(points,k);
    return new Matrix4().makeBasis(u,v,w).setPosition(points[0]);
  }
  return basis(b).multiply(basis(a).invert());
}

function serialize(matrix:Matrix4) {
  const position=new Vector3(),rotation=new Quaternion(),scale=new Vector3();
  matrix.decompose(position,rotation,scale);
  const e=new Euler().setFromQuaternion(rotation,"YXZ");
  const clean=(n:number)=>Math.fround(Math.abs(n)<1e-12 ? 0 : n);
  const pose={position:position.toArray().map(clean),rotation:[e.x,e.y,e.z].map(n=>clean(n/rad)),scale:scale.toArray().map(clean)};
  const actual=localMatrix(pose);
  // A rotated part under nonuniform scaling can require shear. INI TRS
  // cannot represent that transform. Never substitute a best fit.
  if (!pose.scale.every(s=>s>0) || !matrix.elements.every((v,i)=>
      Number.isFinite(v) && Math.abs(actual.elements[i]-v)<=2e-6*Math.max(1,Math.abs(v)))) return;
  return pose;
}

function matches(a:Shape,b:Shape,left:Matrix4,right:Matrix4,tolerance:number) {
  const p=new Vector3(),q=new Vector3();
  for (let i=0;i<a.points.length;i++) {
    p.copy(a.points[i]).applyMatrix4(left);
    q.copy(b.points[i]).applyMatrix4(right);
    if (!(p.distanceTo(q)<=tolerance)) return false;
  }
  const l=new Matrix3().getNormalMatrix(left),r=new Matrix3().getNormalMatrix(right);
  return a.normals.every((n,i)=>p.copy(n).applyNormalMatrix(l).distanceTo(q.copy(b.normals[i]).applyNormalMatrix(r))<=1e-5);
}

// Source is the mesh we want to reuse. T_new * source = T_old * target.
export function compareShapes(source:Shape,target:Shape,old:Pose,parent=new Matrix4()) {
  if (source.layout!==target.layout || source.points.length!==target.points.length ||
      source.normals.length!==target.normals.length) return;
  if (source.points.every((v,i)=>v.equals(target.points[i])) && source.normals.every((v,i)=>v.equals(target.normals[i])))
    return {kind:"identical" as const};
  const map=mapping(source.points,target.points);
  if (!map || !(map.determinant()>0)) return;
  const span=target.points.reduce((s,v)=>Math.max(s,v.distanceTo(target.points[0])),0);
  if (!span || !matches(source,target,map,new Matrix4(),span*0.001)) return;
  const near={kind:"review" as const};
  if (!matches(source,target,map,new Matrix4(),span*1e-6) || !serialize(map)) return near;
  const previous=localMatrix(old);
  const pose=serialize(previous.clone().multiply(map));
  if (!pose) return near;
  const world=parent.clone().multiply(previous);
  const linear=new Matrix3().setFromMatrix4(world),offset=new Vector3();
  const size=target.points.reduce((s,v)=>Math.max(s,offset.copy(v).sub(target.points[0]).applyMatrix3(linear).length()),0);
  if (!size || !matches(source,target,parent.clone().multiply(localMatrix(pose)),world,size*2e-6)) return near;
  return {kind:"compensated" as const,pose};
}
