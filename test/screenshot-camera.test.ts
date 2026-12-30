import {test} from "node:test";
import assert from "node:assert/strict";
import {Vector3} from "three";
import {screenshotTemplate} from "../src/screenshot-bake";
import {cameraEdits,screenshotViews,shotUnits,unitCameras} from "../src/screenshot-views";
import {cameraGuide,screenshotCamera} from "../src/screenshot-camera";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {Materials} from "../src/materials";
import {selectEntity} from "../src/entity-selection";

test("frame one shot without rewriting defaults or losing inherited framing on sibling shots",()=>{
  const source=screenshotTemplate().replace("Yaw=90","Yaw=90 # beam").replaceAll("\n","\r\n");
  const changes=cameraEdits(source,"Broadside",{yaw:65,distance:180,right:-2,pitch:5});
  const lines=source.split("\r\n");
  for(const {line,start,length,value} of changes.reverse())
    lines[line]=lines[line].slice(0,start)+value+lines[line].slice(start+length);
  const actual=lines.join("\r\n");
  assert.equal(actual,source.replace("Yaw=90","Distance=180\r\nRight=-2\r\nYaw=65"));
  assert.deepEqual(screenshotViews(actual).views.map(v=>v.distance),[240,180,320]);
  assert.throws(()=>cameraEdits(source,"Bow",{distance:0}));
  assert.throws(()=>cameraEdits(source+"[Screenshot.bow]\n","Bow",{pitch:35}));
  assert.throws(()=>cameraEdits("[Models]\n"+source,"Bow",{pitch:35}));
});

test("camera defaults apply independently to the three baked Kidd poses",()=>{
  const {views,standalone}=screenshotViews(screenshotTemplate());
  assert.ok(standalone);
  assert.deepEqual(views.map(v=>[v.name,v.yaw,v.pitch,v.distance,v.fov]),[
    ["Bow",145,14,240,38],["Broadside",90,5,240,38],["Overhead",0,85,320,38]
  ]);
  assert.equal(screenshotViews("[Models]\nMesh=hull\n"+screenshotTemplate()).standalone,false);
  assert.deepEqual(screenshotViews("[Screenshot.Bad]\nUnit=a\nDistance=-1").views,[]);
  const partial=screenshotViews("[Screenshot.A]\nUnit=ship # note\nYaw=0\n[Screenshot.B]\nUnit=plane").views;
  assert.deepEqual(partial.map(v=>[v.unit,v.yaw,v.distance]),[["ship",0,300],["plane",35,300]]);
});

test("each unit shows all its cameras with inherited and per-shot INI frames",()=>{
  const {views}=screenshotViews(`[ScreenshotDefaults]
Unit=Tug
Frame=16:9
[Screenshot.Bow]
[Screenshot.Stern]
Unit=tug
Frame=1024:1024
[Screenshot.Profile]
Unit=Ship
[Screenshot.Invalid]
Frame=1:0`);
  assert.deepEqual(shotUnits(views).map(s=>s.toLowerCase()),["tug","ship"]);
  const rig=unitCameras(views,"TUG");
  assert.deepEqual(rig.map(s=>[s.name,s.aspect]),[["Bow",16/9],["Stern",1]]);
  for (const view of rig) {
    const guide=cameraGuide(view,new Vector3());
    assert.equal(guide.camera.aspect,view.aspect);
    guide.dispose();
  }
  assert.equal(unitCameras(views,"Ship")[0].aspect,16/9);
});

test("the guide corners project to the edges of the through-camera frame",()=>{
  const origin=new Vector3(2,-1,4);
  for (const view of screenshotViews(screenshotTemplate()).views) {
    const {overlay,camera,extent,dispose}=cameraGuide(view,origin,1.6);
    const lines=overlay.children[0] as import("three").LineSegments;
    const corners=lines.geometry.attributes.position;
    for (let i=0;i<4;i++) {
      const p=lines.localToWorld(new Vector3().fromBufferAttribute(corners,i*4+1));
      assert.ok(extent.containsPoint(p));
      p.project(camera);
      assert.ok(Math.abs(Math.abs(p.x)-1)<1e-6 && Math.abs(Math.abs(p.y)-1)<1e-6);
    }
    dispose();
  }
});

test("heading-local offsets preserve a recentered model origin and mirror Unity X",()=>{
  const origin=new Vector3(1,2,3);
  const view={...screenshotViews(screenshotTemplate()).views[1],pitch:0,right:10,forward:30};
  const {camera,focus}=screenshotCamera(view,origin,16/9);
  assert.ok(focus.distanceTo(origin.clone().addScaledVector(new Vector3(-10,10,30),0.0148809375))<1e-8);
  assert.ok(camera.position.distanceTo(focus.clone().add(new Vector3(240*0.0148809375,0,0)))<1e-8);
  assert.ok(focus.clone().add(new Vector3(0,0,1)).project(camera).x<0);
});

test("a standalone plan resolves its catalog unit and indexed variant",async()=>{
  const catalog=new Catalog(),docs=new Map();
  for (const [rel,text] of [["vessels/tug.ini","[General]\nUnitType=Vessel\n[Models]\nMesh=tug"],
    ["vessels/tug_variants.ini","[Default]\n[Variant1]\n[Variant2]"]]) {
    const uri="file:///content/"+rel,doc=parse(text);
    catalog.add({uri,rel,source:"Workspace"},doc);
    docs.set(uri,doc);
  }
  const request={text:screenshotTemplate("tug"),uri:"file:///plans/screenshots.ini",shotUnit:"tug",shotVariant:1};
  const reader=new Materials(uri=>docs.get(uri));
  const selection=await selectEntity(request,catalog,reader);
  assert.match(selection.sourceText,/Mesh=tug/);
  assert.equal(selection.appearance,"Variant2");
  assert.equal((await selectEntity({...request,shotUnit:"missing"},catalog,reader)).sourceText,undefined);
});
