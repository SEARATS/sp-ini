import assert from "node:assert/strict";
import test from "node:test";
import {BoxGeometry} from "three";
import {proportions,shapeDistance} from "../src/kitbash-profile";
import {isBoxMesh,orientedDimensions} from "../src/mesh-shape";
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

test("rotated sheets and solid bars preserve their proportions and similarity ranking",()=>{
  const bar=new BoxGeometry(12,2,1).rotateX(0.7).rotateY(-0.4).toNonIndexed();
  const dims=orientedDimensions(bar.getAttribute("position").array);
  assert.deepEqual(proportions(dims),["Long","Thin"]);
  assert.ok(shapeDistance(dims,[12,2,1]) < shapeDistance(dims,[4,4,4]));
  const sheet=[0,0,0,2,2,0,0,0,2,2,2,0,2,2,2,0,0,2];
  assert.ok(proportions(orientedDimensions(sheet)).includes("Flat panel"));
  assert.ok(!proportions([12,2,0.01]).includes("Flat panel"));
});

test("packed inventory keeps shape tags scoped to each mesh",()=>{
  const a=rawMesh("models/test","antenna"),b=rawMesh("models/test","dish");
  a.shapeTags=["Simple","Box","Rectangular prism"];
  a.profile={dimensions:[6,1,0.25],geometryId:"example"};
  const rows=[...inventoryParts(packInventory([a,b],{}).groups)];
  assert.deepEqual(rows[0].shapeTags,a.shapeTags);
  assert.equal(rows[1].shapeTags,undefined);
  assert.deepEqual(rows[0].profile,a.profile);
  assert.equal(rows[1].profile,undefined);
});
