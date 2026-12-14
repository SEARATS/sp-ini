import {test} from "node:test";
import assert from "node:assert/strict";
import {Vector3} from "three";
import {mirrorPose,mirrorEdits} from "../src/mirror";
import {worldMatrix} from "../src/preview-notes";
import {entityParts} from "../src/entity-model";
import {parse} from "../src/ini";

const fixture="[Models]\nMesh=base\n[Submodels]\nGeneral_1=Parent\nGeneral_2=Window\n[Parent]\nMesh=cab\nRotation=25,55,0\nScale=2,3,1\n[Window]\nParent=Parent\nMesh=glass\nMaterial=blue\nPosition=1,2,3\nRotation=55,10,20\nScale=3,1,2\n[Window_Mirror1]";
const parts=(text:string)=>entityParts(parse(text),new Set()).map(p=>p.part);
test("mirror twice restores the pose under rotated and scaled parents",()=>{
  const [,parent,part]=parts(fixture);
  for (const axis of [0,1,2]) {
    const mirrored=mirrorPose(part,axis);
    const local=new Vector3(4,5,6);
    const expected=local.clone().applyMatrix4(worldMatrix(part,[]));
    expected.setComponent(axis,-expected.getComponent(axis));
    expected.applyMatrix4(worldMatrix(parent,[]));
    const actual=local.applyMatrix4(worldMatrix({...part,...mirrored},[parent]));
    assert.ok(actual.distanceTo(expected)<1e-9);
    assert.deepEqual({...part,...mirrorPose(mirrored,axis)},part);
  }
});

test("mirror allocates a unique reference, preserves material and supports numbered lists",()=>{
  for (const input of [fixture,fixture.replace("[Submodels]","NumberOfSubModels=2").replaceAll("General_","SubModel")]) {
    const part=parts(input)[2],lines=input.split("\n");
    const changes=mirrorEdits(input,{header:"Window",line:lines.indexOf("[Window]"),uri:"file:///a.ini"},part,0,"\n",[]);
    for (const {line,start,length,text} of changes) lines[line]=lines[line].slice(0,start)+text+lines[line].slice(start+length);
    const output=lines.join("\n");
    assert.match(output,/\[Window_Mirror2\]\nParent=Parent\nMesh=glass\nMaterial=blue/);
    if (input.includes("NumberOf")) assert.match(output,/NumberOfSubModels=3[\s\S]*SubModel3=Window_Mirror2/);
    assert.equal(parts(output).find(p=>p.id==="window_mirror2").position[0],-1);
  }
});
