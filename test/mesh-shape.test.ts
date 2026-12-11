import assert from "node:assert/strict";
import test from "node:test";
import {BoxGeometry} from "three";
import {isBoxMesh} from "../src/mesh-shape";
import {rawMesh} from "../src/kitbash-library";
import {packInventory,inventoryParts} from "../src/kitbash-inventory";

test("box tags require six closed faces and survive rotation and reversed winding",()=>{
  const mesh=new BoxGeometry(6,1,0.25).rotateZ(0.7).rotateX(-0.3).toNonIndexed();
  const positions=Array.from(mesh.getAttribute("position").array);
  assert.ok(isBoxMesh(positions));
  assert.ok(isBoxMesh(positions.slice().reverse()));
  const missingFace=positions.slice();
  missingFace.splice(0,9,...positions.slice(9,18));
  assert.equal(isBoxMesh(missingFace),false);
  assert.equal(isBoxMesh(positions.map((v,i)=>i%3===2?0:v)),false);
});

test("packed inventory keeps shape tags scoped to each mesh",()=>{
  const a=rawMesh("models/test","antenna"),b=rawMesh("models/test","dish");
  a.shapeTags=["Simple","Box","Rectangular prism"];
  const rows=[...inventoryParts(packInventory([a,b],{}).groups)];
  assert.deepEqual(rows[0].shapeTags,a.shapeTags);
  assert.equal(rows[1].shapeTags,undefined);
});
