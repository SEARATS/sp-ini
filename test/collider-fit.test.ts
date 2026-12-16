import test from "node:test";
import assert from "node:assert/strict";
import {BoxGeometry,Euler,Group,Quaternion,SphereGeometry,Vector3} from "three";
import {colliderDraft,colliderFit,type PrimitiveFit} from "../src/collider-fit";
import {transform} from "../src/entity-viewer";
import {entityParts} from "../src/entity-model";
import {parse} from "../src/ini";
import {colliderActions,colliderDiagnostics} from "../src/collider-diagnostics";
import {Catalog} from "../src/catalog";
import {checkIni} from "../src/analysis";
import {defaultMissingEntries} from "../src/missing-entries";
import {MeshFiles} from "../src/meshes";
import type {StockAssets} from "../src/stock-assets";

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
  assert.ok(fit.nearPerfect);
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

test("a small missing corner fails the shape check even when volume agrees",()=>{
  const points=[];
  for (const x of [0,1]) for (const y of [0,1]) for (const z of [0,1])
    if (!(x && y && z)) points.push(x,y,z);
  const fit=colliderFit([...points,.8,1,1,1,.8,1,1,1,.8]);
  assert.ok(fit.delta<.01);
  assert.equal(fit.nearPerfect,false);
});

const unit="[Models]\nResourcesRoot=demo.obj\nResourcesMesh=Ship\n[Colliders]\nMeshCollider1=Cabin\nCollider1=Other\n[Other]\nCollider=Cube\n[Cabin]\nCollider=Cube";
test("registered exact OBJ fit offers review on the authored line, never a blind replacement",async()=>{
  const obj="o Cube\nv 0 0 0\nv 0 0 1\nv 0 1 0\nv 0 1 1\nv 1 0 0\nv 1 0 1\nv 1 1 0\nv 1 1 1\nf 1 2 4 3\nf 5 7 8 6\nf 1 5 6 2\nf 3 4 8 7\nf 1 3 7 5\nf 2 6 8 4";
  const catalog=new Catalog(),doc=parse(unit);
  catalog.assets.set("demo.obj",[{file:{uri:"file:///demo.obj",full:"demo.obj",source:"Workspace"}}]);
  const meshes=new MeshFiles(()=>({version:1,getText:()=>obj}));
  const index={checked:catalog,full:catalog,excludes:()=>false};
  const issues=(await checkIni(doc,"file:///ship.ini",index,defaultMissingEntries,meshes)).filter(d=>d.code==="primitive-collider-fit");
  assert.equal(issues.length,1);
  assert.equal(issues[0].range.start.line,9);
  assert.match(issues[0].message,/Box/);
  const [action]=colliderActions(issues,doc,"file:///ship.ini",4);
  assert.equal(action.edit,undefined);
  assert.deepEqual(action.command.arguments,["file:///ship.ini",4,"cabin"]);
  assert.deepEqual(await colliderDiagnostics(parse(unit+" ; sp-ini-ignore primitive-collider-fit"),catalog,meshes),[]);
  assert.deepEqual(await colliderDiagnostics(doc,catalog,meshes,undefined,()=>false),[]);
});

test("packed round mesh suggests a sphere only with uniform scale",async()=>{
  const positions=Buffer.from(new SphereGeometry(2,48,32).getAttribute("position").array.buffer).toString("base64");
  const stock={directory:"test",read:async(kind,name,root)=>{
    assert.deepEqual([kind,name,root],["MeshGeometry","Cube","packed"]);
    return {positions};
  }} as unknown as StockAssets;
  const check=(suffix:string)=>colliderDiagnostics(parse(unit.replace("demo.obj","packed")+suffix),new Catalog(),new MeshFiles(()=>undefined),stock);
  assert.match((await check(""))[0].message,/Sphere/);
  assert.deepEqual(await check("\nScale=1,2,1"),[]);
});
