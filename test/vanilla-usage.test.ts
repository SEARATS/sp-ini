import test from "node:test";
import assert from "node:assert/strict";
import {Catalog} from "../src/catalog";
import {diagnostics} from "../src/features";
import {parse} from "../src/ini";
import {formSections,formSuggestions} from "../src/ini-form";

test("rank and warn using distinct standalone vanilla files of the same unit type",()=>{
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
  const missing=(text:string)=>diagnostics(parse(text),catalog,uri).filter(d=>d.code.startsWith("missing-common"));
  assert.deepEqual(missing(source).map(d=>d.message),["Missing [Physics]. It appears in 25 of 25 standalone vanilla vessel files."]);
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

test("fields expose typed choices, numeric steppers and optional unit labels",()=>{
  const fields=formSections(parse("[General]\nArmorType=Minor\nLength=123\nTitle=Tarawa"),"vessels/mod.ini",new Map([[2,"m"]]))[0].properties;
  assert.deepEqual(fields[0].options,["None","Minor","Moderate","Heavy"]);
  assert.equal(fields[1].numeric,true);
  assert.equal(fields[1].unit,"m");
  assert.equal(fields[2].numeric,false);
});
