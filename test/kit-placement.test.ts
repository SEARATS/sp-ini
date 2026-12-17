import test from "node:test";
import assert from "node:assert/strict";
import {BoxGeometry,Group,Mesh,PlaneGeometry,Raycaster,Shape,ShapeGeometry,Vector3,Path} from "three";
import {placementGhost,placementPoint} from "../src/kit-placement";
import {boundaryCenters,snapTarget,type SnapHint} from "../src/kit-snap";

function preview() {
  const parent=new Group();
  parent.rotation.z=0.4;
  parent.position.set(4,5,6);
  parent.scale.set(2,1,3);
  const shape=new BoxGeometry(2,4,6).translate(5,2,-1).toNonIndexed();
  const positions=Buffer.from(shape.getAttribute("position").array.buffer as ArrayBuffer).toString("base64");
  return placementGhost(parent,{positions,uvs:""},[2,1,3],false);
}

test("center accounts for offset pivots, parent transform and packed scale",()=>{
  const ghost=preview(),{mesh}=ghost;
  const point=new Vector3(3.4,6,9);
  ghost.move(placementPoint(mesh,point,new Vector3(0,1,0),false));
  assert.ok(mesh.scale.equals(new Vector3(1,1,1)));
  assert.ok(mesh.localToWorld(new Vector3(5,2,-1)).distanceTo(point)<2e-6);
  assert.equal(new Raycaster().intersectObject(mesh).length,0);
  ghost.dispose();
  assert.equal(mesh.parent,null);
});

test("on surface places the lowest projected vertex on a tilted plane",()=>{
  const ghost=preview(),{mesh}=ghost;
  const origin=new Vector3(0.3,2,1),normal=new Vector3(-1,2,3).normalize();
  const p=placementPoint(mesh,origin,normal,true);
  ghost.move(p);
  assert.deepEqual(mesh.position.toArray(),[-p[0],p[1],p[2]]);
  const attr=mesh.geometry.getAttribute("position");
  const heights=Array.from({length:attr.count},(_,i)=>mesh.localToWorld(new Vector3().fromBufferAttribute(attr,i)).sub(origin).dot(normal));
  assert.ok(Math.abs(Math.min(...heights))<2e-6);
  ghost.move();
  assert.equal(mesh.visible,false);
});

test("snaps to a vertex, edge midpoint or triangle center in world space",()=>{
  const plane=new Mesh(new PlaneGeometry(2,2));
  plane.position.set(2,1,0);plane.updateMatrixWorld();
  const ray=new Raycaster(new Vector3(1.1,1.8,3),new Vector3(0,0,-1));
  assert.deepEqual(snapTarget(ray,[plane],new Set(["vertex"]),1).point.toArray(),[1,2,0]);
  assert.deepEqual(snapTarget(ray,[plane],new Set(["edge"]),1).point.toArray(),[1,1,0]);
  assert.ok(snapTarget(ray,[plane],new Set(["face"]),1).point.distanceTo(new Vector3(5/3,4/3,0))<1e-6);
  assert.equal(snapTarget(ray,[plane],new Set(["hole"]),1).kind,undefined);
  assert.equal(snapTarget(ray,[plane],new Set(["face","vertex","edge"]),1).kind,"vertex");
  assert.equal(snapTarget(ray,[plane],new Set(["vertex"]),0.01).kind,undefined);
});

test("both individual panels and the connected flat surface have centers across UV seams",()=>{
  const panels=new Mesh(new PlaneGeometry(4,2,2,1).toNonIndexed());
  panels.position.set(3,2,0);panels.updateMatrixWorld();
  for (const x of [2,3,4,2]) {
    const ray=new Raycaster(new Vector3(x+0.01,2.01,3),new Vector3(0,0,-1));
    const hit=snapTarget(ray,[panels],new Set(["vertex","edge","face","coplanar","hole"]),0.05);
    assert.equal(hit.kind,"coplanar");
    assert.ok(hit.point.distanceTo(new Vector3(x,2,0))<1e-6);
    assert.equal(snapTarget(ray,[panels],new Set(["face"]),0.05).kind,undefined);
    assert.equal(snapTarget(ray,[panels],new Set(),0.05).kind,undefined);
  }
});

test("a crease or disconnected edge separates adjacent panels",()=>{
  for (const gap of [true,false]) {
    const geometry=new PlaneGeometry(4,2,2,1).toNonIndexed();
    const pos=geometry.getAttribute("position");
    for (let i=6;i<pos.count;i++) {
      if (gap) pos.setX(i,pos.getX(i)+0.1);
      else pos.setZ(i,pos.getX(i)*0.5);
    }
    const ray=new Raycaster(new Vector3(-0.01,0,3),new Vector3(0,0,-1));
    assert.equal(snapTarget(ray,[new Mesh(geometry)],new Set(["coplanar"]),0.05).kind,undefined);
  }
});

test("nearby markers show enabled targets outside the snap radius without pulling the item",()=>{
  const panel=new Mesh(new PlaneGeometry(2,2)),hints:SnapHint[]=[];
  const ray=new Raycaster(new Vector3(0.2,0,3),new Vector3(0,0,-1));
  const hit=snapTarget(ray,[panel],new Set(["coplanar","vertex"]),0.04,hints);
  assert.equal(hit.kind,undefined);
  assert.equal(hit.point.x,0.2);
  assert.ok(hints.some(h=>h.kind==="coplanar" && h.point.length()<1e-6));
  assert.ok(hints.every(h=>h.kind==="coplanar"));
  const free:SnapHint[]=[];
  snapTarget(ray,[panel],new Set(),0.04,free);
  assert.deepEqual(free,[]);
});

test("hole centers work through empty space and ignore occluded or distant rims",()=>{
  const shape=new Shape();
  shape.moveTo(-3,-3).lineTo(-3,3).lineTo(3,3).lineTo(3,-3).closePath();
  const hole=new Path();
  hole.moveTo(0,-1).lineTo(2,-1).lineTo(2,1).lineTo(0,1).closePath();
  shape.holes.push(hole);
  const frame=new Mesh(new ShapeGeometry(shape).toNonIndexed());
  assert.equal(boundaryCenters(frame.geometry).length,2);
  const ray=new Raycaster(new Vector3(1.01,0,3),new Vector3(0,0,-1));
  assert.equal(snapTarget(ray,[frame],new Set(),0.1),undefined);
  assert.deepEqual(snapTarget(ray,[frame],new Set(["hole"]),0.1).point.toArray(),[1,0,0]);
  assert.equal(snapTarget(ray,[frame],new Set(["hole"]),0.001),undefined);
  const cover=new Mesh(new PlaneGeometry(5,5));
  cover.position.z=1;cover.updateMatrixWorld();
  assert.equal(snapTarget(ray,[frame,cover],new Set(["hole"]),0.1).kind,undefined);
});
