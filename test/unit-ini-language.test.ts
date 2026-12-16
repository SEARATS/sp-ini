import test from "node:test";
import assert from "node:assert/strict";
import {isLooseUnitIni} from "../src/unit-ini-language";
import {parse} from "../src/ini";

const path="/demo/vessels/Kidd_Kit_Layout.ini";
const sample=`[General]
UnitType=Vessel
[Models]
ResourcesMesh=demo
[Details]
Count=5 // number of blades on vessel's propeller
Frequency=60 // comment
Enabled=True`;

test("recognize standalone unit copies without claiming unrelated INIs",()=>{
  assert.ok(isLooseUnitIni(path,sample));
  assert.ok(!isLooseUnitIni("/settings.ini",sample));
  assert.ok(!isLooseUnitIni(path,"[General]\nUnitType=Vessel"));
  assert.ok(!isLooseUnitIni(path,"[Models]\nMesh=demo"));
});

test("apostrophes in slash comments leave subsequent properties intact",()=>{
  const doc=parse(sample);
  assert.deepEqual(doc.issues,[]);
  assert.deepEqual(doc.entries.slice(-3).map(e=>e.value),["5","60","True"]);
});
