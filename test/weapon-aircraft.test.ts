import test from "node:test";
import assert from "node:assert/strict";
import {carriedStores,weaponAircraft} from "../src/aircraft-loadouts";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {Materials} from "../src/materials";
import {StockAssets} from "../src/stock-assets";
import {unitCard} from "../src/unit-card";

const aircraft=`[General]
UnitType=Aircraft
[WeaponSystems]
NumberOfWeaponSystems=2
AvailableLoadouts=Pair,Strike
DateBased_AAM=0,Early|1982,Later
[WeaponSystem1]
Type=Hardpoint
Station1=1,0,0
Station2=-1,0,0
[WeaponSystem1Pair]
Station1=DateBased_AAM|Double
Station2=Early
Station2Parent=NotAStore
[WeaponSystem1Strike]
Station1=LATER
Station2=Empty
[WeaponSystem1Ferry]
Station1=None
[WeaponSystem2]
Type=Gun
[WeaponSystem2Pair]
Station1=Other`;

test("loadout stores include all dated alternatives and ignore racks, repeats and empty stations",()=>{
  const stores=carriedStores(parse(aircraft));
  assert.deepEqual([...stores.keys()],["early","later"]);
  assert.deepEqual([...stores.get("early")],["Pair"]);
  assert.deepEqual([...stores.get("later")],["Pair","Strike"]);
});

test("aircraft card links to a mod missile and the reverse lookup identifies its patch and inherited stations",async()=>{
  const catalog=new Catalog(),docs=new Map<string,ReturnType<typeof parse>>();
  const materials=new Materials(uri=>docs.get(uri));
  function add(rel:string,text:string,source="Workspace"){
    const uri="file:///"+source+"/"+rel,doc=parse(text);
    catalog.add({uri,rel,source},doc);
    docs.set(uri,doc);
    return {uri,text};
  }
  add("aircraft/bomber.ini",aircraft,"Vanilla");
  add("ammunition/stock.ini","[General]\nType=Missile","Vanilla");
  add("ammunition/custom.ini","#!copy ammunition/stock.ini\n[General]\nAirLaunched=True");
  const patch=add("patches/aircraft/test.ini",`#!extend aircraft/bomber.ini
[WeaponSystems]
AvailableLoadouts=Intercept,Heavy
[WeaponSystem1Intercept]
Station1=custom|Single
[WeaponSystem1Heavy]
Station1=custom|Triple
Station2=custom|Triple`);
  const card=await unitCard(patch,catalog,materials,new StockAssets());
  if ("error" in card) assert.fail(card.error);
  const item=card.groups.find(g=>g.label==="Loadout stores").values[0];
  assert.equal(card.topics[item.topic].id,"custom");
  assert.equal(card.topics[item.topic].analysis.inherited,1);
  const index=await weaponAircraft(catalog,materials,()=>false);
  assert.deepEqual(index.get("custom"),[{aircraft:"bomber",source:"Workspace",patch:"patches/aircraft/test.ini",loads:["Intercept","Heavy"]}]);
  assert.equal(await weaponAircraft(catalog,materials,()=>true),undefined);
  docs.set(patch.uri,parse(patch.text.replaceAll("custom","replacement")));
  assert.equal((await weaponAircraft(catalog,materials,()=>false)).has("custom"),false);
});

test("higher priority aircraft definitions shadow lower priority loadouts",async()=>{
  const catalog=new Catalog(),docs=new Map<string,ReturnType<typeof parse>>();
  for(const [rank,source] of ["Vanilla","Workspace"].entries()){
    const rel="aircraft/jet.ini",uri="file:///"+source+"/"+rel;
    const doc=parse(source==="Vanilla"?aircraft:aircraft.replaceAll("Early","New"));
    catalog.sourceRanks.set(source,1-rank);
    catalog.add({uri,rel,source},doc);
    docs.set(uri,doc);
  }
  const index=await weaponAircraft(catalog,new Materials(uri=>docs.get(uri)),()=>false);
  assert.equal(index.has("early"),false);
  assert.deepEqual(index.get("new"),[{aircraft:"jet",source:"Workspace",loads:["Pair"],patch:undefined}]);
});
