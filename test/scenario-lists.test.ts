import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {editScenario,scenarioDraftChanges} from "../src/scenario";
import {groupWithNext,triggerClauses,triggerExpression,ungroup} from "../src/trigger-logic";
import {scenarioVariables,variableTerm} from "../src/variable-checks";
import {formationInfo,formationUnits,listField,routeFields,splitList} from "../src/scenario-lists";

test("route widgets claim their own fields, including empty actions and original key spelling",()=>{
  const doc=parse("[Taskforce1Vessel1]\nwAyPoints=geo,1,2,0\n[Trigger1]\nAction_UnitWaypoints=\n[CivilianRoute1]\n[PatrolZone1]\nWaypoints=custom");
  const [unit,trigger,civilian,patrol]=doc.sections.map(routeFields);
  assert.deepEqual([...unit.values()],["wAyPoints"]);
  assert.equal(trigger.get("action_unitwaypoints"),"Action_UnitWaypoints");
  assert.equal(civilian.get("waypoints"),"Waypoints");
  assert.equal(patrol.size,0);
});

test("formation edits reorder members only and restrict suggestions to the right side",()=>{
  const key="Taskforce1_Formation1";
  const doc=parse("[Mission]\n[Taskforce1Aircraft1]\n[Taskforce2Aircraft1]\n[Taskforce1Aircraft2]");
  const ids=formationUnits(doc,"Taskforce1").map(s=>s.name);
  assert.deepEqual(formationInfo("A,B|Group|LineAstern|0.1"),{name:"Group",shape:"LineAstern",mode:""});
  assert.deepEqual(formationInfo("A,B|FollowLeader|Acuario Flight|Vic|0.1"),{name:"Acuario Flight",shape:"Vic",mode:"FollowLeader"});
  assert.deepEqual(ids,["Taskforce1Aircraft1","Taskforce1Aircraft2"]);
  const field=listField("Mission",key);
  for(const suffix of ["","|Group","|Group|Vic|0.1","|FollowLeader|Group|Vic|0.1|OverrideSpawnPositions|extra"]) {
    const {entries,join}=splitList(ids.join(",")+suffix,field);
    assert.deepEqual(entries,ids);
    assert.equal(join(entries.reverse()),"Taskforce1Aircraft2,Taskforce1Aircraft1"+suffix);
  }
});

test("list editors preserve separators, repeated entries and embedded orders without splitting arbitrary INI text",()=>{
  for(const [key,separator,items] of [
    ["AllowedUnits",",",["ship1","ship2","ship1"]],
    ["SpawnByVariableAND","|",["Campaign_A,IsTrue","Campaign_B,IsFalse"]],
    ["Condition_C1_UnitTypes",",",["rn_cv_centaur|Variant1","rn_cv_centaur|Variant2"]],
    ["DynamicGenerationAllowedTypes","|",["unitA","unitB"]],
    ["Action_ReactivateTriggers",",",["Trigger1","Trigger2"]],
    ["AreaPoints","|",["0,1,2","1,0,0"]]
  ] as const) {
    const field=listField("Trigger1",key);
    assert.equal(field.separator,separator);
    const value=items.join(separator),{entries,join}=splitList(value,field);
    assert.deepEqual(entries,items);
    assert.equal(join(entries),value);
  }
  assert.equal(listField("Language_en","Message_Units"),undefined);
  assert.equal(listField("Taskforce1Vessel1","GeoPosition"),undefined);
  assert.equal(listField("Trigger1","Name"),undefined);
});

test("trigger rows preserve nested logic, including negation when removing the first reference",()=>{
  const expression="<Present> AND NOT (<Lost> OR (<Damaged> AND NOT <Saved>))";
  const terms=triggerClauses(expression);
  assert.equal(triggerExpression(terms),expression);
  groupWithNext(terms,0);
  assert.equal(triggerExpression(terms),"("+expression+")");
  ungroup(terms,0);
  ungroup(terms,1); // Negating a whole group is different from negating its first member.
  assert.equal(triggerExpression(terms),expression);
  const joined=triggerClauses("<A> OR NOT <B> AND <C>");
  groupWithNext(joined,1);
  assert.equal(triggerExpression(joined),"<A> OR (NOT <B> AND <C>)");
  ungroup(joined,1);
  assert.equal(triggerExpression(joined),"<A> OR NOT <B> AND <C>");
  terms.shift();
  assert.equal(triggerExpression(terms),"NOT (<Lost> OR (<Damaged> AND NOT <Saved>))");
  for(const custom of ["<A> AND", "(<A>", "<A>)", "<A> XOR <B>", "<A> <B>", "<A> AND ()","<A> OR NOT rubbish"])
    assert.equal(triggerClauses(custom),undefined);
});

test("variable conditions switch modes in place, preserve other checks, and remove empty keys",()=>{
  const source="[Mission]\r\n[Taskforce2LandUnit5]\r\nspawnByVariableOR = Resupplied|GunLost,IsFalse ; authored\r\n"+
    "RepairByVariableAND=MayRepair,IsTrue\r\n[CampaignVariables]\r\nStores=2\r\n[Trigger1]\r\nAction_VariableSet=Win,True";
  const doc=parse(source),unit=doc.sections[1];
  assert.deepEqual([...scenarioVariables(doc.sections)],["Resupplied","GunLost","MayRepair","Stores","Win"]);
  assert.deepEqual(variableTerm("Resupplied"),{name:"Resupplied",check:"IsTrue",value:""});
  assert.equal(variableTerm("Stores,CustomCheck,2"),undefined);
  for(const key of ["spawnByVariableOR","SpawnByVariableAND","RepairByVariableAND","RearmByVariableOR"])
    assert.equal(listField(unit.name,key)?.mode,"conditions");
  const next=editScenario(source,scenarioDraftChanges(unit,new Map([
    ["spawnByVariableOR",""],["SpawnByVariableAND","Stores,NumberGreaterThan,1|GunLost,IsFalse"]
  ])));
  assert.equal(next,source.replace("spawnByVariableOR = Resupplied","SpawnByVariableAND = Stores,NumberGreaterThan,1"));
  const both=next.replace(" ; authored"," ; authored\r\nSpawnByVariableOR=Win");
  const cleared=editScenario(both,scenarioDraftChanges(parse(both).sections[1],new Map([["SpawnByVariableAND",""]])));
  assert.doesNotMatch(cleared,/SpawnByVariableAND/i);
  assert.match(cleared,/SpawnByVariableOR=Win/);
  assert.match(cleared,/RepairByVariableAND=MayRepair,IsTrue/);
});
