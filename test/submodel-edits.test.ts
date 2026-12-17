import {test} from "node:test";
import assert from "node:assert/strict";
import {Group,Vector3} from "three";
import {editableSections,transformEdits} from "../src/submodel-edits";
import {transform} from "../src/entity-viewer";
import {localValues,TransformHistory} from "../src/submodel-editor";
import type {EntityPart} from "../src/entity-model";

const uri="file:///project/truck.ini";
const source={uri,line:2,header:"Cab"};
const part={id:"cab",source} as EntityPart;
const text="[Submodels]\r\nSubModel1=Cab\r\n[Cab] ; cab section\r\n  pOSition = 1.000,2,3    // preserve\r\nMesh=box\r\n[Other]\r\nMesh=box";
test("transform edits preserve comments, indentation, unrelated sections and existing precision",()=>{
  const edits=transformEdits(text,source,{Position:[1,-2,3],Scale:[1,2,3],Rotation:[90,0,0]},"\r\n");
  const lines=text.split("\r\n");
  for (const {line,start,length,text:value} of edits)
    lines[line]=lines[line].slice(0,start)+value+lines[line].slice(start+length);
  assert.equal(lines.join("\r\n"),text.replace("1.000,2","1.000,-2").replace("cab section","cab section\r\nRotation=90,0,0\r\nScale=1,2,3"));
});
test("only declared, unique, current-document submodels are editable",()=>{
  assert.equal(editableSections(text,uri,[part]).size,1);
  assert.equal(editableSections(text,uri+"2",[part]).size,0);
  assert.equal(editableSections(text+"\n[Cab]",uri,[part]).size,0);
  assert.equal(editableSections(text.replace("SubModel1=Cab","SubModel1=Other"),uri,[part]).size,0);
  assert.equal(editableSections(text,uri,[{...part,collider:true}]).size,0);
  assert.throws(()=>transformEdits(text,source,{Position:[NaN,0,1]},"\n"));
  assert.throws(()=>transformEdits(text.replace("Mesh=box","Position=1,2,3"),source,{Position:[1,2,3]},"\n"));
});
test("editor reads back parent-local XYZ and Unity Euler angles under a rotated, scaled parent",()=>{
  const parent=new Group(),child=new Group();
  parent.add(child);
  parent.rotation.set(0.5,0.7,-0.4);
  parent.scale.set(2,3,4);
  transform(child,[2,3,-5],[15,40,-30]);
  child.scale.set(2,1,3);
  parent.updateMatrixWorld();
  assert.deepEqual(localValues(child,"translate"),[2,3,-5]);
  assert.deepEqual(localValues(child,"scale"),[2,1,3]);
  assert.deepEqual(localValues(child,"rotate").map(Math.round),[15,40,-30]);
  child.position.add(new Vector3(1,0,0));
  assert.deepEqual(localValues(child,"translate"),[1,3,-5]);
});

test("declared boxes and spheres are editable, mesh colliders and uncounted entries are not",()=>{
  const input="[Colliders]\nNumberOfColliders=2\nCollider1=Body\nCollider2=Ball\nMeshCollider1=Hull\nCollider3=Other\n[Body]\nCollider=Box\n[Ball]\nCollider=Sphere\n[Hull]\nCollider=HullMesh\n[Other]\nCollider=Box";
  const parts=["Body","Ball","Hull","Other"].map((header,i)=>({
    source:{uri,line:6+i*2,header},id:header.toLowerCase(),collider:true,
    primitive:i===1?"sphere":"box"
  } as EntityPart));
  assert.deepEqual([...editableSections(input,uri,parts).keys()],["body","ball"]);
});

test("each gesture is one step and changing direction clears redo",()=>{
  const history=new TransformHistory();
  const draft:Pick<EntityPart,"position"|"rotation"|"scale">={position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]};
  history.begin(draft);
  draft.position[1]=3;
  history.begin(draft);
  draft.position[1]=4;
  history.finish(draft);
  history.begin(draft);
  draft.scale[2]=2;
  const moved=history.step(draft,false);
  assert.deepEqual(moved.scale,[1,1,1]);
  assert.deepEqual(moved.position,[0,4,0]);
  const original=history.step(moved,false);
  assert.deepEqual(original.position,[0,0,0]);
  assert.equal(history.step(original,false),undefined);
  assert.deepEqual(history.step(original,true),moved);
  history.begin(moved);
  moved.rotation[1]=25;
  assert.equal(history.step(moved,true),undefined);
  assert.deepEqual(history.step(moved,false).rotation,[0,0,0]);
});

test("color-only gestures support undo and redo",()=>{
  const history=new TransformHistory();
  const draft:Pick<EntityPart,"position"|"rotation"|"scale"> & {color:string}={position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],color:"#ff0000"};
  history.begin(draft);
  draft.color="#0044ff";
  history.finish(draft);
  const original=history.step(draft,false);
  assert.equal(original.color,"#ff0000");
  assert.equal(history.step(original,true).color,draft.color);
});
