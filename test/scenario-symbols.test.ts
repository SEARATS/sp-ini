import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {unitPattern} from "../src/scenario";
import {affiliation,iconKey,symbolColor,symbolKind,duplicateAnchor,drawLine,drawRegion,placementIcon} from "../src/scenario-symbols";

const section=(s:string)=>parse(s).sections[0];
test("scenario units and briefing contacts choose the correct side and tactical symbol",()=>{
  const mission=section("[Mission]\nPlayerTaskforce=Blue\nEnemyTaskforce=Red");
  for(const [name,expected] of [["BlueVessel1","friendly_surface"],["RedAircraft1","enemy_air"],
    ["RedSubmarine1","enemy_sub"],["BlueHelicopter1","helo"],["BlueLandUnit1","structure"],
    ["CivilianVessel1","neutral_surface"],["NeutralBiologic2","biologic"]]) {
    const s=section("["+name+"]\nType=demo");
    const side=affiliation(s,"blue","red");
    assert.equal(iconKey(s,side),expected);
    const [,team,kind]=unitPattern.exec(name);
    assert.deepEqual(placementIcon(mission,team,kind),{key:expected,ink:symbolColor(s,side)});
  }
  assert.equal(placementIcon(mission,"Red","Vessel","Patrol Submarine").key,"enemy_sub");
  for(const [type,key] of [["wp_sam_site_sa-2","sam"],["wp_p-18_radar","radar"],["wp_zsu-57","aaa"]]){
    assert.equal(placementIcon(mission,"Red","LandUnit",undefined,type).key,key);
    assert.equal(iconKey(section("[RedLandUnit1]\nType="+type),"enemy"),key);
  }
  const icon=section("[Intel]\nKind=UnitIcon\nSide=Hostile\nDomain=Submarine\nColor=Green\nBorderColor=White");
  const side=affiliation(icon,"Taskforce1","Taskforce2");
  assert.equal(symbolKind(icon),"uniticon");
  assert.equal(iconKey(icon,side),"enemy_sub");
  assert.equal(symbolColor(icon,side),"#7cdeb0");
  assert.equal(symbolColor(icon,side,true),"#f4f6fa");
  assert.equal(iconKey(section("[Intel]\nDomain=Radar"),"friendly"),"radar");
});
test("only duplicate origins of arrows and lines share their first editing handle",()=>{
  const s=(kind:string,p:string)=>section("[Arrow]\nKind="+kind+"\nGeoPoint=1,2\nGeoPoint1="+p);
  assert.ok(duplicateAnchor(s("ThreatArrow","1.000,2")));
  assert.ok(duplicateAnchor(s("Line","1,2")));
  assert.ok(!duplicateAnchor(s("Line","2,2")));
  assert.ok(!duplicateAnchor(s("Circle","1,2")));
});
test("briefing shapes use bearings, nautical miles, independent radii and open curves",()=>{
  const calls:unknown[][]=[];
  const c=new Proxy({} as CanvasRenderingContext2D,{get:(_,key)=>(...args:unknown[])=>calls.push([key,...args])});
  const oval=section("[Search]\nKind=Oval\nRadiusXNm=25\nRadiusZNm=10\nBearing=90");
  drawRegion(c,oval,"oval",2,"enemy");
  assert.deepEqual(calls.find(a=>a[0]==="rotate"),["rotate",Math.PI/2]);
  assert.deepEqual(calls.find(a=>a[0]==="ellipse"),["ellipse",0,0,50,20,0,0,2*Math.PI]);
  const rect=section("[Box]\nKind=Rectangle\nRadiusNm=2\nWidthNm=7\nHeightNm=4");
  drawRegion(c,rect,"rectangle",2,"neutral");
  assert.deepEqual(calls.find(a=>a[0]==="rect"),["rect",-7,-4,14,8]);
  calls.length=0;
  drawLine(c,section("[Route]\nKind=Line\nLineStyle=Dashed"),[{x:1,y:2},{x:3,y:4}],"#fff",{x:6,y:8});
  assert.deepEqual(calls.find(a=>a[0]==="quadraticCurveTo"),["quadraticCurveTo",6,8,3,4]);
  assert.ok(!calls.some(a=>a[0]==="closePath"||a[0]==="fill"));
});
