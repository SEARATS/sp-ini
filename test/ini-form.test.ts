import test from "node:test";
import assert from "node:assert/strict";
import {unitHints} from "../src/unit-hints";
import {formValues} from "../src/ini-form-values";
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
test("promoting a graphical heading edits just the bracketed divider",()=>{
  const input="[ === Helicopter Taxi === ]\r\n[ --- Takeoff --- ] // note\r\n[TaxiPath1]";
  assert.equal(edit(input,{kind:"promoteCategory",line:1,name:"Takeoff"},"\r\n"),input.replace("--- Takeoff ---","=== Takeoff ==="));
  assert.throws(()=>edit(input,{kind:"promoteCategory",line:2,name:"TaxiPath1"}));
  assert.throws(()=>edit(input,{kind:"promoteCategory",line:1,name:"Stale"}));
});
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
test("collider lists edit the references and preserve comments and shared definitions",()=>{
  const source=["[Colliders]","NumberOfMeshColliders=2 # count","MeshCollider1=Deck # deck","MeshCollider2=Lift # lift",
    "NumberOfColliders=1","Collider1=Hull","[Deck]","Collider=deck_geo","[Lift]","Collider=lift_geo","[Hull]","Collider=Box","Scale=1,2,3"].join("\r\n");
  const base={line:0,list:"MeshCollider"} as const;
  const sections=formSections(parse(source)),[meshes,shapes]=sections[0].colliderLists;
  assert.deepEqual(meshes.rows.map(r=>[r.name,r.definition,r.embedded]),[["Deck",6,true],["Lift",8,true]]);
  assert.equal(shapes.rows[0].name,"Hull");
  assert.equal(sections[1].embeddedIn,0);
  const changed=edit(source,{...base,kind:"moveCollider",index:1,direction:-1},"\r\n");
  assert.match(changed,/MeshCollider1=Lift # lift\r\nMeshCollider2=Deck # deck/);
  const removed=edit(source,{...base,kind:"unlinkCollider",index:0},"\r\n");
  assert.match(removed,/NumberOfMeshColliders=1 # count\r\nMeshCollider1=Lift/);
  assert.ok(removed.includes("[Deck]\r\nCollider=deck_geo"));
  const fresh=edit("[Colliders]",{...base,kind:"addCollider",name:"Bow",value:"bow_mesh"});
  assert.equal(fresh,"[Colliders]\nNumberOfMeshColliders=1\nMeshCollider1=Bow\n\n[Bow]\nCollider=bow_mesh");
  const existing=edit(source,{...base,kind:"addCollider",name:"Hull",value:""},"\r\n");
  assert.equal(formSections(parse(existing))[0].colliderLists[1].rows[0].embedded,false);
  const malformed=source.replace("MeshCollider2=","MeshCollider4=");
  assert.deepEqual(formSections(parse(malformed))[0].colliderLists.map(l=>l.kind),["Collider"]);
  assert.throws(()=>edit(malformed,{...base,kind:"unlinkCollider",index:0},"\r\n"),/numbering/);
});
test("air groups contain squadron tuples and arcs are fixed arrays",()=>{
  const doc=parse("[AirGroup]\nhelo=Default,6|Squadron1,2,Veterans\nAllowPartialAirstrikes=True\nUsagePermission_helo=ASW\n[Mount]\nFiringArcs=-5,150\nElevationArc=-15,85");
  const [air,mount]=formSections(doc);
  assert.deepEqual(air.properties[0].collection,{columns:3,separator:"|",variable:true,airGroup:true});
  assert.ok(air.properties.slice(1).every(p=>!p.collection?.airGroup));
  assert.ok(mount.properties.every(p=>p.collection.columns===2 && !p.collection.variable));
});
test("form completions use the draft, squadron catalog and numbered collider definitions",async()=>{
  const catalog=new Catalog(),uri="file:///unit.ini";
  catalog.add({uri:"file:///aircraft/helo_squadrons.ini",rel:"aircraft/helo_squadrons.ini",source:"Vanilla"},parse("[Squadron7]"));
  const text="[AirGroup]\nhelo=Squadron1,2|Squadron2,4\n[Colliders]\nMeshCollider1=Deck\n[Deck]\nCollider=geometry";
  const request={uri,text,sectionLine:0,key:"helo",prefix:"Squad",column:0};
  assert.deepEqual(await formValues(request,catalog,async()=>[]),["Squadron7","Squadron1","Squadron2"]);
  const values=await formValues({...request,sectionLine:2,key:"MeshCollider1",prefix:"De"},catalog,async(_,doc,pos)=>{
    assert.equal(doc.lines[pos.line],"MeshCollider1=De");return [];
  });
  assert.deepEqual(values,["Deck"]);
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
  assert.throws(()=>edit("[Hull]",{kind:"addSection",line:0,name:"hUll"}),/already exists/);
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

test("form renames reject conflicts but permit case changes and existing duplicates",()=>{
  const doc="[General]\nTitle=1\nOther=2\n[Details]\nName=Test";
  const property=(name:string)=>edit(doc,{kind:"editProperty",line:2,name,value:"2"});
  assert.throws(()=>property("TITLE"),/already exists/);
  assert.throws(()=>edit(doc,{kind:"renameSection",line:3,name:"general"}),/already exists/);
  assert.equal(property("Name"),doc.replace("Other","Name"));
  assert.equal(property("OTHER"),doc.replace("Other","OTHER"));
  assert.equal(edit(doc,{kind:"renameSection",line:3,name:"details"}),doc.replace("Details","details"));
  assert.equal(edit("[A]\nx=1\nx=2",{kind:"editProperty",line:2,name:"x",value:"3"}),"[A]\nx=1\nx=3");
});
