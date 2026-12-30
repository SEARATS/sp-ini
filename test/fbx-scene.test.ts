import {test} from "node:test";
import assert from "node:assert/strict";
import {Box3,LoadingManager,Matrix4} from "three";
import {packPreview} from "../src/fbx-reader";
import {previewFbx} from "../src/fbx-scene";

test("large previews share one buffer without losing mesh or material boundaries",()=>{
  const scene = {axes:[0,2,4],nodes:[],meshes:Array.from({length:75},(_,i)=>({
    name:String(i),positions:Float32Array.of(i,1,-0.5),normals:Float32Array.of(0,1,0),
    uvs:new Float32Array(),indices:Uint32Array.of(i,3,2),slots:Uint32Array.of(i%2)
  })),materials:[1,2].map(i=>({name:String(i),path:"",color:[1,1,1],content:Uint8Array.of(i,0,255)}))};
  const packed=structuredClone(packPreview(scene));
  assert.deepEqual(packed,scene);
  const views=[...packed.meshes.flatMap(m=>[m.positions,m.normals,m.uvs,m.indices,m.slots]),...packed.materials.map(m=>m.content)];
  assert.equal(new Set(views.map(v=>v.buffer)).size,1);
});

test("FBX framing sees parent scale and geometry offsets before the first render",()=>{
  const identity=new Matrix4().toArray();
  const model=previewFbx({
    axes:[0,2,4],materials:[],nodes:[
      {index:0,id:"0",parent:-1,name:"root",mesh:-1,materials:[],local:new Matrix4().makeScale(100,100,100).toArray(),geometric:identity},
      {index:1,id:"1",parent:0,name:"deck",mesh:0,materials:[],local:identity,geometric:new Matrix4().makeTranslation(4,0,0).toArray()}
    ],
    meshes:[{name:"deck",positions:Float32Array.of(0,0,0,1,0,0,0,1,0),normals:new Float32Array(9),
      uvs:new Float32Array(0),indices:Uint32Array.of(0,1,2),slots:Uint32Array.of(0)}]
  },"",new LoadingManager());
  const box=new Box3().setFromObject(model);
  assert.deepEqual(box.min.toArray(),[400,0,0]);
  assert.deepEqual(box.max.toArray(),[500,100,0]);
  model.updateMatrixWorld(true);
  assert.ok(box.equals(new Box3().setFromObject(model)));
});
