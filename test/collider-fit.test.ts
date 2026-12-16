import test from "node:test";
import assert from "node:assert/strict";
import {BoxGeometry,Euler,Group,Quaternion,SphereGeometry,Vector3} from "three";
import {colliderDraft,colliderFit,type PrimitiveFit} from "../src/collider-fit";
import {transform} from "../src/entity-viewer";
import {entityParts} from "../src/entity-model";
import {parse} from "../src/ini";

function contains(p:PrimitiveFit,v:Vector3) {
  const local=v.clone().sub(p.center).applyQuaternion(p.rotation.clone().invert());
  return p.type==="Sphere" ? local.length()<=p.size.x/2+1e-6 :
    local.toArray().every((s,i)=>Math.abs(s)<=p.size.getComponent(i)/2+1e-6);
}
test("only registered MeshCollider entries are eligible for fitting",()=>{
  const doc=parse("[Models]\n[Colliders]\nMeshCollider1=Body\nCollider1=Seat\n[Body]\nCollider=body_mesh\nKinematic=True\n[Seat]\nCollider=Box");
  const [,body,seat]=entityParts(doc,new Set());
  assert.equal(body.part.meshCollider,true);
  assert.equal(body.part.kinematic,true);
  assert.equal(seat.part.meshCollider,undefined);
});
test("fits translated and rotated box and round-trips the draft into mirrored preview coordinates",()=>{
  const shape=new BoxGeometry(3,2,1).rotateX(.32).rotateZ(.76).translate(-3,5,7).toNonIndexed();
  const points=shape.getAttribute("position");
  const fit=colliderFit(points.array);
  assert.equal(fit.best.type,"Box");
  assert.ok(fit.delta<1e-5);
  assert.ok(Math.abs(fit.volume-6)<1e-5);
  const draft=colliderDraft("Cabin",[fit.best],["Cabin_fit_1"]);
  assert.match(draft,/^\[Cabin_fit_1_2\]/);
  const doc=parse("[Models]\n[Colliders]\nCollider1=Cabin_fit_1_2\n"+draft);
  const {part}=entityParts(doc,new Set())[1],node=new Group();
  transform(node,part.position,part.rotation);
  for (let i=0;i<points.count;i++) assert.ok(contains({type:"Box",size:new Vector3(...part.scale),
    center:node.position,rotation:node.quaternion},new Vector3().fromBufferAttribute(points,i)));
});
test("fits the sphere by diameter, without treating a coarse approximation as exact",()=>{
  const points=new SphereGeometry(2,32,20).translate(1,2,3).getAttribute("position");
  const fit=colliderFit(points.array);
  assert.equal(fit.best.type,"Sphere");
  assert.ok(fit.delta>0 && fit.delta<.02);
  assert.ok(Math.abs(fit.best.size.x-4)<1e-6);
  for (let i=0;i<points.count;i++) assert.ok(contains(fit.best,new Vector3().fromBufferAttribute(points,i)));
});
test("compound fit encloses the convex solid between vertices and reduces extra volume",()=>{
  const vertices:Vector3[]=[];
  const q=new Quaternion().setFromEuler(new Euler(.2,.5,.6));
  for (const z of [-1,1]) for (const [x,y] of [[0,0],[4,0],[0,3]]) vertices.push(new Vector3(x,y,z).applyQuaternion(q));
  const fit=colliderFit(vertices.flatMap(v=>v.toArray()));
  assert.ok(Math.abs(fit.volume-12)<1e-6);
  const split=fit.split(6);
  assert.equal(split.parts.length,6);
  assert.ok(split.delta<fit.delta/3);
  for (let i=0;i<=40;i++) for (let j=0;j<=40-i;j++) for (const z of [-1,0,1]) {
    const point=new Vector3(i/10,j*3/40,z).applyQuaternion(q);
    assert.ok(split.parts.some(p=>contains(p,point)));
  }
  assert.throws(()=>fit.split(0));
  assert.throws(()=>fit.split(9));
});
test("rejects flat, empty, malformed and over-budget input",()=>{
  for (const points of [[],[1,2],[0,0,0,1,0,0,1,1,0,0,1,0],[NaN,0,1],new Float32Array(300003)])
    assert.equal(colliderFit(points),undefined);
});
