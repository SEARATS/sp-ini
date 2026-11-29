import test from "node:test";
import assert from "node:assert/strict";
import {MissingEntries} from "../src/missing-entries";
import {Catalog} from "../src/catalog";
import {completions,diagnostics,inspect} from "../src/features";
import {suppressProperty} from "../src/ini-edits";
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
  assert.equal(missing(source+"\n[Physics] ; sp-ini-ignore missing-common-property").length,1);
  assert.equal(missing(source+"\n[Physics]\n#Drag= ; sp-ini-ignore missing-common-property").length,0);
  assert.equal(missing("#!extend base.ini\n"+source).length,0);
  assert.equal(missing(source+"\n[Physics]\nDrag=0").length,0);
});

test("suppressing one missing property leaves its siblings actionable and first in completion",()=>{
  const uri="file:///workspace/vessels/test.ini", catalog=new Catalog();
  const rules=new MissingEntries({vessels:{vessel:{properties:{"General/ZCustom":"error","Physics/BottomArea":"warning"}}}});
  const original="[General]\r\nUnitType=Vessel // keep\r\n\r\n[Physics]\r\n#BottomArea=\r\n";
  const parsed=parse(original);
  const edit=suppressProperty(parsed.lines,parsed.sections[0],"BottomArea","\r\n");
  assert.equal(edit.start,parsed.lines[edit.line].length);
  parsed.lines[edit.line]+=edit.text;
  const doc=parse(parsed.lines.join("\r\n"));
  assert.equal(doc.lines[2],"#BottomArea= ; sp-ini-ignore missing-common-property");
  const problems=[...rules.check("vessels",doc)].map(d=>d.message);
  assert.ok(!problems.includes("Missing BottomArea in [General]."));
  assert.ok(problems.includes("Missing FrontalArea in [General]."));
  assert.ok(problems.includes("Missing BottomArea in [Physics]."));
  const pos={line:3,character:0};
  const result=completions(inspect(doc,uri,pos,catalog,rules),pos);
  const items=Array.isArray(result) ? result : result.items;
  assert.equal(items[0].textEdit.newText,"ZCustom=");
  assert.ok(items.some(i=>i.label==="FrontalArea"));
  assert.ok(!items.some(i=>i.label==="BottomArea" || i.label==="UnitType"));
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

test("stock asset names and unread aircraft fields do not become missing-entry rules",()=>{
  const settings=require("../package.json").contributes.configuration.properties;
  const lookup=(profile:string,kind:string)=>settings["seapowerIni.missingEntries."+profile+"."+kind].default;
  assert.equal(lookup("vessels.submarine","sections").coll_cic,undefined);
  assert.equal(lookup("aircraft.helicopter","properties")["coll_body/Position"],undefined);
  assert.equal(lookup("aircraft.aircraft","properties")["FlightModel/YawRateLimit"],undefined);
  assert.equal(lookup("vessels.vessel","properties")["General/ArmorType"],"warning");
});
test("every baked omission rule has stock frequency and game reader evidence",()=>{
  const profiles=require("../src/vanilla-common.json"),schema=require("../scripts/missing-schema.json");
  for (const [setting,settingSchema] of Object.entries<any>(require("../package.json").contributes.configuration.properties)) {
    if (!setting.startsWith("seapowerIni.missingEntries.")) continue;
    const [,,family,type,kind]=setting.split(".");
    const [total,sections]=profiles[type==="untyped" ? family : family+"/"+type];
    for (const name of Object.keys(settingSchema.default)) {
      const [section,key]=name.split("/"),id=section.toLowerCase();
      const [,files,keys]=sections.find(([s])=>s===section);
      assert.ok(files>=20 && Object.hasOwn(schema.sections,id),name);
      if (kind==="sections") assert.ok(files/total>=0.98,name);
      else {
        assert.ok(keys[key]/files>=0.98 && schema.sections[id].includes(key.toLowerCase()),name);
        if (family==="aircraft") assert.ok(!schema.ignoredAircraft.includes(name.toLowerCase()),name);
      }
    }
  }
});
test("fields expose typed choices, numeric steppers and optional unit labels",()=>{
  const fields=formSections(parse("[General]\nArmorType=Minor\nLength=123\nTitle=Tarawa"),"vessels/mod.ini",new Map([[2,"m"]]))[0].properties;
  assert.deepEqual(fields[0].options,["None","Minor","Moderate","Heavy"]);
  assert.equal(fields[1].numeric,true);
  assert.equal(fields[1].unit,"m");
  assert.equal(fields[2].numeric,false);
});
