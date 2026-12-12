import test from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {Catalog} from "../src/catalog";
import {donorMeshes} from "../src/kitbash-library";
import {systemSearchLabels} from "../src/kitbash-systems";

test("system bindings connect generic mesh names to localized equipment without tagging unrelated parts",()=>{
  const doc=parse(`[Models]
ResourcesRoot=unit
ResourcesMesh=hull
[Submodels]
A=Pivot
B=Face
C=Tube
D=Vent
[Pivot]
Mesh=turntable
[Face]
Parent=Pivot
Mesh=panel
[Tube]
Mesh=assembly
[Vent]
Mesh=fan
[SensorSystem1]
Type=Radar
SystemName=UNIT_SENSOR
Mount=Pivot
[WeaponSystem1]
Type=Missile
Gun1=Tube
SystemName=UNIT_WEAPON
AssociatedMagazine=Storage
[Storage]
ModuleType=SmallMagazine
Ammunition1=round
[SensorSystem2]
Type=Visual
Mount=Dummy`);
  const parts=donorMeshes({rel:"vessels/unit.ini",uri:"file:///unit.ini",source:"Workspace"},doc);
  const index=new Catalog();
  index.cardDictionaries.set("language_de/systemgroups",new Map([["systemnames",new Map([["unit_sensor","Suchgerät|description"]])]]));
  index.cardDictionaries.set("language_en/systemgroups",new Map([["systemnames",new Map([["unit_sensor","Search array"],["unit_weapon","Deck launcher"]])]]));
  index.cardDictionaries.set("language_en/ammunition_names",new Map([["ammunitionnames",new Map([["round","R-1,Example round,SAM,description"]])]]));
  const labels=(section:string)=>systemSearchLabels(parts.find(p=>p.section===section).systems ?? [],index,"language_de");
  for (const section of ["Pivot","Face"]) for (const term of ["Radar","Search array","Suchgerät"]) assert.ok(labels(section).includes(term));
  for (const term of ["Deck launcher","Magazine-fed","Storage".toLowerCase(),"Example round"]) assert.ok(labels("Tube").includes(term));
  assert.deepEqual(labels("Vent"),[]);assert.deepEqual(labels("Models"),[]);
  assert.ok(!labels("Pivot").includes("description"));
});

test("Phalanx is searchable through the full MK15 name in the English fallback",()=>{
  const index=new Catalog(),localized=new Set<string>();
  const title="20mm Mk 15 Phalanx Block 1 CIWS";
  index.cardDictionaries.set("language_en/systemgroups",new Map([["systemnames",new Map([
    ["mk15_blk1","MK 15 CIWS|"+title+"|Equipment description"]
  ])]]));
  const labels=systemSearchLabels([{names:["MK15_Blk1"],tags:["Weapon"],ammo:[]}],index,"language_de",localized);
  assert.ok(labels.includes(title));assert.ok(localized.has(title));
  assert.ok(labels.includes("MK 15 CIWS"));assert.ok(!labels.includes("Equipment description"));
});
