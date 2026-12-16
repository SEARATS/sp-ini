import test from "node:test";
import assert from "node:assert/strict";
import {kitInsertion} from "../src/kit-insert";
import type {KitPart} from "../src/kitbash-library";
const part={mesh:"Boat",root:"ship",folder:"ships/sample/",material:"grey",materialFolder:"ships/materials/",scale:"2,2,2"} as KitPart;
function apply(text:string,eol="\n") {
  const {changes}=kitInsertion(text,part,[-0.1234567,0.25,1],eol);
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
  assert.throws(()=>kitInsertion("[Models]",part,[0,NaN,1],"\n"));
  assert.throws(()=>kitInsertion("[Models]",{...part,mesh:"boat\nMesh=other"},[0,0,1],"\n"));
});
