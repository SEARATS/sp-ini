import test from "node:test";
import assert from "node:assert/strict";
import {kitInsertion,kitTarget} from "../src/kit-insert";
import type {KitPart} from "../src/kitbash-library";
import {assemblyPlacement} from "../src/kit-assembly-placement";
import {entityParts,expandEntityIni} from "../src/entity-model";
import {parse} from "../src/ini";
import {partNode} from "../src/entity-viewer";
import {Vector3} from "three";
import type {KitMember} from "../src/kitbash-assets";
const part={mesh:"Boat",root:"ship",folder:"ships/sample/",material:"grey",materialFolder:"ships/materials/",scale:"2,2,2"} as KitPart;

test("kit placement follows the preview's own model definition in any folder",()=>{
  const doc=parse("[Models]\nResourcesMesh=wing");
  for (const folder of ["aircraft","land_units","ammunition","biologic","vessels","concepts"]) {
    const uri="file:///mod/"+folder+"/unit.ini";
    const target=kitTarget(doc,uri,uri);
    assert.ok(target);
    assert.equal(kitTarget(doc,uri,"file:///mod/missions/demo.ini"),undefined);
  }
  assert.equal(kitTarget(parse("[General]\nTitle=Demo")),undefined);
  assert.equal(kitTarget(parse("[Models]\n[Submodels]\n[Submodels]")),undefined);
});
test("adding a part to an inherited definition reserves base names and slots",()=>{
  const text="#!extend aircraft/base.ini\n[General]\nLength=30";
  for(const layout of ["[Submodels]\nSubModel7=Boat","NumberOfSubmodels=1\nSubModel1=Boat"]){
    const base="[Models]\n"+layout+"\n[Boat]\nMesh=base";
    const target=kitTarget(parse(base));
    assert.ok(target);
    const {changes,name}=kitInsertion(text,part,[0,0,0],"\n",target);
    assert.equal(name,"Boat_2");
    assert.equal(changes.length,1);
    const next=text+changes[0].text;
    assert.ok(next.includes(target.legacy ? "[Models]\nNumberOfSubmodels=2\nSubModel2=Boat_2" : "[Submodels]\nSubModel8=Boat_2"));
    assert.ok(!next.includes("Mesh=base"));
  }
});
test("one drop after a repeated list registers once and keeps the count in sync",()=>{
  const text="[Models]\n[Submodels]\nNumberOfSubmodels=2\n#!repeat n=1|2\nSubModel{n}=Boat{n}\n#!end\n[Boat1]\nMesh=old";
  const next=apply(text);
  assert.ok(next.includes("#!end\nSubModel3=Boat\n[Boat1]"));
  assert.deepEqual(expandEntityIni(next).sections[1].keys.map(k=>k.value),["3","Boat1","Boat2","Boat"]);
});
function apply(text:string,eol="\n") {
  const {changes}=kitInsertion(text,part,[-0.1234567,0.25,1],eol,kitTarget(expandEntityIni(text)));
  const lines=text.split(eol);
  for(const c of changes.reverse()) lines[c.line]=lines[c.line].slice(0,c.start)+c.text+lines[c.line].slice(c.start+c.length);
  return lines.join(eol);
}
test("drop preserves references, scale, precision, EOL and existing sections",()=>{
  const next=apply("[Models]\r\n[Submodels]\r\nSubModel5=boat\r\n[boat]\r\nMesh=old\r\n","\r\n");
  assert.ok(next.includes("SubModel5=boat\r\nSubModel6=Boat_2\r\n[boat]\r\nMesh=old"));
  assert.ok(next.includes("[Boat_2]\r\nParent=RootObject\r\nResourcesMeshFolder=ships/sample/\r\nRootMesh=ship\r\nMesh=Boat"));
  assert.ok(next.endsWith("Material=grey\r\nPosition=-0.123457,0.25,1\r\nScale=2,2,2\r\n"));
});
test("drop creates a list or extends an existing legacy list",()=>{
  assert.ok(apply("[Models]").includes("[Submodels]\nSubModel1=Boat\n\n[Boat]"));
  assert.ok(apply("[Models]\nNumberOfSubModels=1\nSubModel1=A").includes("NumberOfSubModels=2\nSubModel1=A\nSubModel2=Boat\n\n[Boat]"));
  assert.ok(apply("[Submodels]\n[Models]").startsWith("[Submodels]\nSubModel1=Boat\n"));
});
test("reject ambiguous models, inconsistent counts and invalid coordinates",()=>{
  for(const s of ["","[Models]\n[Models]","[Models]\nNumberOfSubmodels=5"]) assert.throws(()=>apply(s));
  for (const list of ["NumberOfSubmodels=1\nNumberOfSubmodels=1\nSubModel1=A","NumberOfSubmodels=1\nSubModel3=A"])
    assert.throws(()=>apply("[Models]\n[Submodels]\n"+list));
  for (const mesh of ["Boat #1","Boat;test","Deck//B"])
    assert.throws(()=>kitInsertion("[Models]",{...part,mesh},[0,0,1],"\n"));
  assert.throws(()=>kitInsertion("[Models]",part,[0,NaN,1],"\n"));
  assert.throws(()=>kitInsertion("[Models]",{...part,mesh:"boat\nMesh=other"},[0,0,1],"\n"));
});

test("one assembly edit preserves relative poses and matches the combined ghost",()=>{
  const frame:KitMember["chain"][number]={position:[5,6,7],scale:[2,2,2],quaternion:[0,Math.SQRT1_2,0,Math.SQRT1_2]};
  const geometry={positions:Buffer.from(new Float32Array([1,0,0,0,1,0,0,0,1]).buffer).toString("base64"),uvs:""};
  const members:KitMember[]=[
    {owner:"first",part:{...part,id:"first"},geometry,chain:[frame]},
    {owner:"first",part:{...part,id:"second",diffuse:"paint.png"},geometry,
      chain:[frame,{position:[3,4,5],scale:[1,2,3],quaternion:[0,0,0,1]}]}
  ];
  const prepared=assemblyPlacement(members);
  const text="[Models]\nNumberOfSubmodels=1\nSubModel1=boat\n[boat]\nMesh=old";
  const {changes,name}=kitInsertion(text,prepared.references,[1,2,3],"\n");
  const lines=text.split("\n");
  for(const c of changes.reverse()) lines[c.line]=lines[c.line].slice(0,c.start)+c.text+lines[c.line].slice(c.start+c.length);
  const result=lines.join("\n");
  assert.equal(name,"Boat_2");
  assert.ok(result.includes("NumberOfSubmodels=3\nSubModel1=boat\nSubModel2=Boat_2\nSubModel3=Boat_3"));
  assert.ok(result.includes("[Boat_3]\nParent=Boat_2"));
  assert.ok(result.includes("MaterialTextureDiffuse=paint.png"));
  const [root,child]=entityParts(parse(result),new Set()).slice(-2).map(d=>partNode(d.part));
  root.add(child);
  const bytes=Buffer.from(prepared.geometry.positions,"base64");
  const vertices=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
  for (const [i,node] of [root,child].entries()) {
    const expected=new Vector3().fromArray(vertices,i*9).add(new Vector3(-1,2,3));
    assert.ok(node.localToWorld(new Vector3(1,0,0)).distanceTo(expected)<1e-5);
  }
});
