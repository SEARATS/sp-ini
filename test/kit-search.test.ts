import test from "node:test";
import assert from "node:assert/strict";
import type {KitPart} from "../src/kitbash-library";
import {kitMatches} from "../src/kit-search";
import {assemblyIndex} from "../src/kit-assembly-search";

function part(id:string,mesh:string,donor="ship",diffuse="") {
  return {id,mesh,donor,diffuse,folder:"ships/",root:"example",material:"grey"} as KitPart;
}

test("palette ranks direct mesh hits above donor matches and accepts separated words",()=>{
  const parts=[part("1","hull","raft"),part("2","life_raft_open"),part("3","raft"),part("4","DoorAft1")];
  const index=new Map(parts.map(p=>[p.id,p]));
  assert.deepEqual(kitMatches(index,"raft",new Set(),2).map(p=>p.id),["3","2"]);
  assert.deepEqual(kitMatches(index,"Life raft",new Set()),[parts[1]]);
  assert.ok(!kitMatches(index,"raft",new Set()).includes(parts[3]));
  assert.deepEqual(kitMatches(index," ",new Set()),[]);
});

test("palette excludes saved references and duplicate donors while keeping different textures",()=>{
  const parts=[part("1","boat"),part("2","boat","other"),part("3","boat","ship","red")];
  const index=new Map(parts.map(p=>[p.id,p]));
  assert.deepEqual(kitMatches(index,"boat",new Set(["2"])),[parts[2]]);
  assert.deepEqual(kitMatches(index,"boat",new Set()),[parts[0],parts[2]]);
});

test("assemblies match by name, donor and member labels and require complete groups",()=>{
  const parts=[part("a","base","ShipA"),part("b","hand_rail","ShipA")];
  const group={name:"Deck Crane",members:parts.map(p=>({id:p.id,mesh:p.mesh,label:p.mesh}))};
  for (const p of parts) p.assembly=group;
  parts[1].systemLabels=["Lifting winch"];
  const index=new Map(parts.map(p=>[p.id,p]));
  const find=assemblyIndex(index);
  for (const query of ["crane","hand rail","ShipA winch","assembly deck"]) {
    assert.deepEqual(find(query),[{id:"assembly:a",mesh:"Deck Crane",donor:"ShipA",count:2}]);
  }
  assert.equal(kitMatches(index,"hand rail",new Set())[0].id,"b");
  index.delete("b");
  assert.deepEqual(assemblyIndex(index)("crane"),[]);
});
