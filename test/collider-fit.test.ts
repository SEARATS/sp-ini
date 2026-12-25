import test from "node:test";
import assert from "node:assert/strict";
import {pickFit} from "../src/collider-inspector";
import {BoxGeometry,EdgesGeometry,Euler,Group,LineSegments,Mesh,PerspectiveCamera,Quaternion,Raycaster,SphereGeometry,Vector2,Vector3} from "three";
import {colliderDraft,colliderFit,type PrimitiveFit} from "../src/collider-fit";
import {transform} from "../src/entity-viewer";
import {entityParts} from "../src/entity-model";
import {parse} from "../src/ini";
import {colliderActions,colliderDiagnostics,replaceCollider} from "../src/collider-diagnostics";
import {TextDocument} from "vscode-languageserver-textdocument";
import {Catalog} from "../src/catalog";
import {checkIni} from "../src/analysis";
import {defaultMissingEntries} from "../src/missing-entries";
import {MeshFiles} from "../src/meshes";
import type {StockAssets} from "../src/stock-assets";

test("Collider Fit picks visible wires through nearer faces, with a pixel tolerance at either zoom",()=>{
  const camera=new PerspectiveCamera(90,1,.01,100),ray=new Raycaster();
  function target(id:string,x:number,z:number) {
    const box=new BoxGeometry(),line=new LineSegments(new EdgesGeometry(box)),face=new Mesh(box);
    line.position.set(x,0,z);
    line.add(face);
    face.visible=false;
    line.updateMatrixWorld(true);
    return {id,line,face};
  }
  const front=target("near",0,-3),back=target("far",.5,-6);
  for (const zoom of [1,2]) {
    camera.zoom=zoom;
    camera.updateProjectionMatrix();
    function pick(x:number,targets=[front,back]) {
      ray.setFromCamera(new Vector2(x/500,0),camera);
      return pickFit(ray,targets,1000);
    }
    assert.equal(pick(-4),"far");
    assert.equal(pick(-6),"near");
    assert.equal(pick(-6,[back]),undefined);
    assert.equal(pick(20,[back,front]),"near");
    assert.equal(pick(20,[back]),"far");
    assert.equal(pick(0,[]),undefined);
    assert.equal(pick(0,[target("behind",.5,3)]),undefined);
  }
});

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
  const warnings=new Set<string>();
  const edited=parse(doc.lines.join("\n").replace("[Colliders]","[Colliders]\nNumberOfMeshColliders=0")+"\nScale=2,,3");
  const [,inactive,active]=entityParts(edited,warnings);
  assert.equal(inactive.part.visible,false);
  assert.match(inactive.part.inactiveReason,/NumberOfMeshColliders=0/);
  assert.equal(active.part.visible,true);
  assert.deepEqual(active.part.scale,[1,1,1]);
  assert.ok(warnings.has("Invalid scale in [Seat]"));
});
test("fits translated and rotated box and round-trips the draft into mirrored preview coordinates",()=>{
  const radians=Math.PI/180;
  for (const [volume,shape] of [
    [6,new BoxGeometry(3,2,1).rotateX(.32).rotateZ(.76).translate(-3,5,7).toNonIndexed()],
    [1600,new BoxGeometry(200,2,4).applyQuaternion(new Quaternion().setFromEuler(
      new Euler(89.98*radians,10*radians,305*radians,"YXZ"))).toNonIndexed()]
  ] as const) {
    const points=shape.getAttribute("position");
    const fit=colliderFit(points.array);
    assert.equal(fit.best.type,"Box");
    assert.ok(fit.nearPerfect);
    assert.ok(fit.delta<1e-5);
    assert.ok(Math.abs(fit.volume/volume-1)<1e-5);
    const draft=colliderDraft("Cabin",[fit.best],["Cabin_fit_1"]);
    assert.match(draft,/^\[Cabin_fit_1_2\]/);
    const doc=parse("[Models]\n[Colliders]\nCollider1=Cabin_fit_1_2\n"+draft);
    const {part}=entityParts(doc,new Set())[1],node=new Group();
    transform(node,part.position,part.rotation);
    for (let i=0;i<points.count;i++) assert.ok(contains({type:"Box",size:new Vector3(...part.scale),
      center:node.position,rotation:node.quaternion},new Vector3().fromBufferAttribute(points,i)));
  }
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

async function replacement(text:string,shape:BoxGeometry|SphereGeometry=new BoxGeometry(2,4,6).translate(-3,5,7)) {
  const positions=Buffer.from(shape.getAttribute("position").array.buffer).toString("base64");
  const stock={directory:"test",read:async()=>({positions})} as unknown as StockAssets;
  const doc=parse(text),file=TextDocument.create("file:///ship.ini","seapower-ini",3,text);
  const line=doc.entries.find(k=>k.value==="Cube").line;
  const action=await replaceCollider(file,doc,line,new Catalog(),new MeshFiles(()=>undefined),stock,true);
  if (!action) return;
  const change=action.edit.documentChanges[0];
  assert.ok("edits" in change);
  assert.equal(change.textDocument.version,3);
  return TextDocument.applyEdits(file,change.edits);
}

const registered=["[Models]","ResourcesRoot=packed","ResourcesMesh=Main","[Colliders]",
  "NumberOfMeshColliders=3 ; keep","MeshCollider1=Front"," MeshCollider2 = Cabin // center",
  "MeshCollider3=Rear # aft","NumberOfColliders=1","Collider1=Seat","[Cabin]",
  "Collider=Cube // shape","Rotation=12,34,56 ; ignored on mesh","[Detail]","Collider=Cabin"].join("\r\n");
test("one versioned replacement moves the registration and preserves comments, references and CRLF",async()=>{
  const result=await replacement(registered);
  assert.equal(result,["[Models]","ResourcesRoot=packed","ResourcesMesh=Main","[Colliders]",
    "NumberOfMeshColliders=2 ; keep","MeshCollider1=Front","MeshCollider2=Rear # aft",
    "NumberOfColliders=2","Collider1=Seat"," Collider2 = Cabin // center","[Cabin]",
    "Collider=Box // shape","Position=3,5,7","Scale=2,4,6","Layer=Default",
    "Rotation=0,0,0 ; ignored on mesh","[Detail]","Collider=Cabin"].join("\r\n"));
});

test("a sphere can create the primitive list and leave zero mesh entries",async()=>{
  const text="[Models]\nResourcesRoot=packed\n[Colliders]\nNumberOfMeshColliders=1\nMeshCollider1=Ball\n[Ball]\nCollider=Cube";
  const result=await replacement(text,new SphereGeometry(2,48,32));
  assert.match(result,/NumberOfColliders=1\nCollider1=Ball/);
  assert.match(result,/NumberOfMeshColliders=0\n\[Ball\]\nCollider=Sphere/);
  assert.doesNotMatch(result,/MeshCollider1=/);
});

test("ambiguous lists and mesh-specific behavior never get automatic collider edits",async()=>{
  for (const text of [registered.replace("MeshCollider3=","MeshCollider4="),registered.replace("Colliders=3","Colliders=4"),
    registered.replace("Collider1=Seat","Collider1=Cabin"),registered.replace("Rotation=","Kinematic=True\nRotation="),
    registered.replaceAll("Cabin","coll_ph"),registered.replace("[Colliders]","ResourcesMeshHullCollider=Cube\n[Colliders]")])
    assert.equal(await replacement(text),undefined);
  assert.equal(await replacement(registered,new SphereGeometry(2,8,6)),undefined);
});

test("multi-box search varies spacing and individual orientations while enclosing every sampled segment",()=>{
  function rings(levels:number[][]) {
    const points:Vector3[]=[];
    for (const [z,a,b,r] of levels) for (const x of [a,-a]) for (const y of [b,-b])
      points.push(new Vector3(x*Math.cos(r)-y*Math.sin(r),y*Math.cos(r)+x*Math.sin(r),z));
    const fit=colliderFit(points.flatMap(v=>v.toArray()));
    const result=fit.split(2);
    assert.equal(result.parts.length,2);
    assert.equal(fit.split(2),result);
    for (const a of points) for (const b of points) for (let i=0;i<=30;i++)
      assert.ok(result.parts.some(p=>contains(p,a.clone().lerp(b,i/30))));
    return result;
  }
  const taper=rings([[0,2,1,0],[3,2,1,0],[4,0,0,0]]);
  assert.ok(taper.delta<.1);
  assert.ok(Math.abs(taper.parts[0].size.z-taper.parts[1].size.z)>1);
  const twist=rings([[0,2,1,0],[2,2,1,0],[4,2,1,.52]]);
  const a=twist.parts[0].rotation,b=twist.parts[1].rotation;
  assert.ok(Math.abs(Math.sin(2*a.angleTo(b)))>.1);
});
