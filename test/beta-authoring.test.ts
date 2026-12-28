import test from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {configure} from "../src/campaign-config";
import {campaignDiagnostics} from "../src/campaign";
import {variableUses} from "../src/campaign-variables";
import {createItem,editScenario,find,get,scenarioUnit,starter} from "../src/scenario";
import {scenarioDocument,decodeContent,mapError,mapItem} from "../src/scenario-content";
import {unitChoices,percentages,choiceText} from "../src/scenario-choices";
import {graphic} from "../src/scenario-drawing";
import {editWithCourse} from "../src/scenario-operations";
import {taxiLayout,taxiEdits} from "../src/taxiways";

test("campaign rewards index just the variable and validate the last field independently",()=>{
  const source="[Missions]\nNumberOfMissions=1\n[Mission1]\nType=Mission\nMissionFile=campaigns/demo/a.ini\n"+
    "  ;Disabled=True\nDescription_en=First; second ; third // note\n";
  const text=configure(parse(source),{kind:"configure",section:"Mission1",values:{
    RewardPointsByVariable:"Saved,IsTrue,200| Fuel,NumberGreaterThan,5,40",RewardCapByVariable:"Saved,IsTrue,10",
    CampaignCompletionRepairByVariableOR:"Saved,IsTrue",AutoRearmOnMissionComplete:"False"
  }},"\n");
  const doc=parse(text),s=find(doc,"Mission1");
  assert.equal(get(s,"Description_en"),"First; second ; third");
  assert.equal(get(s,"Disabled"),undefined);
  const uses=variableUses(doc,true).uses;
  assert.deepEqual(uses.map(u=>doc.lines[u.line].slice(u.start,u.start+u.width)),["Saved","Fuel","Saved","Saved"]);
  assert.equal(campaignDiagnostics(doc).length,0);
  assert.ok(campaignDiagnostics(parse(text.replace(",5,40",",5,-1"))).some(i=>i.code==="campaign-reward"));
});

test("v2 edits move only the intended symbol, retain unknown fields and keep save data separate",()=>{
  const data={symbols:[{id:"MapSymbol_New1",kind:"Circle",views:"Briefing",locked:false,
    geometry:{shape:"Circle",centre:[2,3],radiusNm:5,extra:42},style:{color:"#abcdefaa"}}],
    zones:[],annotations:[{text:"港"}],extension:{tag:"original"}};
  const raw=starter+"[MapSave]\nData=unchanged\n[MapContent]\nData="+Buffer.from(JSON.stringify(data)).toString("base64url")+"\n";
  const doc=scenarioDocument(raw),s=doc.sections.find(mapItem);
  assert.equal(get(s,"Color"),"#abcdefaa");
  const moved=editWithCourse(raw,[{section:s.name,key:"GeoPoint",value:"4.5,6"}]);
  data.symbols[0].geometry.centre=[4.5,6];
  assert.deepEqual(decodeContent(get(find(parse(moved),"MapContent"),"Data")),data);
  assert.ok(moved.includes("[MapSave]\nData=unchanged"));
  const broken=starter+"[MapContent]\nData=%%%\n";
  assert.ok(mapError(scenarioDocument(broken)));
  assert.throws(()=>createItem(parse(broken),"Symbol","Neutral","", {lat:0,lon:0}));
  assert.ok(editScenario(broken,[{section:"Mission",key:"Difficulty",value:"1"}]).endsWith("Data=%%%\n"));
});

test("new maps store zones and multiple drawings together without legacy registries",()=>{
  const a={lat:12,lon:-3},b={lat:11,lon:-2};
  let text=editScenario(starter,createItem(parse(starter),"Zone","Taskforce1","Deployment",a).changes);
  for(const kind of ["Line","ThreatArrow"])text=editScenario(text,graphic(scenarioDocument(text),kind,[a,b],"Route","Neutral","Blue").changes);
  const doc=scenarioDocument(text),content=decodeContent(get(find(doc,"MapContent"),"Data"));
  assert.equal(content.zones[0].geometry.widthNm,10);
  assert.deepEqual(content.symbols[0].geometry.points,[[12,-3],[11,-2]]);
  assert.equal(content.symbols[1].geometry.shape,"Point");
  assert.equal(doc.sections.filter(mapItem).length,3);
  assert.doesNotMatch(text,/\[(?:MapSymbols|Zones|Zone1|MapSymbol_.*?)\]/);
});

test("weighted alternatives override the shared variant and count without rolling the preview",()=>{
  const type="brooke,Variant5,Default,3|adams,Variant9,Default,2";
  const s=parse("[BlueVessel1]\nType="+type+"\nVariantReference=Variant1").sections[0];
  assert.deepEqual(scenarioUnit(s),{shotUnit:"brooke",appearance:"Variant5",loadout:"Default"});
  assert.deepEqual(percentages(unitChoices(type)),[60,40]);
  assert.equal(choiceText(unitChoices(type)),type);
  assert.equal(unitChoices("jet,Squadron2,CAP,1,Count=4")[0].count,4);
  assert.equal(unitChoices("brooke,adams").length,2);
  for(const bad of ["a,0|b,0","a,NaN","a,-2","a,Count=13","a,Variant1/Random,Default,1"])assert.throws(()=>unitChoices(bad));
});

test("editing an HIFR-only ship leaves the flight deck absent",()=>{
  const raw="[HIFR]\nEnabled=True\nConnection=0,1,2\nPickup=1,2,3 # keep\nHelicopters=helo";
  const layout=taxiLayout(parse(raw));
  layout.hifr.Pickup="0,0,4";
  assert.deepEqual(taxiEdits(raw,layout),[{line:3,start:7,length:5,value:"0,0,4"}]);
  layout.hifr.Rate="25";
  assert.throws(()=>taxiEdits(raw,layout),/rate/);
});
