import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {deliveryState,waveConfig,formations,projectWave,editFormation} from "../src/campaign-waves";

const campaign=parse(`[TaskForceMode]
FormationsFile=fleet.ini
FormationsFileSetting=Year
FormationsFile_1985=late.ini
[CampaignSettings]
Settings=Year
[CampaignSetting_Year]
Type=Choice
Options=1980|1985
Default=1985
EditableInCampaign=False
[Mission14]
CampaignForcePresets=escort; Wing, ESCORT
CampaignForcePresetsPoints=wing
HistoricalReinforcementsAfter=Mission12
HistoricalReinforcementsOnMissionOpen=True`);
const text=`[Force_Preset_Escort]
NumberOfUnits=2
Unit1Vessel=ff
Unit1Difficulties=Easy
Unit1Aircraft=hel,Squadron1,1
Unit2Vessel=ff
Unit2Difficulties=Moderate,Difficult
Unit2Aircraft=hel,Squadron2,2 # hangar
Unit2FormationOffsetNm=-1,1
CustomTag=preserve
DetachUnits=dd,Variant2
[Force_Preset_wing]
NumberOfUnits=0
IndependentAircraft=jet,Squadron1,3,Easy,Moderate`;

test("resolve fixed formation choices and project each economy with the original stations",()=>{
  const {files,missions:[m],defaultChoice}=waveConfig(campaign);
  assert.equal(defaultChoice,"1985");
  assert.deepEqual(files.map(f=>f.file),["fleet.ini","late.ini"]);
  assert.deepEqual(m.waves,["escort","Wing"]);
  assert.equal(m.open,true);
  const progress={milestone:true,unlocked:true,complete:false,opened:false,granted:false};
  assert.equal(deliveryState(m,progress),"Waiting for mission to open");
  assert.equal(deliveryState(m,{...progress,complete:true,unlocked:false}),"Ready to deliver");
  assert.equal(deliveryState(m,{...progress,opened:true,granted:true}),"Already granted");
  const rows=formations(parse(text),parse("[Language_en]\nForcePreset_wingName=Air cover"),"de");
  const result=projectWave(rows,m.waves,"Custom");
  assert.deepEqual(result.errors,[]);
  assert.equal(result.groups[0].arrivals[0].station,2);
  assert.equal(result.groups[1].preset.name,"Air cover");
  assert.deepEqual([result.ships,result.aircraft,result.detach],[1,5,1]);
  assert.equal(projectWave(rows,m.waves,"Easy").aircraft,4);
  const filtered=projectWave(rows,m.points,"Difficult");
  assert.deepEqual([filtered.ships,filtered.aircraft,filtered.errors],[0,0,[]]);
});

test("detect wave errors after filtering and distinguish empty presets",()=>{
  const rows=formations(parse(text+`
[Force_Preset_more]
NumberOfUnits=1
Unit1Vessel=FF
IndependentAircraft=jet,Squadron1,0
DetachUnits=unknown
[Force_Preset_none]
NumberOfUnits=0`));
  const result=projectWave(rows,["Escort","more","none","missing"],"Easy");
  for(const part of ["Duplicate hull","count","Detachments","Empty formation","not found"])
    assert.ok(result.errors.some(e=>e.includes(part)),part);
});

test("update, shrink and create formations without rewriting unrelated rows",()=>{
  const [p,wing]=formations(parse(text));
  assert.equal(editFormation(text,p,false),text);
  p.ships[1].offset="2.75,-3";
  assert.equal(editFormation(text,p,false),text.replace("=-1,1","=2.75,-3"));
  p.ships[1].offset="";
  assert.equal(editFormation(text,p,false),text.replace("Unit2FormationOffsetNm=-1,1\n",""));
  p.ships[1].offset="-1,1";
  p.ships[1].aircraft[0].count="4";
  assert.equal(editFormation(text,p,false),text.replace("Squadron2,2","Squadron2,4"));
  p.ships.pop();
  const short=editFormation(text,p,false);
  assert.doesNotMatch(short,/Unit2/);
  assert.match(short,/CustomTag=preserve/);
  wing.id="new";
  const next=editFormation(short,wing,true);
  assert.equal(formations(parse(next)).length,3);
  assert.throws(()=>editFormation(next,wing,true),/already exists/);
  wing.aircraft[0].count="-1";
  assert.throws(()=>editFormation(next,wing,false),/count/);
});
