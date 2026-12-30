import assert from "node:assert/strict";
import {test} from "node:test";
import {PNG} from "pngjs";
import {Vector3} from "three";
import {arcHover,sensorArcHover} from "../src/arc-hover";
import {manualDefaults,readGameSettings} from "../src/game-settings";

import {hasSectionPreview,sectionTargets} from "../src/section-targets";
import {primitiveHover} from "../src/colliders";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {symbols} from "../src/features";
import {propertyDetails,sectionDetails,inheritedSources,code} from "../src/ini-hover";
import {entityDocument} from "../src/entity-selection";
import {Materials} from "../src/materials";
import {hoverCamera,sectionImage} from "../src/section-preview";
import type {EntityPart,EntityScene} from "../src/entity-model";

test("preview hovers explain base overrides and link to the authored lines",async()=>{
  const catalog=new Catalog(), uri="file:///mod/vessels/variant.ini",base="file:///mod/vessels/base%20ship.ini";
  const source=parse("[Physics]\nMaxSpeed=28\nLength=140");
  catalog.add({uri:base,rel:"vessels/base ship.ini",source:"Workspace"},source);
  const reader=new Materials(()=>source);
  for (const directive of ["copy","prepend"]) {
    const text="#!"+directive+" vessels/base ship.ini\n[Physics]\nMaxSpeed=32",doc=parse(text);
    const hover=(await propertyDetails(doc,uri,doc.entries[0],catalog,reader)).contents.value;
    const winner=directive==="copy"?"32":"28";
    assert.ok(hover.includes("**Preview uses** "+code(winner)));
    assert.ok(hover.includes("base%20ship.ini#L2,1"));
    assert.ok(hover.includes("variant.ini#L3,1"));
    const effective=await entityDocument(text,uri,catalog,reader);
    const links=inheritedSources(effective.sections[0],uri,catalog);
    assert.match(links,/Length/);
    assert.equal(links.includes("MaxSpeed"),directive==="prepend");
  }
  const broken=parse("#!copy vessels/missing.ini\n[Physics]\nMaxSpeed=32");
  assert.match((await propertyDetails(broken,uri,broken.entries[0],catalog,reader)).contents.value,/could not resolve/);
});

test("sensor ViewArcs hover draws three diagrams and supports text-only previews",()=>{
  const section=parse("[SensorSystem1]\nViewArcs=-65,65|-15,45").sections[0];
  const rich=sensorArcHover(section,true).contents.value;
  assert.equal(rich.match(/data:image\/png/g)?.length,3);
  const plain=sensorArcHover(section,false).contents.value;
  assert.match(plain,/Horizontal view -65° to 65°/);
  assert.match(plain,/Vertical view -15° to 45°/);
  assert.doesNotMatch(plain,/data:image/);
  const rotating=sensorArcHover(section,true,-12).contents.value;
  const svg=(hover:string,alt:string)=>Buffer.from(hover.match(new RegExp(alt+"\\]\\(data:image/svg\\+xml;base64,([^)]*)"))[1],"base64").toString();
  const top=svg(rotating,"Rotating top view");
  const iso=svg(rotating,"Rotating sensor sweep");
  const presets=[...iso.matchAll(/text-anchor="middle">([^<]+)/g)].map(match=>match[1]);
  assert.deepEqual(presets,["1× / 1×","1.5× / 1×","2× / 1×","0.5× / 0.25×","0.5× / 0.5×","1.5× / 0.25×","0.5× / 1×","1.5× / 0.5×"]);
  const timeline=(svg:string)=>svg.match(/<animate attributeName="y"[^>]+/)[0];
  assert.equal(timeline(top),timeline(iso));
  assert.match(top,/attributeName="x"[^>]+dur="5s"/);
  const fast=sensorArcHover(section,true,-12,{...manualDefaults,previewPlaybackSpeed:4}).contents.value;
  assert.match(svg(fast,"Rotating top view"),/attributeName="x"[^>]+dur="1.25s"/);
  assert.match(fast,/Configured contact check interval: 5 s/);
  assert.doesNotMatch(fast,/playback|in.game seconds|Bearing · forward/i);
  assert.match(rotating,/12 RPM counterclockwise/);
  assert.ok(rotating.length<64000);
  assert.doesNotMatch(rich,/Rotating sensor sweep/);
});

test("radar timing combines the selected side and the game scale and preserves manual fallback values",()=>{
  const manual={...manualDefaults,reactionTimeScale:0.8};
  const config="[Realism]\nReactionTimeScale=Deliberate\nObserveScanRate=On";
  const user="[Options]\nPlayerOodaLoop=HalfTime\nHostileOodaLoop=Off";
  const settings=readGameSettings(manual,config,user);
  const section=parse("[Radar]\nViewArcs=-30,30|-15,15").sections[0];
  assert.match(sensorArcHover(section,true,15,settings).contents.value,/interval: 3 s \(player, 0.75×/);
  assert.match(sensorArcHover(section,false,15,{...settings,previewSide:"hostile"}).contents.value,/timer off for the hostile/);
  assert.equal(readGameSettings(manual,undefined,user).reactionTimeScale,0.8);
  assert.equal(readGameSettings(manual,config).playerReactionTime,"Full");
  assert.equal(readGameSettings(manual,config,"[Options]").playerReactionTime,"Off");
  assert.equal(readGameSettings(manual,"[Realism]\nObserveScanRate=off").observeScanRate,false);
  assert.deepEqual(readGameSettings(manual),manual);
});

test("taxi hovers and Outline share labels and only omit endpoints named in the label",()=>{
  const details=(comment:string,to="LaunchPoint4")=>{
    const doc=parse("[TaxiPath7] "+comment+"\nFrom=TaxiPoint1\nTo="+to+"\nWaypoints=0,1,2|3,4,5");
    const label=symbols(doc)[0].detail;
    const hover=sectionDetails(doc,doc.sections[0],true);
    assert.match(hover,/Waypoints=0,1,2\|3,4,5/);
    if (label) assert.ok(hover.split("\n")[0].includes(label));
    return {label,hover};
  };
  const generated=details("");
  assert.equal(generated.label,"TaxiPoint1 -> LaunchPoint4");
  assert.doesNotMatch(generated.hover,/From=|To=/);
  assert.doesNotMatch(details("#TaxiPoint1->LaunchPoint4").hover,/From=|To=/);
  const partial=details("#TaxiPoint10 to LaunchPoint4").hover;
  assert.match(partial,/From=TaxiPoint1/);
  assert.doesNotMatch(partial,/To=LaunchPoint4/);
  assert.equal(details("","").label,undefined);
});

test("taxi preview draws selected route and waypoint in yellow above overlapping paths",()=>{
  const root:EntityPart={id:"models",name:"Deck",primitive:"box",visible:true,collider:false,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]};
  const taxi:EntityScene["objects"][number]={id:"object:taxipath1",name:"TaxiPath1",group:"Flight deck",anchor:"models",position:[0,0,0],placement:"",
    route:{kind:"taxiPaths",from:"taxipoint1",to:"launchpoint1",points:[[0,0,0],[0,0,.2],[.2,0,.2]]}};
  const scene:EntityScene={parts:[root],objects:[taxi,{...taxi,id:"object:taxipath2",name:"TaxiPath2"}],geometry:[],textures:[],warnings:[]};
  const panels=sectionImage(scene,{id:"taxipath1",roles:new Map([[taxi.id,"selected"]])});
  const images=Array.from(panels.matchAll(/data:image\/png;base64,([^)]*)/g));
  assert.equal(images.length,2);
  for (const [,data] of images) {
    const png=PNG.sync.read(Buffer.from(data,"base64"));
    let diamond=false;
    const yellow=(x:number,y:number)=>png.data.readUInt32BE(4*(y*png.width+x))===0xffff77ff;
    for (let y=3;y<png.height-3 && !diamond;y++) for (let x=3;x<png.width-3;x++) {
      if (yellow(x,y) && yellow(x-3,y) && yellow(x+3,y) && yellow(x,y-3) && yellow(x,y+3)) {diamond=true;break;}
    }
    assert.ok(diamond,"Waypoint visible over the coincident path");
  }
});

test("camera fields show world units on keys and values, including without a vanilla index",async()=>{
  const keys=["DefaultCameraDistance","MinCameraDistanceForeAft","MinCameraDistanceBroadside","CameraPivotHeight"];
  const doc=parse("[General]\n"+keys.map(k=>k+"=0.25").join("\n"));
  for (const entry of doc.entries) assert.match((await propertyDetails(doc,"file:///mod/vessels/test.ini",entry,new Catalog())).contents.value,/\buu\b/);
});

test("visual hovers omit placement fields and text fallbacks preserve them",()=>{
  const doc=parse("[Elevator1]\nSpawnPosition=1,2,3\nHelicopterRidePosition=4,5,6\nRotation=90\nAssociatedLaunchPoints=2");
  const summary=sectionDetails(doc,doc.sections[0],true);
  assert.doesNotMatch(summary,/Position=|Rotation=/);
  assert.match(summary,/4 properties/);
  assert.match(summary,/AssociatedLaunchPoints=2/);
  assert.match(sectionDetails(doc,doc.sections[0]),/SpawnPosition=1,2,3/);
  const shape=parse("[Box1]\nCollider=Box\nScale=2,3,4\nPosition=1,2,3\nRotation=0,90,0").sections[0];
  assert.doesNotMatch(primitiveHover(shape).contents.value,/Position:|Rotation:/);
  assert.match(primitiveHover(shape).contents.value,/Scale:.*2 × 3 × 4/);
  assert.match(primitiveHover(shape,false).contents.value,/Position: 1, 2, 3/);
});

test("collider hover lists missing definitions and renders only collider geometry",()=>{
  const doc=parse("[Colliders]\nCollider1=Bow\nMeshCollider1=HullCol\nCollider2=Absent\n[Bow]\nCollider=Sphere\n[HullCol]\nCollider=HullMesh");
  const list=sectionDetails(doc,doc.sections[0]);
  for (const text of ["3 listed","Bow","Sphere","HullCol","HullMesh","Absent","missing section"]) assert.ok(list.includes(text));
  const base:EntityPart={id:"models",name:"Hull",collider:false,visible:true,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]};
  const collider:EntityPart={...base,id:"bow",name:"Bow",parent:"models",collider:true,primitive:"box"};
  const scene:EntityScene={parts:[base,collider],geometry:[],textures:[],warnings:[]};
  const targets={id:"colliders",roles:new Map()};
  const image=sectionImage(scene,targets);
  assert.match(image,/data:image/);
  base.primitive="sphere";
  assert.equal(sectionImage(scene,targets),image);
  assert.equal(sectionImage({...scene,parts:[base]},targets),undefined);
});

test("system hovers resolve the mount, gun, sensor and magazine sections case-insensitively",()=>{
  const doc=parse("[WeaponSystem5]\nMount=Turret\nGun1=Gun\nAssociatedSensors=SensorSystem6,Missing\nAssociatedMagazine=Mag\n"+
    "[SensorSystem6]\nMount=Director\n[Mag]\nModuleType=MediumMagazine\nCollider=BoxA\n[RudderSystem1]\nMount=Turret\n"+
    "[Turret]\n[Gun]\n[director]\n[BoxA]");
  const targets=sectionTargets(doc,doc.sections[0]);
  for (const id of ["weaponsystem5","turret","gun"]) assert.equal(targets.roles.get(id),"selected");
  assert.equal(targets.roles.get("director"),"sensor");
  assert.equal(targets.roles.get("boxa"),"magazine");
  assert.match(sectionDetails(doc,doc.sections[0]),/Missing.*missing section/);
  for (const s of doc.sections.slice(0,4)) assert.ok(hasSectionPreview(s));
});

test("isometric cameras face the target quadrant and deck plans keep a fixed overhead camera",()=>{
  for (const x of [-1,1]) for (const z of [-1,1]) {
    const offset=new Vector3(x,0,z),camera=hoverCamera(offset,false);
    assert.equal(Math.sign(camera.eye.x),x);
    assert.equal(Math.sign(camera.eye.z),z);
    assert.ok(Math.abs(camera.down.dot(camera.eye))<1e-10);
    assert.deepEqual(hoverCamera(offset,true).eye.toArray(),[0,1,0]);
  }
});

test("both system hover panels fade context pixels and preserve opaque selected geometry",()=>{
  const hull:EntityPart={id:"models",name:"Hull",primitive:"box",collider:false,visible:true,position:[0,0,0],rotation:[0,0,0],scale:[1,1,3]};
  const rudder:EntityPart={...hull,id:"rudder",name:"Rudder",scale:[.1,.2,.1],position:[-.2,0,-1.5]};
  const scene:EntityScene={parts:[hull,rudder],geometry:[],textures:[],warnings:[]};
  const md=sectionImage(scene,{id:"ruddersystem1",roles:new Map([["rudder","selected"]])});
  const panels=[...md.matchAll(/data:image\/png;base64,([^)]*)/g)];
  assert.equal(panels.length,2);
  assert.notEqual(panels[0][1],panels[1][1]);
  for (const [,data] of panels) {
    const png=PNG.sync.read(Buffer.from(data,"base64"));
    const alpha=png.data.filter((_,i)=>i%4===3);
    assert.ok(alpha.some(a=>a>0 && a<255));
    assert.ok(alpha.includes(255));
  }
});

test("angle hovers show a wrapped arc and a scalar or paired rest position without requiring meshes",()=>{
  const scalar=parse("[WeaponSystem5]\nFiringArcs=70,-160\nElevationArc=-15,85\nRestAngles=180").sections[0];
  const hover=arcHover(scalar,true).contents.value;
  assert.equal((hover.match(/data:image\/png/g)||[]).length,3);
  assert.match(hover,/180° bearing, 0° elevation/);
  const pair=parse("[SensorSystem6]\nRestAngles=-90,25").sections[0];
  assert.match(arcHover(pair,false).contents.value,/-90° bearing, 25° elevation/);
  assert.doesNotMatch(arcHover(pair,false).contents.value,/data:image/);
});
