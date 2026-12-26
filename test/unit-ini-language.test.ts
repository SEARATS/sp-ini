import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {posix} from "node:path";
import {isLooseUnitIni} from "../src/unit-ini-language";
import {isScenarioPreview} from "../src/visual-preview";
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

test("campaign descriptions and mission messages keep apostrophes on their own line",()=>{
  const {languages}=JSON.parse(readFileSync("package.json","utf8")).contributes;
  const patterns=languages.find(language=>language.id==="seapower-ini").filenamePatterns;
  assert.ok(patterns.some(pattern=>posix.matchesGlob("/copy/campaigns/demo/missions/uk/first.ini",pattern)));
  for(const file of ["/copy/campaigns/demo/unit_roster_descriptions_en.ini","/copy/unit_roster_descriptions_en.ini","/copy/campaigns/demo/player_task_force_roster.ini"])
    assert.ok(patterns.some(pattern=>posix.matchesGlob(file,pattern)));
  const garcia="Garcia-class frigates are basic ASW screening ships with a single SH-2F helicopter. They are useful for extending the formation's submarine search area, but have virtually no missile-defense capability and must remain inside the SAM umbrella of better-protected escorts.";
  const roster=parse("[AllowedVessels]\nusn_ff_garcia="+garcia+"\nusn_ffg_brooke=Next");
  assert.deepEqual(roster.issues,[]);
  assert.deepEqual(roster.entries.map(e=>e.value),[garcia,"Next"]);
  const message="Title=TROOPS ASHORE\\nBody=The ship's boats have landed.\\nButtonText=Close\\nPopupStyle=Notification";
  const text="[Language_en]\nSide0Trigger8Message="+message+"\nSide0Trigger9Message=Next\n[Mission]\nNumberOfTriggers=9";
  assert.ok(isScenarioPreview("/copy/first.ini",text));
  const doc=parse(text);
  assert.deepEqual(doc.issues,[]);
  assert.deepEqual(doc.entries.map(e=>e.value),[message,"Next","9"]);
});

test("apostrophes in slash comments leave subsequent properties intact",()=>{
  const doc=parse(sample);
  assert.deepEqual(doc.issues,[]);
  assert.deepEqual(doc.entries.slice(-3).map(e=>e.value),["5","60","True"]);
});
