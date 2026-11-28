import test from "node:test";
import assert from "node:assert/strict";
import {unitHints} from "../src/unit-hints";
import {MissingEntries} from "../src/missing-entries";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {formEdits,formSections,formSuggestions,type FormAction} from "../src/ini-form";

function edit(text:string,action:FormAction,eol="\n") {
  const doc=parse(text),offset=(line:number,col:number)=>doc.lines.slice(0,line).reduce((n,s)=>n+s.length+eol.length,0)+col;
  for (const p of formEdits(doc,action,eol).reverse())
    text=text.slice(0,offset(p.line,p.start))+p.text+text.slice(offset(p.endLine,p.end));
  return text;
}
test("section and property buttons preserve unrelated source, duplicate entries and CRLF",()=>{
  const source="; note\r\n[AI] # original\r\n  Role = ASW   // first\r\nRole=CVS\r\n#!repeat 2\r\n[Band{x}]\r\nRate=2\r\n#!end\r\n";
  const apply=(s:string,a:FormAction)=>edit(s,a,"\r\n");
  assert.equal(apply(source,{kind:"editProperty",line:2,name:"Role",value:"Carrier,CVS,ASW"}),source.replace("= ASW","= Carrier,CVS,ASW"));
  assert.equal(apply(source,{kind:"addProperty",line:1,name:"Radar_Capability",value:"TBD"}),source.replace("Role=CVS","Role=CVS\r\nRadar_Capability=TBD"));
  assert.equal(apply(source,{kind:"renameSection",line:1,name:"Combat"}),source.replace("[AI]","[Combat]"));
  assert.equal(apply(source,{kind:"removeSection",line:1}),"; note\r\n"+source.slice(source.indexOf("#!repeat")));
  assert.equal(apply(source,{kind:"removeProperty",line:3}),source.replace("Role=CVS\r\n",""));
  assert.equal(edit("",{kind:"addSection",line:-1,name:"AI"}),"[AI]\n");
  assert.equal(edit("[AI]\nRole=   ; note",{kind:"editProperty",line:1,name:"Role",value:"CVS"}),"[AI]\nRole=CVS   ; note");
  assert.throws(()=>edit("[AI]",{kind:"addProperty",line:0,name:"Role",value:"CVS\n[Other]"}));
  assert.throws(()=>edit("[AI]\nRole=CVS",{kind:"addProperty",line:0,name:"role",value:"ASW"}),/already exists/);
  assert.deepEqual(formSections(parse("Key=value\n[AI]\n[AI]")).map(s=>s.line),[-1,1,2]);
});
test("category dividers round-trip and insert sections at the selected boundary",()=>{
  const source="[-------- General Data --------]\n[General]\nKey=1\n[ ==== Flight Deck ==== ]\n[LaunchPoint1]\n";
  const form=formSections(parse(source));
  assert.deepEqual(form.filter(s=>s.category).map(s=>s.name),["General Data","Flight Deck"]);
  assert.equal(edit(source,{kind:"addSection",line:0,name:"Physics"}),source.replace("[ ==== Flight Deck", "[Physics]\n\n[ ==== Flight Deck"));
  assert.equal(edit(source,{kind:"addCategory",line:4,name:"Launch"}),source.replace("[LaunchPoint1]","[---------- Launch ----------]\n[LaunchPoint1]"));
  const grouped=formSections(parse("[AI]\n#Sensors\nRadar_Capability=TBD\n# ---------- Weapons ----------\n[WeaponSystems]"));
  assert.deepEqual(grouped[0].properties[0].groups,["Sensors"]);
  assert.equal(grouped[1].name,"Weapons");
  const ai="[AI]\n#Sensors\nRadar=TBD\n#Special\nRole=Carrier";
  assert.equal(edit(ai,{kind:"addProperty",line:0,name:"Sonar",value:"TBD",group:"Sensors"}),ai.replace("Radar=TBD","Radar=TBD\nSonar=TBD"));
  assert.ok(edit(ai,{kind:"addProperty",line:0,name:"Cost",value:"5",group:"Costs"}).endsWith("# ----- Costs -----\nCost=5"));
});
test("waypoints use coordinate fields while reference and other lists retain ordered items",()=>{
  const doc=parse("[RecoveryPoint1]\nCircuitWaypoints=0,200,-0.2|1,350,0\nBlocksLaunchPoints=6,7\n[LaunchPoint6]\n[LaunchPoint7]\n[AI]\nRole=Carrier,CVS,ASW\n[General]\nTitle=Hello, welcome aboard");
  const sections=formSections(doc);
  const [waypoints,ids]=sections[0].properties;
  assert.deepEqual(waypoints.collection,{separator:"|",columns:3,variable:true});
  assert.deepEqual(ids.collection,{separator:",",columns:1,variable:true,choices:["6","7"]});
  assert.equal(sections[3].properties[0].collection.columns,1);
  assert.equal(sections[4].properties[0].collection,undefined);
});
test("the five General geometry hints match the game geometry fields",async()=>{
  const doc=parse("[General]\nFrontalArea=1278\nSideArea=7644\nBottomArea=9406\nVolume=187515\nCompartmentsHeight=0.25");
  const hints=await unitHints(doc,"vessels/carrier.ini",{start:{line:0,character:0},end:{line:6,character:0}});
  assert.deepEqual(hints.map(h=>h.label),["m²","m²","m²","m³","uu"]);
});
test("omission fixes target the correct header and round-trip through the form editing path",()=>{
  const rules=new MissingEntries(),source="[General]\nUnitType=Vessel // keep";
  const issues=[...rules.check("vessels",parse(source))];
  const section=issues.find(i=>i.message==="Missing [Physics].").fix;
  assert.match(edit(source,section),/\[Physics\]\n$/);
  const property=issues.find(i=>i.message==="Missing ArmorType in [General].").fix;
  assert.equal(edit(source,{...property,kind:"addProperty",value:"Minor"}),source+"\nArmorType=Minor");
});
test("the add picker suggests missing keys for the section and file family, case-insensitively",()=>{
  const catalog=new Catalog();
  for (const [rel,extra] of [["vessels/base.ini","ASW_Capability=8"],["aircraft/base.ini","AirOnly=1"]]) {
    catalog.add({uri:"file:///"+rel,rel,source:"Vanilla"},parse("[AI]\nRadar_Capability=TBD\n"+extra+"\n[FlightDeck]\nLaunchDelay=1"));
  }
  const uri="file:///project/vessels/mod.ini";
  assert.ok(formSuggestions(catalog,uri,parse("")).some(s=>s.name==="AI"));
  const doc=parse("[AI]\nradar_capability=TBD");
  assert.deepEqual(formSuggestions(catalog,uri,doc,0),[{name:"ASW_Capability",example:"8"}]);
  assert.ok(!formSuggestions(catalog,uri,doc).some(s=>s.name==="AI"));
});
