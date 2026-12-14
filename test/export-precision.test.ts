import assert from "node:assert/strict";
import test from "node:test";
import { Catalog } from "../src/catalog";
import { planExport } from "../src/export-plan";
import { diagnostics } from "../src/features";
import { generate, type ModelNode, type PrimitiveCollider } from "../src/hierarchy";
import { parse } from "../src/ini";

const part: ModelNode = {name:"Part", id:"1", path:"/Part", mesh:"Part", children:[], position:[1.234567,-2.345678,3]};

test("standalone and target exports use the same precision and retain authored text", () => {
  const original = "[Custom]\nPosition=1.23456789,0,0";
  for (const [precision, expected] of [[undefined,"1.2346,-2.3457,3"],[0,"1,-2,3"],[2,"1.23,-2.35,3"]] as const) {
    const plan = planExport("sample.obj",[part],new Set(["Mesh"]),new Map(),original,[],[],precision);
    for (const text of [plan.text,plan.after]) assert.ok(text.split("\n").includes("Position="+expected));
    assert.ok(plan.after.startsWith(original));
  }
});

test("rounded box and sphere enclose geometry after their center moves", () => {
  const center = [0.49,-0.49,0.49];
  const fit = {center,pivot:[0,0,0],size:[2,2,2],diameter:2};
  const primitives: PrimitiveCollider[] = ["Box","Sphere"].map((name:"Box"|"Sphere") => ({name,path:"/shape",shape:name,fit}));
  const text = generate("","sample.obj",{...part,children:[]},{},{fields:new Map(),lod:[],damage:[],primitives},0);
  for (const section of parse(text).sections.filter(s => s.name==="Box" || s.name==="Sphere")) {
    assert.ok(!section.keys.some(k=>k.name==="Position"));
    const scale = section.keys.find(k=>k.name==="Scale").value.split(",").map(Number);
    const required = section.name==="Box" ? 2+2*Math.abs(center[0]) : 2+2*Math.hypot(...center);
    assert.deepEqual(scale,Array(3).fill(Math.ceil(required)));
  }
  assert.match(text,/\[Box\]/);
  assert.match(text,/\[Sphere\]/);
});

test("precision hints cover individual numeric tokens and follow the selected precision", () => {
  const doc = parse("[Part]\nPosition=1, 2.3456, -3.45678 ; 4.56789\nMesh=4.56789\nMaterial=4.56789.png");
  const hints = (places:number) => diagnostics(doc,new Catalog(),"",undefined,undefined,places)
    .filter(d=>d.code==="export-precision").map(d=>doc.lines[d.range.start.line].slice(d.range.start.character,d.range.end.character));
  assert.deepEqual(hints(4),["-3.45678"]);
  assert.deepEqual(hints(5),[]);
  assert.deepEqual(hints(2),["2.3456","-3.45678"]);
});
