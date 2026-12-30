import assert from "node:assert/strict";
import test from "node:test";
import {parse} from "../src/ini";
import {aircraftLoadouts,applyAircraftLoadout,loadoutInfo} from "../src/aircraft-loadouts";
import {entityParts} from "../src/entity-model";

test("aircraft loadout follows the selected station parent, edited position and each rack slot",async()=>{
  const source=`[Models]
ResourcesMesh=Plane
SubModel1=Pylon
[Pylon]
Mesh=Pylon
[WeaponSystems]
AvailableLoadouts=Pair,Ferry
DateBased_Store=0,tank|1980,later
[WeaponSystem1]
Type=Hardpoint
Station1=1,2,3
Station1Parent=Pylon
Station1Rotation=0,20,0
PairPositions=0,1,0||0,-1,0
PairRotations=0,0,5|0,0,80|0,0,-5
[WeaponSystem1Pair]
Station1=DateBased_Store|Pair
Station2=
Station3=|Pair
[WeaponSystem1Ferry]
SubModelsToHide=Pylon`;
  const catalog={paths:new Map([["ammunition/tank.ini",[{file:{uri:"file:///tank.ini"}}]],["ammunition/later.ini",[{file:{uri:"file:///later.ini"}}]]]),ordered:r=>r};
  const materials={readIni:async()=>parse("[Models]\nResourcesFolder=stores/\nResourcesRoot=tanks\nResourcesMesh=Tank")};
  const dated=parse(source);
  const info=loadoutInfo(dated,"Pair",1980);
  assert.deepEqual(info.years,[1980]);
  assert.equal(info.mounts.length,1);
  assert.equal(info.mounts[0].count,2);
  assert.equal(loadoutInfo(dated,"Pair",1979).mounts[0].store,"tank");
  await applyAircraftLoadout(dated,"Pair",catalog as never,materials as never,info);
  assert.equal(dated.sections.filter(s=>s.name.includes(" later ")).length,2);
  for (const [choice,position] of [["Pair",1],["Ferry",4],["Pair",7]] as const) {
    const doc=parse(source.replace("Station1=1,2,3","Station1="+position+",2,3"));
    assert.deepEqual(aircraftLoadouts(doc).map(c=>c.id),["","Pair","Ferry"]);
    assert.deepEqual(await applyAircraftLoadout(doc,choice,catalog as never,materials as never),[]);
    const parts=entityParts(doc,new Set()).map(d=>d.part);
    const stores=parts.filter(p=>p.meshName==="Tank");
    if (choice==="Ferry") {assert.equal(stores.length,0);assert.equal(parts[1].visible,false);continue;}
    assert.equal(stores.length,2);
    const station=parts.find(p=>p.id===stores[0].parent);
    assert.equal(station.parent,"pylon");assert.deepEqual(station.position,[position,2,3]);assert.deepEqual(station.rotation,[0,20,0]);
    assert.deepEqual(stores.map(p=>[p.position,p.rotation]),[[[0,1,0],[0,0,5]],[[0,-1,0],[0,0,-5]]]);
  }
});

test("loadout-wide and per-system rack visibility follows the parent hierarchy",async()=>{
  const source=`[Models]
ResourcesMesh=Plane
SubModel1=Rail
SubModel2=Rack
SubModel3=Bracket
[Rail]
Mesh=Rails
[Rack]
Mesh=Rack
[Bracket]
Parent=Rack
Mesh=Bracket
[WeaponSystems]
Ferry_SubModelsToHide=rAcK
[WeaponSystem1]
Type=Hardpoint
[WeaponSystem1Ferry]
[WeaponSystem1Strike]
[WeaponSystem2]
Type=Gun
[WeaponSystem2Strike]
SubModelsToHide=Rail`;
  for (const [choice,visible] of [["Strike",[false,true,true]],["Ferry",[true,false,false]]] as const) {
    const doc=parse(source);
    await applyAircraftLoadout(doc,choice,undefined,undefined);
    assert.deepEqual(entityParts(doc,new Set()).slice(1).map(d=>d.part.visible),visible);
  }
});
