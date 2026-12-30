import test from "node:test";
import assert from "node:assert/strict";
import {generatedStations,slotReason} from "../src/scenario-generation";
import {parse} from "../src/ini";
import {editRosterFormation,rosterFormations,stationLimit} from "../src/roster-formations";

test("scenario generation gives budgets and explicit unit counts precedence over formation offsets",()=>{
  const keys:Record<string,string>={DynamicGenerationSlot:"True",DynamicGenerationRoster:"tf2"};
  const reason=()=>slotReason(key=>keys[key]);
  assert.equal(reason(),undefined);
  keys.DynamicGenerationMaxUnits="0";
  assert.match(reason(),/MaxUnits/);
  keys.DynamicGenerationPointBudget="30";
  assert.match(reason(),/budget/);
  const [f]=rosterFormations(parse("[Formation_Escort]\nStation1=A\nOffset1=bad\nStation2=B\nOffset2=2,3\nStation3=C\nOffset3=5,3"));
  assert.deepEqual(generatedStations(f,1).map(s=>[s.index,s.range,s.bearing]),[[2,0,0],[3,3,90]]);
  assert.equal(generatedStations(f,.67).length,1);
});

test("OPFOR station edits retain numbered alternatives, comments and repeated custom keys",()=>{
  const raw=["[Formation_Patrol] # picket","Nation=PLAN","MinStations=2","CustomFields=Alert,True",
    "Station1=lead|escort,Variant2","Offset1=0,0","Station2=escort","Offset2=3,-4 # starboard",
    "Station2Tags=sonar","Station2CustomFields=Alert,False","Station4=escort","Offset4=-3,4",
    "CustomFields=LoadoutVariant,Late","[Other]","Spacing=12",""].join("\r\n");
  const [f]=rosterFormations(parse(raw));
  assert.deepEqual(f.duplicates,["CustomFields"]);
  assert.equal(editRosterFormation(raw,f,false),raw);
  assert.equal(stationLimit(f,.2),2);
  assert.equal(stationLimit(f,.625),3);
  assert.equal(stationLimit(f,2),4);
  f.stations[1].offset="1,2";
  assert.equal(editRosterFormation(raw,f,false),raw.replace("3,-4","1,2"));
  f.stations.splice(1,1);
  const next=editRosterFormation(raw,f,false);
  assert.doesNotMatch(next,/Station2|Offset2/);
  assert.match(next,/Station4=escort/);
  assert.throws(()=>editRosterFormation(raw,{...f,fields:"Alert,False"},false),/Ambiguous/);
  f.id="Escort";f.stations[0].types="";
  const copy=editRosterFormation(raw,f,true);
  assert.match(copy,/\[Formation_Escort\]/);
  assert.equal(rosterFormations(parse(copy))[1].stations[0].types,"");
  f.stations[0].offset="";
  assert.throws(()=>editRosterFormation(raw,f,true),/coordinates/);
});
