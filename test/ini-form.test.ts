import test from "node:test";
import assert from "node:assert/strict";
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
