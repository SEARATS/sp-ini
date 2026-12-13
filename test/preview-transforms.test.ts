import {test} from "node:test";
import assert from "node:assert/strict";
import {LoadingManager} from "three";
import {parse} from "../src/ini";
import {editableSections} from "../src/submodel-edits";
import {transformLines,updatedParts} from "../src/preview-transforms";
import {assembledEntity,patchEntity} from "../src/entity-viewer";
import type {EntityScene,EntityPart} from "../src/entity-model";

const uri="file:///design.ini";
const initial=["[Submodels]","SubModel1=Cab","SubModel2=Window","[Cab]","Mesh=cab","Position=1,2,3",
  "Scale=1,1,1","[Window]","Parent=Cab","Mesh=glass","Rotation=0,0,0","  scale = 1,1,1  // dimensions"].join("\r\n");
function fixture():EntityScene {
  const part=(header:string,line:number,parent:string):EntityPart=>({
    id:header.toLowerCase(),name:header,parent,source:{uri,header,line},visible:true,collider:false,
    position:[1,2,3],scale:[1,1,1],rotation:[0,0,0]
  });
  return {parts:[part("Cab",3,undefined),part("Window",7,"cab")],geometry:[],textures:[],warnings:[]};
}
function tracker(text=initial,scene=fixture()) {
  const doc=parse(text);
  return transformLines(doc,scene,editableSections(doc,uri,scene.parts));
}
test("coordinate edits and undo preserve nodes and match a fresh assembly",()=>{
  const initialScene=fixture();
  const track=tracker(initial,initialScene);
  const manager=new LoadingManager();
  const view=assembledEntity(initialScene,manager);
  const node=view.nodes.get("window");
  const next=initial.replace("1,2,3","-3.2,1,7").replace("0,0,0","30,60,90").replace("1,1,1  //","2,1,.5  //");
  const changes=track(next);
  assert.equal(changes.length,3);
  const edited={...initialScene,parts:updatedParts(initialScene.parts,changes)};
  assert.equal(patchEntity(view,initialScene,edited),true);
  const rebuilt=assembledEntity(edited,manager);
  view.model.updateMatrixWorld(true);
  assert.equal(node,view.nodes.get("window"));
  assert.deepEqual(node.matrixWorld.toArray(),rebuilt.nodes.get("window").matrixWorld.toArray());
  assert.deepEqual(node.scale.toArray(),[2,1,.5]);
  assert.deepEqual(updatedParts(edited.parts,track(initial)),initialScene.parts);
  assert.equal(track(next).length,3);
});
test("invalid or structural edits fall back atomically without advancing the baseline",()=>{
  const track=tracker();
  const valid=initial.replace("1,2,3","4,5,6");
  for (const change of [valid.replace("0,0,0","0,,0"),valid.replace("0,0,0","0,NaN,1"),
    valid.replace("Mesh=cab","Mesh=hull"),valid.replace("Parent=Cab","Parent=RootObject"),
    valid.replace("Scale=1","Scale=2"),valid+"\r\n",valid.replace("dimensions","changed")]) {
    assert.equal(track(change),undefined);
  }
  assert.deepEqual(track(valid),[{id:"cab",field:"position",value:[4,5,6]}]);
});
test("tracked door poses resolve through the animation loader",()=>{
  const scene=fixture();
  scene.elevators=[{name:"Lift",raise:[],lower:[],doors:{id:"Gate",open:[{part:"window",steps:[]}],close:[]}}];
  assert.equal(tracker(initial,scene)(initial.replace("0,0,0","0,12,0")),undefined);
});
test("duplicate keys, nonlocal parts and resolved overrides cannot take the shortcut",()=>{
  const duplicate=initial.replace("Position=1,2,3","Position=1,2,3\nPosition=0,0,0");
  assert.equal(tracker(duplicate)(duplicate.replace("1,2,3","4,5,6")),undefined);
  {
    const scene=fixture();
    const next=initial.replace("1,2,3","4,5,6");
    scene.parts[0].position=[9,9,9];
    assert.equal(tracker(initial,scene)(next),undefined);
    scene.parts[0].position=[1,2,3];
    scene.parts[0].source.uri="file:///inherited.ini";
    assert.equal(tracker(initial,scene)(next),undefined);
  }
});
