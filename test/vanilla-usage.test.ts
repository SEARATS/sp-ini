import test from "node:test";
import assert from "node:assert/strict";
import {MissingEntries} from "../src/missing-entries";
import {Catalog} from "../src/catalog";
import {diagnostics} from "../src/features";
import {parse} from "../src/ini";
import {formSections,formSuggestions} from "../src/ini-form";

test("stock ranking and configured omission severities are independent",()=>{
  const catalog=new Catalog(),uri="file:///mod/vessels/example.ini";
  function add(n:number,source:string,type:string,body:string) {
    const rel="vessels/"+type+n+".ini";
    catalog.add({uri:"file:///"+source+"/"+rel,rel,source},parse("[General]\nUnitType="+type+"\n"+body));
  }
  for (let i=0;i<25;i++) {
    add(i,"Vanilla","Vessel","[Physics]\nDrag=1\nDrag=1\n[Physics]\n"+(i===0 ? "[Antenna]\n" : ""));
    add(i,"Vanilla","Submarine","[Ballast]\nWater=1\n");
    add(i,"Workspace","Vessel","[Antenna]\n");
  }
  const source="[General]\nUnitType=Vessel",suggestions=formSuggestions(catalog,uri,parse(source));
  assert.equal(suggestions[0].name,"Physics");
  const rules=new MissingEntries({vessels:{vessel:{properties:{"Physics/Drag":"error","Physics/Test":"off"},sections:{Physics:"hint"}}}});
  const missing=(text:string)=>diagnostics(parse(text),catalog,uri,rules).filter(d=>
    d.message==="Missing [Physics]." || d.message==="Missing Drag in [Physics].");
  assert.deepEqual(missing(source).map(d=>d.severity),[4]);
  assert.deepEqual(missing(source+"\n[Physics]").map(d=>d.severity),[1]);
  assert.equal(missing(source+"\n[Physics]")[0].code,"missing-common-property");
  assert.equal(missing(source+"\n[Physics] ; sp-ini-ignore missing-common-property").length,0);
  assert.equal(missing("#!extend base.ini\n"+source).length,0);
  assert.equal(missing(source+"\n[Physics]\nDrag=0").length,0);
});

test("the shipped profile supplies suggestions and warnings without a game directory",()=>{
  const catalog=new Catalog(),project="file:///mod/vessels/ship.ini";
  const vessel=parse("[General]\nUnitType=Vessel\n[AI]"),plane=parse("[General]\nUnitType=Aircraft");
  const options=formSuggestions(catalog,project,vessel);
  assert.ok(options.findIndex(i=>i.name==="Physics")>=0);
  assert.ok(options.findIndex(i=>i.name==="Physics")<options.findIndex(i=>i.name==="FlightDeck"));
  assert.ok(formSuggestions(catalog,project,vessel,2).some(i=>i.name==="ASW_Capability"));
  assert.ok(diagnostics(vessel,catalog,project).some(d=>d.code==="missing-common-section" && d.message.includes("[Physics]")));
  assert.ok(!diagnostics(plane,catalog,"file:///mod/aircraft/example.ini").some(d=>d.message.includes("[Physics]")));
});

test("individual section and property rules support custom names, separate levels and off",()=>{
  const rules=new MissingEntries({vessels:{vessel:{
    sections:{physics:"off",SensorRig:"error"},properties:{"General/ArmorType":"off","sensorrig/Mode":"information"}
  }}});
  const check=(text:string)=>[...rules.check("vessels",parse(text))];
  const header="[General]\nUnitType=Vessel";
  const absent=check(header);
  assert.ok(absent.some(d=>d.message==="Missing [SensorRig]." && d.severity===1));
  assert.ok(!absent.some(d=>["Missing [Physics].","Missing ArmorType in [General].","Missing Mode in [SensorRig]."].includes(d.message)));
  const present=check(header+"\n[SensorRig]");
  assert.ok(present.some(d=>d.message==="Missing Mode in [SensorRig]." && d.severity===3));
  assert.ok(!check(header+"\n[SensorRig]\n[SensorRig]\nmODe=On").some(d=>d.message==="Missing Mode in [SensorRig]."));
  assert.ok(!check(header.replace("Vessel","Submarine")).some(d=>d.message.includes("SensorRig")));
});

test("fields expose typed choices, numeric steppers and optional unit labels",()=>{
  const fields=formSections(parse("[General]\nArmorType=Minor\nLength=123\nTitle=Tarawa"),"vessels/mod.ini",new Map([[2,"m"]]))[0].properties;
  assert.deepEqual(fields[0].options,["None","Minor","Moderate","Heavy"]);
  assert.equal(fields[1].numeric,true);
  assert.equal(fields[1].unit,"m");
  assert.equal(fields[2].numeric,false);
});
