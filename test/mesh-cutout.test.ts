import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {BoxGeometry,Vector3} from "three";
import {buildCatalog} from "../src/catalog";
import {entityAssets} from "../src/entity-assets";
import {entityResourceSources} from "../src/entity-resources";
import {entityGeometry} from "../src/entity-viewer";
import {parse} from "../src/ini";
import {Materials} from "../src/materials";
import {MeshFiles} from "../src/meshes";

const sheet=`o Sheet
v -2 -2 0
v 2 -2 0
v 2 2 0
v -2 2 0
vt 0 0
vt 1 0
vt 1 1
vt 0 1
vn 0 0 1
f 1/1/1 2/2/1 3/3/1 4/4/1`;

function boxes(...centers:number[]) {
  const vertices=new BoxGeometry().toNonIndexed().getAttribute("position");
  const lines=["o Mask"];
  for (const x of centers) for (let i=0;i<vertices.count;i++) {
    lines.push("v "+(x+vertices.getX(i))+" "+vertices.getY(i)+" "+vertices.getZ(i));
    if (i%3===2) lines.push("f -3 -2 -1");
  }
  return lines.join("\n");
}

test("part-local Mesh CutOut clips streamed geometry without altering shared sources or colliders",async t=>{
  const root=await mkdtemp(join(tmpdir(),"sp-cutout-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const uri=pathToFileURL(join(root,"ship.ini")).href;
  await mkdir(join(root,"vessels","cutouts"),{recursive:true});
  const mask=join(root,"vessels","cutouts","mask.obj");
  await writeFile(mask,boxes(-1,1));
  await writeFile(join(root,"plate.obj"),sheet);
  const catalog=await buildCatalog([{dir:root,source:"Workspace"}]);
  const meshes=new MeshFiles(), watched=new Set<string>();
  const cut="CutOutRootMesh=vessels/cutouts/mask.obj\nCutOutMesh=Mask";
  const model="[Models]\nResourcesRoot=plate.obj\nResourcesMesh=Sheet\n";
  async function preview(text:string) {
    const doc=parse(model+text), sources=await entityResourceSources(doc,uri,catalog);
    const streamed=new Map<number,string>();
    const scene=await entityAssets(doc,uri,catalog,meshes,new Materials(()=>undefined),undefined,{},sources,
      new AbortController().signal,async chunk=>{
        if (chunk.kind!=="geometry") return;
        if (chunk.data) streamed.set(chunk.index,chunk.data.positions);
        assert.ok(streamed.has(chunk.index));
      },file=>watched.add(file));
    function area(id:string) {
      const index=scene.parts.find(p=>p.id===id).geometry;
      if (index===undefined) return 0;
      assert.equal(streamed.get(index),scene.geometry[index].positions);
      const geo=entityGeometry(scene.geometry[index]);
      const {position,uv,normal}=geo.attributes;
      const points=[];
      for (let i=0;i<position.count;i++) {
        const p=new Vector3().fromBufferAttribute(position,i);
        assert.ok(Math.abs(uv.getX(i)-(2-p.x)/4)<1e-6);
        assert.ok(Math.abs(uv.getY(i)-(2+p.y)/4)<1e-6);
        assert.equal(normal.getZ(i),1);
        points.push(p);
      }
      let result=0;
      for (let i=0;i<points.length;i+=3) {
        const [a,b,c]=points.slice(i,i+3);
        const z=b.clone().sub(a).cross(c.clone().sub(a)).z;
        assert.ok(z>0);
        result+=z/2;
      }
      return result;
    }
    return {area,scene};
  }
  const text=cut+"\n[Submodels]\nA=Trim\nB=Full\nC=Both\n[Trim]\nMesh=Sheet\nPosition=10,0,0\n"+
    cut+"\nCutOutMeshReverse=True\nCutOutRotation=0,0,90\nCutOutPosition=0.5,0,0\nCutOutScale=1,2,1\n"+
    "[Full]\nMesh=Sheet\n[Both]\nMesh=Sheet\n"+cut+"\n[Colliders]\nCollider1=Solid\n[Solid]\nCollider=Sheet\n"+cut;
  const {area,scene}=await preview(text);
  assert.deepEqual(scene.warnings,[]);
  assert.ok(watched.has(pathToFileURL(mask).href));
  assert.deepEqual(["models","trim","full","both","solid"].map(area),[14,4,16,14,16]);
  const trim=entityGeometry(scene.geometry[scene.parts.find(p=>p.id==="trim").geometry]);
  trim.computeBoundingBox();
  assert.deepEqual(trim.boundingBox.min.toArray(),[-1.5,-1.5,0]);
  assert.deepEqual(trim.boundingBox.max.toArray(),[0.5,1.5,0]);
  await writeFile(mask,boxes(0));
  assert.equal((await preview(cut)).area("models"),15);
  assert.equal((await preview(cut+"\nCutOutScale=6,6,6")).area("models"),0);
  await writeFile(mask,boxes(0).split("\n").slice(0,-1).join("\n"));
  for (const bad of [cut,cut+"\nCutOutScale=0,1,1",cut.replace("=Mask","=Missing")]) {
    const fallback=await preview(bad);
    assert.equal(fallback.area("models"),16);
    assert.match(fallback.scene.warnings.join(" "),/CutOutMesh skipped in \[Models\]/);
  }
});
