import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {Catalog,uriKey} from "../src/catalog";
import {campaignPreviews,unitInfo} from "../src/scenario-index";
import {missionPreview,scenarioLabel,sectionDetail,totalUnits,waypointDetail} from "../src/scenario-details";
import {waypointIcon} from "../src/scenario-waypoint-orders";
import {scenarioUnit} from "../src/scenario";
import type {StarterLists} from "../src/stock-index";
import {Projection} from "../src/scenario-geography";

const mission=[
  "[Mission]","PlayerTaskforce=Blue","EnemyTaskforce=Red",
  "[Language_en]","Name=Convoy","Objective_escort=Keep the transports safe","BlueVessel1NameOverride=Escort Alpha",
  "[Environment]","Date=1982,4,25","Time=13,0","MapCenterLatitude=-54","MapCenterLongitude=179.5",
  "[BlueVessel1]","Type=demo","VariantReference=Variant2","Heading=90","RelativePositionInNM=60,0,0",
  "Waypoints=geo,-54,179.5,0/SetTelegraph,3|0,0,0¦SetWeaponStatus,Hold|Loop",
  "[RedSubmarine1]","GeoPosition=-54,179.8,Deep",
  "[NeutralVessel1]","RelativePositionInNM=0,0,0","PositionRelativeTo=BlueVessel1",
  "[Blue_Objectives]","escort=20,-20,Complete,Main","[Trigger1]","Name=Finish"
].join("\n");

test("triggered waypoint markers prioritize attacks and the hover keeps all commands in order",()=>{
  const commands="/SetTelegraph,3¦AttackAtWaypoint,Auto,RedVessel1,2/SetWeaponStatus,Tight";
  const doc=parse("[Trigger1]\nName=Flight\nAction_Units=BlueAircraft1\nAction_UnitWaypoints=geo,-12,5,200"+commands+"\n[RedVessel1]");
  assert.deepEqual(waypointIcon(commands),{icon:"AttackAtWaypoint",count:3});
  const detail=waypointDetail(doc,doc.sections[0],"Action_UnitWaypoints",0,undefined,undefined,()=>"Target");
  assert.equal(detail.subtitle,"Flight");
  assert.deepEqual(detail.rows.slice(0,3),[["Speed","Cruise"],["Attack","2 × Automatic → Target"],["Weapons","Tight"]]);
});

test("mission maps place both formats, count unresolved units and restrict objectives to the player",()=>{
  const m=missionPreview(parse(mission+"\n[Red_Objectives]\nhunt=20,-20,Complete,Main"));
  assert.equal(totalUnits(m),3);
  assert.equal(m.points.length,2);
  assert.equal(m.points[0].heading,90);
  assert.equal(m.points[0].lon.toFixed(6),"-179.500000");
  assert.equal(m.sides[m.points[1].side].role,"enemy");
  assert.equal(m.date,"1982-04-25");
  assert.equal(m.time,"13:00");
  assert.equal(m.triggers,1);
  assert.deepEqual(m.objectives,["Keep the transports safe"]);
  assert.equal(missionPreview(parse("[General]")),undefined);
  const map=new Projection(undefined,184,66);
  map.fit(m.points,m.center);
  for(const point of m.points) {
    const {x,y}=map.project(point);
    assert.ok(x>=0&&x<=184&&y>=0&&y<=66);
    assert.ok(Math.abs(map.inverse(x,y).lon-point.lon)<1e-6);
  }
});

test("scenario images follow the active unit definition, including variant and loadout",()=>{
  const catalog=new Catalog();
  catalog.sourceRanks=new Map([["Workspace",0],["Vanilla",1]]);
  const rel="vessels/demo.ini";
  const add=(source:string)=>catalog.add({rel,uri:"file:///"+source+"/"+rel,source},parse("[General]\nUnitType=Vessel"));
  add("Vanilla");
  const gallery:StarterLists={hulls:[["Demo","Destroyer",["abc",32,500,500,930,430],JSON.stringify(["unit",rel])]],
    aircraft:[],ground:[],statics:[],munitions:[],parts:[],assemblies:[]};
  assert.deepEqual(unitInfo(catalog,"en",gallery)[0].blur,gallery.hulls[0][2]);
  add("Workspace");
  assert.equal(unitInfo(catalog,"en",gallery)[0].blur,undefined);
  const doc=parse("[BlueVessel1]\nType=demo\nVariantReference=Variant2\n[RedAircraft2]\nType=plane\nSquadronReference=Squadron3\nLoadoutVariant=CAP\n[Trigger1]\nType=Event");
  assert.deepEqual(scenarioUnit(doc.sections[0]),{shotUnit:"demo",appearance:"Variant2",loadout:undefined});
  assert.deepEqual(scenarioUnit(doc.sections[1]),{shotUnit:"plane",appearance:"Squadron3",loadout:"CAP"});
  assert.equal(scenarioUnit(doc.sections[2]),undefined);
  assert.equal(scenarioUnit(undefined),undefined);
});

test("hover names follow mission override, variant, class and INI fallback order",()=>{
  const catalog=new Catalog();
  catalog.units.set("demo",[{name:"demo",kinds:["vessel"],file:{source:"Workspace"}}]);
  catalog.addDictionary("language_en/vessel_names",parse("[demo]\nType=DD,Destroyer\nVariant2=Hull 2,D2\nDefault=Demo class,Demo").sections);
  catalog.addDictionary("language_fr/vessel_names",parse("[demo]\nType=DD,Contre-torpilleur").sections);
  const [info]=unitInfo(catalog,"fr-FR");
  assert.equal(info.classification,"Contre-torpilleur");
  const doc=parse(mission);
  const ship=doc.sections.find(s=>s.name==="BlueVessel1");
  const hover=sectionDetail(doc,ship,info);
  assert.equal(hover.title,"Escort Alpha");
  assert.match(hover.note,/Legacy/);
  assert.match(hover.rows.find(([k])=>k==="Course")[1],/2 waypoints/);
  assert.deepEqual(waypointDetail(doc,ship,"Waypoints",1).rows[0],["Weapons","Hold"]);
  const sub=doc.sections.find(s=>s.name==="RedSubmarine1");
  assert.deepEqual(sectionDetail(doc,sub).rows.find(([key])=>key==="Depth"),["Depth","Deep"]);
  const plain=parse("[BlueVessel1]\nType=demo\nVariantReference=Variant2");
  assert.equal(sectionDetail(plain,plain.sections[0],info).title,"Hull 2");
  assert.equal(sectionDetail(plain,plain.sections[0],{...info,variants:{}}).title,"Demo class");
  assert.equal(sectionDetail(plain,plain.sections[0]).title,"demo");
});

test("map and waypoint names resolve mission labels and localized air and sea variants",()=>{
  const doc=parse([
    "[Language_en]","BlueVessel1NameOverride=MV Río Gualeguay","BlueVessel1ShortNameOverride=Río Gualeguay",
    "BlueVessel2ShortNameOverride=Supply ship","Zone1Label_en=Escort group",
    "[BlueVessel1]","Type=demo","VariantReference=Variant1","[BlueVessel2]","Type=demo",
    "[BlueVessel3]","Type=demo","VariantReference=variant1","Waypoints=0,0,0",
    "[BlueAircraft1]","Type=plane","SquadronReference=Squadron2","[Zone1]","LabelKey=Zone1Label"
  ].join("\n"));
  const ship={name:"demo",kinds:["vessel"],title:"Demo class",variants:{variant1:"Hércules D-1"}};
  const plane={name:"plane",kinds:["aircraft"],title:"Canberra",variants:{squadron2:"Canberra B.62 G2B"}};
  const [,first,second,third,flight,zone]=doc.sections;
  assert.equal(scenarioLabel(doc,first,ship),"MV Río Gualeguay");
  assert.equal(scenarioLabel(doc,second,ship),"Supply ship");
  assert.equal(scenarioLabel(doc,third,ship),"Hércules D-1");
  assert.equal(waypointDetail(doc,third,"Waypoints",0,ship).subtitle,"Hércules D-1");
  assert.equal(scenarioLabel(doc,flight,plane),"Canberra B.62 G2B");
  assert.equal(scenarioLabel(doc,zone),"Escort group");
});

test("campaign previews use the winning indexed mission and refresh from the open document",async()=>{
  const catalog=new Catalog(),uri="file:///mods/campaigns/demo/campaign.ini";
  catalog.filesByUri.set(uriKey(uri),{uri,rel:"campaign.ini",source:"Workspace"});
  catalog.sourceRanks.set("Workspace",0);catalog.sourceRanks.set("Vanilla",1);
  catalog.paths.set("missions/first.ini",["Vanilla","Workspace"].map(source=>({file:{source}})));
  const file="Campaigns\\Demo\\Missions\\First.ini",files=[file,file,"../../missing.ini","page.xml"];
  let text=mission,calls=0;
  const read=async ref=>{calls++;assert.equal(ref.source,"Workspace");return parse(text);};
  let previews=await campaignPreviews(catalog,uri,files,read);
  assert.deepEqual(Object.keys(previews),[file]);
  assert.equal(calls,1);
  assert.equal(previews[file].name,"Convoy");
  text=text.replace("Name=Convoy","Name=Unsaved");
  previews=await campaignPreviews(catalog,uri,files,read);
  assert.equal(previews[file].name,"Unsaved");
  assert.deepEqual(await campaignPreviews(catalog,uri,files,read,()=>true),{});
  assert.deepEqual(await campaignPreviews(catalog,uri,files,async()=>{throw Error("deleted");}),{});
});
