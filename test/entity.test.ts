import {test} from "node:test";
import assert from "node:assert/strict";
import { Catalog } from "../src/catalog";
import { parse } from "../src/ini";
import { Materials } from "../src/materials";
import { entityObjects, entityParts, expandEntityIni } from "../src/entity-model";
import { selectEntity, paintTexture, entityDocument } from "../src/entity-selection";
import { assembledEntity, bindEntitySpins, entityBounds, patchEntity, poseElevator } from "../src/entity-viewer";
import {systemIndex} from "../src/system-links";
import { entitySpins } from "../src/entity-spins";
import { elevatorTravel } from "../src/elevator-travel";
import { Box3, BoxGeometry, Group, LoadingManager, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector2, Vector3 } from "three";
import type { EntityPart, Vector } from "../src/entity-model";
import { applyDisplay, placeAircraftMarker, previewLayer, previewSize } from "../src/preview-display";
import { hoverStack, nearbyFlightWidgets, sourceLocation } from "../src/entity-inspect";
import {unitCard} from "../src/unit-card";
import {CardReferences} from "../src/card-references";
import {StockAssets} from "../src/stock-assets";
import {placeSystemArcs,systemArcs} from "../src/system-arcs";
import {resolveSensorArcs} from "../src/sensor-arcs";
import { entityModes, excludedOverlays } from "../src/entity-mode";

test("systems share sensors and magazines without treating a mesh-name hint as a section link",()=>{
  const doc=parse(`[Models]
ResourcesMesh=Ground
[Submodels]
Submodel1=Launcher
Submodel2=Scanner
[Launcher]
Mesh=Tube
[Scanner]
Mesh=Dish
[SensorSystem1]
Mount=Dummy
Radar=Dish
[WeaponSystem1]
Mount=Launcher
AssociatedSensors=SensorSystem1,SensorSystem2
AssociatedMagazine=Shared
[WeaponSystem2]
AssociatedSensors=sensorsystem1
AssociatedMagazine=Shared
[Shared]
Ammunition1=Example
Ammunition1_Count=18`);
  const parts=entityParts(doc,new Set()).map(p=>p.part);
  const objects=entityObjects(doc,parts),index=systemIndex({objects,parts});
  assert.deepEqual([...index.incoming.get("object:shared")],["object:weaponsystem1","object:weaponsystem2"]);
  assert.equal(index.incoming.get("object:sensorsystem1").size,2);
  assert.deepEqual(objects.find(o=>o.name==="Shared").connections.stores,[{name:"Example",count:"18"}]);
  assert.deepEqual([...index.neighbors.get("object:weaponsystem1")],["launcher","object:sensorsystem1","object:shared"]);
  assert.equal(index.meshNames.get("dish"),"scanner");
  assert.equal(index.incoming.has("scanner"),false);
  assert.equal(systemIndex({parts:[...parts,{...parts[2],id:"other"}],objects}).meshNames.get("dish"),undefined);
});

test("a distant dummy mount does not change the hull framing or overlay scale",()=>{
  const model=new Group(), hull=new Mesh(new BoxGeometry(0.25,0.7,2.53));
  model.add(hull);
  const bounds=entityBounds(model), marker=new Mesh(new BoxGeometry(0.01,0.01,0.01));
  marker.userData.widget=true;
  marker.position.set(0.044,3500,0.41);
  model.add(marker);
  assert.ok(entityBounds(model).equals(bounds));
  assert.ok(entityBounds(model,true).equals(bounds));
  model.remove(hull);
  assert.ok(entityBounds(model).center.equals(marker.position));
});

test("Colored mesh mode follows system references and their children and restores shaded materials",()=>{
  const doc=parse("[Models]\nMesh=Hull\n[Submodels]\nA=Turret\nB=Barrel\nC=Door\nD=Radar\nE=Mast\n"+
    "[WeaponSystem5]\nMount=Turret\nGun1=Barrel\n[SensorSystem6]\nMount=Radar\n"+
    "[Turret]\nMesh=turret\n[Barrel]\nMesh=gun\n[Door]\nMesh=door\nParent=Turret\n[Radar]\nMesh=radar\n[Mast]\nMesh=mast");
  const parts=entityParts(doc,new Set()).map(({part})=>({...part,primitive:"box" as const}));
  const view=assembledEntity({parts,geometry:[],textures:[],warnings:[]},new LoadingManager());
  const surface=(id:string)=>view.nodes.get(id).children.find(c=>c instanceof Mesh) as Mesh<BoxGeometry,MeshBasicMaterial>;
  const settings={meshes:true,colliders:true,meshWireframe:false,colliderWireframe:true};
  applyDisplay(view.model,new Map(),new Set(),{...settings,meshColored:true});
  for (const id of ["turret","barrel","door"]) assert.equal(surface(id).material.color.getHex(),0xff4444);
  assert.equal(surface("radar").material.color.getHex(),0xffae42);
  assert.equal(surface("mast").material.color.getHex(),0xaaaaaa);
  assert.equal(surface("models").material.color.getHex(),0xaaaaaa);
  applyDisplay(view.model,new Map(),new Set(),{...settings,meshWireframe:true});
  assert.equal(surface("turret").material.color.getHex(),0xaaaaaa);
  assert.equal(surface("turret").material.wireframe,true);
  applyDisplay(view.model,new Map(),new Set(),settings);
  assert.equal(surface("turret").material.wireframe,false);
});

test("active spins resolve sensor overrides, skip stationary mounts and turn rotor children around the local axis",async()=>{
  const catalog = new Catalog(), docs = new Map<string,ReturnType<typeof parse>>();
  catalog.sourceRanks = new Map([["Workspace",0],["Vanilla",1]]);
  function sensors(source:string, text:string) {
    const rel = "systems/sensors.ini", uri = "file:///"+source+"/"+rel, doc = parse(text);
    catalog.add({source,rel,uri},doc);
    docs.set(uri,doc);
  }
  sensors("Vanilla","[Nav]\nType=Search\nRPM=12\n[Array]\nType=Search\nRPM=0\n[Director]\nType=Targeting\nRPM=60\n[Fallback]\nType=Search");
  sensors("Workspace","#!extend systems/sensors.ini\n[Nav]\nRotationDirection=-1\nRPM=30");
  const doc = parse(["[Models]","Mesh=Hull","[Submodels]","SubModel1=Mast","SubModel2=Hub","SubModel3=Blade",
    "SubModel4=Array","SubModel5=Director","SubModel6=Second","[Mast]","[Hub]","Rotation=90,0,0","[Blade]","Parent=Hub",
    "Position=1,0,0","[Array]","[Director]","[Second]","[FlightControls]","NumberOfRotors=1","Rotor1_Model=Hub",
    "Rotor1_Direction=-1","Rotor1_RPM=15","Rotor1_RotationAxis=Z","Rotor2_Model=Blade",
    ...[["Nav","Mast"],["Nav","MAST"],["Array","Array"],["Director","Director"],["Nav","Dummy"],["Fallback","Second"]]
      .flatMap(([name,mount],i)=>["[SensorSystem"+(i+1)+"]","Type=Radar","SystemName="+name,"Mount="+mount])].join("\n"));
  const parts = entityParts(doc,new Set()).map(row=>row.part);
  const spins = await entitySpins(doc,parts,catalog,new Materials(uri=>docs.get(uri)));
  assert.deepEqual(spins,[{part:"hub",axis:"z",rpm:-15},{part:"mast",axis:"y",rpm:-30},{part:"second",axis:"y",rpm:15}]);
  const view = assembledEntity({parts,geometry:[],textures:[],warnings:[]},new LoadingManager());
  const sample = bindEntitySpins(view.nodes,spins);
  const blade = view.nodes.get("blade"), mast = view.nodes.get("mast");
  sample(1);
  assert.ok(blade.getWorldPosition(new Vector3()).distanceTo(new Vector3(0,0,-1))<1e-6);
  sample(0.5);
  sample(0.5);
  assert.ok(new Vector3(0,0,1).applyQuaternion(mast.quaternion).distanceTo(new Vector3(1,0,0))<1e-6);
  sample(0);
  assert.ok(blade.getWorldPosition(new Vector3()).distanceTo(new Vector3(-1,0,0))<1e-6);
  assert.equal(bindEntitySpins(view.nodes,[]),undefined);
});

test("numbered propulsion mounts follow the game's full-ahead local shaft rotation",async()=>{
  const source=["[Models]","Mesh=Hull","[Submodels]","SubModel1=Port","SubModel2=Starboard","SubModel3=Blade","[Port]","Rotation=0,90,0",
    "[Starboard]","[Blade]","Parent=Port","Position=1,0,0","[PropulsionSystems]","NumberOfPropulsionSystems=4",
    "[PropulsionSystem1]","Mount=Port","[PropulsionSystem2]","Mount=Starboard","RotationDirection=Right",
    "[PropulsionSystem3]","Mount=Dummy","[PropulsionSystem4]","Mount=Missing","[PropulsionSystem5]","Mount=Blade"].join("\n");
  const doc=parse(source),parts=entityParts(doc,new Set()).map(row=>row.part), catalog=new Catalog(), materials=new Materials(()=>undefined);
  const spins=await entitySpins(doc,parts,catalog,materials);
  assert.deepEqual(spins,[{part:"port",shaft:1},{part:"starboard",shaft:-1}]);
  const view=assembledEntity({parts,geometry:[],textures:[],warnings:[]},new LoadingManager());
  const sample=bindEntitySpins(view.nodes,spins), port=view.nodes.get("port"), starboard=view.nodes.get("starboard");
  const expectedPort=port.clone(false), expectedStarboard=starboard.clone(false);
  let step=0;
  for (let i=0;i<120;i++) {
    step=(step+10/60)*Math.pow(0.7,3/60);
    expectedPort.rotateZ(-step*Math.PI/180);
    expectedStarboard.rotateZ(step*Math.PI/180);
  }
  sample(2);
  assert.ok(port.quaternion.angleTo(expectedPort.quaternion)<1e-6);
  assert.ok(starboard.quaternion.angleTo(expectedStarboard.quaternion)<1e-6);
  assert.equal(view.nodes.get("blade").parent,port);
  const defaultCount=parse(source.replace("NumberOfPropulsionSystems=4",""));
  assert.deepEqual(await entitySpins(defaultCount,parts,catalog,materials),[spins[0]]);
});

test("aircraft spin the configured idle blades before activating their flight mesh",async()=>{
  const doc=parse("[Models]\nMesh=Body\n[Submodels]\nSubModel1=Blade\nSubModel2=Disc\n[Blade]\nRotationAxis=X\nRotationDirection=Right\n[Disc]\n[FlightControls]\nPropsIdle=Blade\nPropsInFlight=Disc");
  const parts=entityParts(doc,new Set()).map(row=>row.part),spins=await entitySpins(doc,parts,new Catalog(),new Materials(()=>undefined));
  const view=assembledEntity({parts,geometry:[],textures:[],warnings:[]},new LoadingManager());
  const sample=bindEntitySpins(view.nodes,spins), blade=view.nodes.get("blade"), disc=view.nodes.get("disc");
  sample(1);
  assert.ok(blade.visible && !disc.visible);
  assert.ok(blade.rotation.x<0);
  sample(15.1);
  assert.ok(!blade.visible && disc.visible);
  sample(0);
  assert.ok(blade.visible && !disc.visible && blade.rotation.x===0);
});

test("preview modes keep the model and match shared colliders to each owning system", () => {
  const doc = expandEntityIni(["[Models]", "Mesh=hull", "[Colliders]", "Collider1=Shared", "Collider2=Deck",
    "Collider3=Unassigned", "[Shared]", "Collider=Box", "[Deck]", "Collider=Box", "[Unassigned]", "Collider=Box",
    "[WeaponSystem1]", "Collider=Shared", "AssociatedMagazine=Locker", "[Locker]", "[SensorSystem1]", "Collider=SHARED",
    "[FlightDeck]", "Collider=Deck", "[TaxiPoint1]", "Position=1,2,3", "[Elevator2]", "[PropulsionSystem1]",
    "[RudderSystem2]", "[MainPowerSystem]", "[ControlSystem]"].join("\n"));
  const parts = entityParts(doc,new Set()).map(row=>row.part);
  const objects = entityObjects(doc,parts);
  const scene = {parts,objects,geometry:[],textures:[],warnings:[]};
  const visible = entityModes.map(mode => {
    const excluded = excludedOverlays(scene,mode);
    assert.ok(!excluded.has("models"));
    return [...parts,...objects].map(item=>item.id).filter(id=>id!=="models" && !excluded.has(id));
  });
  assert.equal(visible[0].length,parts.length+objects.length-1);
  assert.deepEqual(visible.slice(1),[
    ["shared","object:weaponsystem1","object:locker"],
    ["deck","object:flightdeck","object:taxipoint1","object:elevator2"],
    ["shared","object:sensorsystem1"],
    ["object:propulsionsystem1","object:ruddersystem2","object:mainpowersystem"]
  ]);
});

test("deck squares and taxi ribbons use authored positions and update when a waypoint moves",()=>{
  const ini = ["[Models]","Mesh=hull","[FlightDeck]","NumberOfTaxiPaths=4",
    "[Elevator1]","SpawnPosition=0,1,0","RidePosition=0,2,1","RecoveryPosition=0,2,2",
    "[LaunchPoint1]","Position=1,2,3","[TaxiPath1]","From=Elevator1","To=LaunchPoint1","Waypoints=1,2,1|1,2,2",
    "[TaxiPath2]","From=LaunchPoint1","To=Elevator1","[TaxiPath3]","From=Missing","To=Elevator1",
    "[TaxiPath4]","From=Elevator1","To=LaunchPoint1","Waypoints=1,,3","[TaxiPath5]","From=Elevator1","To=LaunchPoint1"].join("\n");
  function scene(text:string) {
    const doc=parse(text), parts=entityParts(doc,new Set()).map(p=>p.part);
    return {parts,objects:entityObjects(doc,parts),geometry:[],textures:[],warnings:[]};
  }
  const before = scene(ini), view=assembledEntity(before,new LoadingManager());
  const route = before.objects.find(o=>o.name==="TaxiPath1"), id=route.id;
  assert.deepEqual(route.route.points,[[0,2,1],[1,2,1],[1,2,2],[1,2,3]]);
  assert.deepEqual(before.objects.find(o=>o.name==="TaxiPath2").route.points,[[1,2,3],[0,2,2]]);
  const lift = view.widgets.get("object:elevator1");
  assert.ok(lift.position.equals(new Vector3(0,1,0)));
  lift.geometry.computeBoundingBox();
  assert.ok(lift.geometry.boundingBox.getSize(new Vector3()).y < 1e-6);
  const path = view.widgets.get(id), previous = path.geometry;
  assert.equal(previous.index.count,30); // Three path segments and two waypoint diamonds, each a quad.
  for (const index of [3,4,5]) assert.ok(!view.widgets.has("object:taxipath"+index));
  assert.ok(patchEntity(view,before,scene(ini.replace("1,2,1|","2,2,1|"))));
  assert.notEqual(path.geometry,previous);
  assert.equal(view.widgets.get(id),path);
  assert.ok(!excludedOverlays(before,"Flight").has(id) && excludedOverlays(before,"Sensors").has(id));
});

test("flight paths use raised elevators, deck-relative air coordinates and independent visibility",async()=>{
  const doc = parse(["[Models]","Mesh=hull","[Submodels]","SubModel1=Elevator_1","[Elevator_1]","Mesh=lift",
    "[FlightDeck]","NumberOfElevators=1","NumberOfRecoveryPoints=1","NumberOfTaxiPaths=2",
    "HoldWaypoints=1,100,0|0,100,1","[RecoveryPoint1]","Position=1,2,3","Rotation=90","AllowedType=Plane,Helicopter","AssociatedElevators=1",
    "CircuitWaypoints=1,100,0","[Elevator1]","SpawnPosition=0,0,0","RidePosition=0,0,1","MoveUpAnimation=Lift",
    "[TaxiPath1]","From=Elevator1","Waypoints=0,999,0","To=RecoveryPoint1","[TaxiPath2]","From=RecoveryPoint1","Waypoints=0,-999,0","To=Elevator1",
    "[Animations]","AnimationFile_1=DeckLift"].join("\n"));
  const library = parse("[Animations]\nAnimation1=Lift\n[Lift]\nSequence1=Up\nSequence1_Model=Elevator_1\n[Up]\nNumberOfSteps=2\nPositionY1=-1.75\nStep2=8|x,0,none|X,y,z|linear");
  const catalog = new Catalog(), uri="file:///animations/DeckLift.ini";
  catalog.add({rel:"animations/DeckLift.ini",source:"Workspace",uri},library);
  const parts = entityParts(doc,new Set()).map(r=>r.part), warnings=new Set<string>();
  const elevators = await elevatorTravel(doc,parts,catalog,new Materials(()=>library),warnings);
  assert.equal(warnings.size,0);
  const objects=entityObjects(doc,parts,elevators);
  const get=(name:string)=>objects.find(o=>o.name===name);
  assert.deepEqual(get("Elevator1").position,[0,0,0]);
  assert.deepEqual(get("TaxiPath1").position,[0,1.75,1]);
  assert.deepEqual(get("TaxiPath2").route.points.slice(-2),[[0,2,1],[0,0,0]]);
  const hold=get("FlightDeck · HoldWaypoints"), approach=get("RecoveryPoint1 · Fixed-wing approach");
  assert.deepEqual(hold.route.points,[[27.559496,100*0.00453571,0],[0,100*0.00453571,27.559496],hold.position]);
  assert.equal(approach.route.points.length,6);
  assert.ok(Math.abs(approach.route.points[0][1]-100*27.559496*0.000189394)<1e-8);
  assert.ok(Math.abs(approach.route.points[1][0]-(1-2*27.559496))<1e-8);
  assert.deepEqual(approach.route.points.at(-1),[1,2,3]);
  assert.equal(get("RecoveryPoint1 · Helicopter approach").route.points.length,3);
  const scene={parts,objects,elevators,geometry:[],textures:[],warnings:[]};
  const view=assembledEntity(scene,new LoadingManager());
  const platform=parts.find(p=>p.id==="elevator_1");
  poseElevator(view,platform,elevators[0],"raise/0");
  assert.equal(view.nodes.get("elevator_1").position.y,-1.75);
  poseElevator(view,platform,elevators[0],"raise/1");
  assert.equal(view.nodes.get("elevator_1").position.y,0);
  poseElevator(view,platform,elevators[0],"raise/0");
  poseElevator(view,platform,elevators[0],"");
  assert.equal(view.nodes.get("elevator_1").position.y,0);
  for (const obj of [hold,get("TaxiPath1")]) {
    const material=view.widgets.get(obj.id).material;
    assert.ok(!Array.isArray(material) && !material.depthTest);
  }
  const missing=await elevatorTravel(doc,parts,new Catalog(),new Materials(()=>undefined),warnings);
  assert.ok([...warnings].some(w=>w.includes("MoveUpAnimation=Lift")));
  assert.deepEqual(entityObjects(doc,parts,missing).find(o=>o.name==="TaxiPath1").position,[0,0,1]);
  const deck=new Group();
  deck.userData={partId:"deck",previewRole:"flight"};
  const hits = [deck,...[hold,get("TaxiPath1"),get("RecoveryPoint1")].map(obj=>view.widgets.get(obj.id))].map(object=>({object}));
  const lookup=new Map([...objects,{...parts[0],id:"deck",collider:true}].map(p=>[p.id,p]));
  for (const role of ["flight","hull","weapon"]) {
    deck.userData.previewRole=role;
    assert.deepEqual(hoverStack(hits,lookup).map(p=>p.id),[get("RecoveryPoint1").id,hold.id,get("TaxiPath1").id,"deck"]);
  }
  const settings={meshes:true,colliders:true,objects:false,meshWireframe:false,colliderWireframe:true};
  for (const objects of [false,true]) for (const airPaths of [false,true]) for (const taxiPaths of [false,true]) {
    applyDisplay(view.model,new Map(),new Set(),{...settings,objects,airPaths,taxiPaths});
    assert.equal(view.widgets.get(hold.id).layers.isEnabled(previewLayer.route),objects && airPaths);
    assert.equal(view.widgets.get(get("TaxiPath1").id).layers.isEnabled(previewLayer.route),objects && taxiPaths);
    assert.equal(entityBounds(view.model,true).radius>entityBounds(view.model).radius,objects && airPaths);
  }
});

test("inbound taxi paths carry an aircraft down the lift and off to its hangar position",()=>{
  const ini=["[Models]","SubModel1=lift","[lift]","Mesh=platform","[FlightDeck]","NumberOfElevators=1",
    "NumberOfRecoveryPoints=1","NumberOfTaxiPaths=3","[RecoveryPoint1]","AllowedType=Plane,Helicopter","AssociatedElevators=1","Position=0,3,8",
    "[TaxiPoint1]","Position=0,3,6","[Elevator1]","Mesh=lift","MoveDownAnimation=Lower","RidePosition=1,1,2",
    "HelicopterRecoveryPosition=2,1,2","SpawnPosition=0,1,0","DespawnPosition=-1,1,0",
    "[TaxiPath1]","From=RecoveryPoint1","To=TaxiPoint1","[TaxiPath2]","From=TaxiPoint1","To=Elevator1",
    "[TaxiPath3]","From=Elevator1","To=TaxiPoint1"].join("\n");
  const step=(time:number,y:number)=>({time,position:[0,y,0] as Vector,rotation:[0,0,0] as Vector});
  const lift={name:"Elevator1",part:"lift",raise:[],lower:[step(0,0),step(2,-0.5),step(5,-2)]};
  function routes(text:string,lower=lift.lower) {
    const doc=parse(text), parts=entityParts(doc,new Set()).map(r=>r.part);
    return entityObjects(doc,parts,[{...lift,lower}]).filter(o=>o.route?.kind==="taxiPaths");
  }
  const [approach,plane,heli,outbound]=routes(ini);
  assert.equal(approach.route.points.length,2);
  assert.equal(outbound.route.points.length,2);
  assert.deepEqual(plane.route.points,[[0,3,6],[1,3,2],[1,2.5,2],[1,1,2],[-1,1,0]]);
  assert.deepEqual(heli.route.points,[[0,3,6],[2,3,2],[2,2.5,2],[2,1,2],[-1,1,0]]);
  assert.match(plane.placement,/DespawnPosition=/);
  assert.deepEqual(routes(ini.replace("DespawnPosition=-1,1,0",""))[1].route.points.at(-1),[0,1,0]);
  assert.deepEqual(routes(ini,[])[1].route.points,[[0,3,6],[1,3,2]]);
  assert.equal(routes(ini.replace("AssociatedElevators=1","AssociatedElevators=2"))[1].route.points.length,2);
  const turn={...step(5,-2),rotation:[0,90,0] as Vector};
  const arc=routes(ini,[step(0,0),turn])[1].route.points;
  const disembark=new Vector3(...arc.at(-2));
  assert.ok(disembark.distanceTo(new Vector3(2,1,-1))<1e-9);
  assert.ok(arc.length>5);
});

test("launch and recovery markers follow mirrored INI headings through live edits",()=>{
  function scene(yaw:number) {
    const doc=parse("[Models]\n[LaunchPoint1]\nPosition=0,0,0\nRotation="+yaw+"\n[RecoveryPoint1]\nPosition=0,0,0\nRotation=-45\n[TaxiPoint1]\nPosition=0,0,0");
    const parts=entityParts(doc,new Set()).map(r=>r.part);
    return {parts,objects:entityObjects(doc,parts),geometry:[],textures:[],warnings:[]};
  }
  const before=scene(90),view=assembledEntity(before,new LoadingManager());
  const launch=view.widgets.get("object:launchpoint1"), recovery=view.widgets.get("object:recoverypoint1");
  const direction=(node:typeof launch)=>new Vector3(0,0,1).applyQuaternion(node.quaternion);
  for (const marker of [launch,recovery]) {
    marker.geometry.computeBoundingBox();
    assert.ok(marker.geometry.boundingBox.max.z>2*marker.geometry.boundingBox.max.x);
    const vertices=marker.geometry.getAttribute("position");
    const tip=Array.from({length:vertices.count},(_,i)=>new Vector3().fromBufferAttribute(vertices,i))
      .filter(v=>v.z===marker.geometry.boundingBox.max.z);
    assert.deepEqual(tip.map(v=>v.x),[0]);
  }
  assert.ok(direction(launch).distanceTo(new Vector3(-1,0,0))<1e-10);
  assert.ok(direction(recovery).distanceTo(new Vector3(1,0,1).normalize())<1e-10);
  const taxi=view.widgets.get("object:taxipoint1");
  taxi.geometry.computeBoundingBox();
  assert.equal(taxi.geometry.boundingBox.max.z,taxi.geometry.boundingBox.max.x);
  assert.ok(patchEntity(view,before,scene(0)));
  assert.ok(direction(launch).distanceTo(new Vector3(0,0,1))<1e-10);
});

test("elevators cycle on independent clocks and only animated platforms receive the blue fill",()=>{
  const doc=parse("[Models]\nSubModel1=A\nSubModel2=B\n[A]\nMesh=A\n[B]\nMesh=B");
  const parts=entityParts(doc,new Set()).map(r=>r.part);
  const step=(time:number,y:number)=>({time,position:[0,y,0] as Vector,rotation:[0,0,0] as Vector,linear:true});
  const lifts=parts.slice(1).map(part=>({name:part.name,part:part.id,raise:[step(0,-4),step(8,0)],lower:[step(0,0),step(4,-4)]}));
  for (const part of parts.slice(1)) part.geometry=0;
  const view=assembledEntity({parts,elevators:lifts,geometry:[],textures:[],warnings:[]},new LoadingManager(),[new BoxGeometry()]);
  const [a,b]=lifts, playA=poseElevator(view,parts[1],a,"animate"), playB=poseElevator(view,parts[2],b,"animate");
  const y=(id:string)=>view.nodes.get(id).position.y;
  playA(10); playB(2);
  assert.deepEqual([y(a.part),y(b.part)],[-2,-3]);
  assert.equal(view.platforms.get(b.part).fill.visible,true);
  poseElevator(view,parts[2],b,"raise/1");
  playA(13);
  assert.deepEqual([y(a.part),y(b.part)],[-3.5,0]);
  assert.equal(view.platforms.get(a.part).fill.visible,true);
  assert.equal(view.platforms.get(b.part).fill.visible,false);
});

test("deck point and route hover tolerance follows screen pixels and visibility",()=>{
  const doc=parse("[Models]\n[FlightDeck]\nNumberOfTaxiPaths=1\nHoldWaypoints=0,0,0|1,0,0\n[LaunchPoint1]\nPosition=0,0,0\n[TaxiPoint1]\nPosition=3,0,0\n[TaxiPath1]\nFrom=LaunchPoint1\nTo=TaxiPoint1");
  const parts=entityParts(doc,new Set()).map(r=>r.part), objects=entityObjects(doc,parts);
  const view=assembledEntity({parts,objects,geometry:[],textures:[],warnings:[]},new LoadingManager());
  applyDisplay(view.model,new Map(),new Set(),{meshes:true,colliders:true,objects:true,taxiPaths:true,airPaths:true,meshWireframe:false,colliderWireframe:false});
  view.model.position.set(5,1,2);
  view.model.updateMatrixWorld(true);
  const camera=new PerspectiveCamera(42,2,0.1,400), lookup=new Map(objects.map(obj=>[obj.id,obj]));
  for (const height of [8,-80]) {
    camera.position.set(5,height,6);
    camera.lookAt(5,1,2);
    camera.updateMatrixWorld();
    for (const [id,x] of [["object:launchpoint1",5],["object:taxipath1",3.5],["object:flightdeck/holdwaypoints",1]] as const) {
      const widget=view.widgets.get(id), projected=new Vector3(x,1,2).project(camera);
      const hit=(offset:number)=>nearbyFlightWidgets([widget],lookup,camera,new Vector2(projected.x,projected.y+offset*2/400),800,400).length;
      assert.equal(hit(4),1,id);
      assert.equal(hit(6),0,id);
      const mask=widget.layers.mask;
      widget.layers.disableAll();
      assert.equal(hit(0),0,id);
      widget.layers.mask=mask;
    }
  }
});

test("elevator rides follow the platform parent and reject unregistered animations",async()=>{
  const doc=parse("[Models]\nSubModel1=Base\nSubModel2=Lift\n[Base]\nRotation=0,0,90\nScale=2,2,2\n[Lift]\nParent=Base\nMesh=platform\n[FlightDeck]\nNumberOfElevators=1\n[Elevator1]\nMesh=Lift\nRidePosition=0,0,0\nMoveUpAnimation=Raise\nMoveDownAnimation=Lower\n[Animations]\nAnimationFile_1=platform");
  const lib=parse("[Animations]\nNumberOfAnimations=1\nAnimation1=Raise\nAnimation2=Lower\n[Raise]\nSequence1_Model=Lift\nSequence1=Motion\n[Lower]\nSequence1_Model=Lift\nSequence1=Motion\n[Motion]\nNumberOfSteps=2\nTime1=0\nPositionY1=0\nTime2=8\nPositionY2=1");
  const catalog=new Catalog(), warnings=new Set<string>();
  catalog.add({rel:"animations/platform.ini",uri:"file:///animations/platform.ini",source:"Workspace"},lib);
  const parts=entityParts(doc,warnings).map(({part})=>part);
  const [lift]=await elevatorTravel(doc,parts,catalog,new Materials(()=>lib),warnings);
  assert.ok(new Vector3(...lift.raisedRide).distanceTo(new Vector3(-2,0,0))<1e-10);
  assert.deepEqual(lift.lower,[]);
  assert.deepEqual([...warnings],["[Elevator1] MoveDownAnimation=Lower is not a registered animation."]);
});

test("sensor view arcs inherit each axis, honor scalar widths and follow the appropriate frame",async()=>{
  const catalog=new Catalog(), definition=parse("[Array]\nViewArcs=-60,60|-10,20");
  catalog.add({source:"Workspace",rel:"systems/sensors.ini",uri:"file:///systems/sensors.ini"},definition);
  const doc=parse("[Models]\nMesh=hull\n[SensorSystem1]\nType=Radar\nSystemName=Array\nMount=Dummy\nMountRotation=0,90,0\nViewArcs=150,-150|0,0\n[SensorSystem2]\nType=Visual\nViewArcs=80\n[SensorSystem3]\nType=Radar\nViewArcs=bad");
  const objects=entityObjects(doc,entityParts(doc,new Set()).map(p=>p.part));
  await resolveSensorArcs(objects,doc,catalog,new Materials(()=>definition));
  assert.deepEqual(objects.map(o=>o.viewArcs),["150,-150|-10,20","-40,40|-40,40",undefined]);
  const guides=systemArcs(objects[0]);
  assert.deepEqual(guides.map(g=>[g.frame,g.color]),[["mount",0x36cbd4],["mount",0x96eff3]]);
  assert.deepEqual(systemArcs(objects[1]).map(g=>g.frame),["unit","unit"]);
  assert.deepEqual(systemArcs(objects[2]),[]);
  const view=assembledEntity({parts:entityParts(doc,new Set()).map(p=>p.part),objects,geometry:[],textures:[],warnings:[]},new LoadingManager());
  placeSystemArcs(guides,view.model,view.widgets.get(objects[0].id));
  assert.ok(new Vector3(0,0,1).applyQuaternion(guides[0].line.quaternion).distanceTo(new Vector3(-1,0,0))<1e-6);
});

test("system arc guides preserve separate firing sectors, wrap past 180 and show elevation",()=>{
  const doc=expandEntityIni("[Models]\nMesh=hull\n[WeaponSystem1]\nMountPosition=0,0,0\nFiringArcs=150,-150|-30,30\nElevationArc=-15,85");
  const [obj]=entityObjects(doc,entityParts(doc,new Set()).map(p=>p.part));
  assert.equal(obj.elevationArc,"-15,85");
  const guides=systemArcs(obj);
  assert.deepEqual(guides.map(g=>g.color),[0xff8c32,0xffb368]);
  const vertices=(line:typeof guides[number]["line"])=>{
    const points=line.geometry.getAttribute("position");
    return Array.from({length:points.count},(_,i)=>new Vector3().fromBufferAttribute(points,i));
  };
  const bearing=vertices(guides[0].line), elevation=vertices(guides[1].line);
  assert.ok(bearing.some(p=>p.z < -0.999) && bearing.some(p=>p.z > 0.999));
  assert.ok(bearing.every(p=>Math.abs(p.x)<0.51));
  assert.ok(elevation.some(p=>p.y>0.99) && elevation.some(p=>p.y < -0.25));
  assert.deepEqual(systemArcs({...obj,firingArcs:undefined,elevationArc:"85,-15"}),[]);

  // Stock Spruance aft mount: a turned submodel and an already aft-facing sector.
  const aft=systemArcs({...obj,firingArcs:"60,-60"});
  const unit=new Group(), mount=new Group();
  unit.position.set(2,0,3); mount.position.set(0,1,-2); mount.rotation.y=Math.PI; unit.add(mount);
  placeSystemArcs(aft,unit,mount);
  assert.ok(aft.every(({line})=>line.scale.equals(new Vector3().setScalar(previewSize.arcRadius))));
  assert.ok(aft[0].line.position.equals(new Vector3(2,1,1)));
  assert.ok(aft[1].line.position.equals(new Vector3(2,1,1)));
  assert.ok(vertices(aft[0].line).some(p=>p.applyQuaternion(aft[0].line.quaternion).z < -0.999));
  assert.ok(vertices(aft[0].line).every(p=>p.applyQuaternion(aft[0].line.quaternion).z < 0.501));
  assert.ok(vertices(aft[1].line).some(p=>p.applyQuaternion(aft[1].line.quaternion).z < -0.99));
  const ring=systemArcs({...obj,firingArcs:"360,360|10,20"})[0];
  assert.ok(vertices(ring.line).every(p=>p.length()>0.99));
  assert.equal(vertices(systemArcs({...obj,firingArcs:"0"})[0].line).length,vertices(ring.line).length);
  const laterZero=systemArcs({...obj,firingArcs:"330,30|0,0"})[0];
  assert.ok(vertices(laterZero.line).every(p=>p.z>=0));
});

test("aircraft markers keep their world size on scaled decks and follow the deck pose",()=>{
  const deck=new Group(), cube=new Mesh(new BoxGeometry());
  deck.position.set(8,2,-1);
  deck.rotation.set(0.2,0.6,0.1);
  for (const scale of [[1,1,1],[2,3,0.5]]) {
    deck.scale.fromArray(scale);
    placeAircraftMarker(cube,deck,[1,2,3],90);
    const nose=cube.getWorldDirection(new Vector3());
    assert.ok(nose.distanceTo(new Vector3(-1,0,0).applyQuaternion(deck.quaternion))<1e-10);
    const contact=cube.localToWorld(new Vector3(0,-0.5,0));
    assert.ok(contact.distanceTo(deck.localToWorld(new Vector3(-1,2,3)))<1e-10);
    assert.ok(cube.getWorldScale(new Vector3()).distanceTo(new Vector3().setScalar(previewSize.aircraftSide))<1e-10);
  }
});

test("unit cards use mod names, inherited particulars and variant profile art in game lookup order",async()=>{
  const catalog=new Catalog(), docs=new Map();
  function add(rel:string,text:string) {
    const uri="file:///stock/"+rel, doc=parse(text);
    catalog.add({rel,uri,source:"Workspace"},doc); docs.set(uri,doc);
  }
  add("language_en/vessel_names/custom.ini","[copy]\nDefault=Custom class\nVariant2=Second ship");
  add("language_en/vessel_names.ini","[copy]\nDefault=Fallback\nType=DD,Destroyer\nDefaultDescription=Stock description");
  add("vessels/base.ini","[General]\nUnitType=Vessel\nLength=120");
  const paths:string[]=[];
  const stock=new StockAssets();
  stock.read=async (_type,_name,scope)=>{paths.push(scope);return scope==="ui/profiles/base_2" ? {png:"image"} as any : undefined;};
  const card=await unitCard({uri:"file:///stock/vessels/copy.ini",text:"#!copy vessels/base.ini\n[Default]\n[Variant2]\n[General]\nLength=123",appearance:"Variant2"},
    catalog,new Materials(uri=>docs.get(uri)),stock);
  assert.ok(!("error" in card));
  assert.equal(card.title,"Second ship"); assert.equal(card.description,"Stock description");
  assert.deepEqual(card.facts,[{label:"Length",value:"123 m"}]);
  assert.deepEqual(paths,["ui/profiles/copy_2","ui/profiles/copy","ui/profiles/base_2"]);
  assert.equal(card.profile,"image");
});

test("card reach uses the preferred ammunition definition and links each role to its longest configured range",async()=>{
  const catalog=new Catalog(), docs=new Map<string,ReturnType<typeof parse>>();
  catalog.sourceRanks=new Map([["Workspace",0],["Vanilla",1]]);
  function add(source:string,rel:string,ini:string) {
    const uri="file:///"+source+"/"+rel, doc=parse(ini);
    catalog.add({source,rel,uri},doc); docs.set(uri,doc);
    return uri;
  }
  const round=(nm:number)=>"[General]\nTargetType=ASuW\nSecondaryTargetType=AAW\n[Guidance]\nMaxLaunchRange="+nm;
  add("Vanilla","ammunition/first.ini",round(40));
  const override=add("Workspace","ammunition/first.ini",round(9));
  add("Vanilla","ammunition/second.ini",round(16).replace("SecondaryTargetType=AAW",""));
  const sensor=add("Vanilla","systems/sensors.ini","[Example]\nKind=Radar\nType=Search\nRole=Air\nMaxRange=18.52\n[Invalid]\nKind=Sonar\nPassiveRange=-4");
  const refs=new CardReferences(catalog,new Materials(uri=>docs.get(uri)));
  const first=refs.item("ammunition","first","Shared label"), second=refs.item("ammunition","second","Shared label");
  const radar=refs.item("sensors","Example","Example"); refs.item("sensors","Invalid","Invalid");
  const ranges=await refs.resolve();
  assert.deepEqual(ranges.map(r=>[r.label,Math.round(r.nm),r.topic]),[
    ["Air search",10,radar.topic],["Anti-air",9,first.topic],["Anti-surface",16,second.topic]]);
  assert.equal(refs.topics[first.topic].source.uri,override);
  assert.deepEqual(refs.topics[radar.topic].source,{uri:sensor,line:0,header:"Example"});
});

test("INI trees separate display categories while widgets follow their runtime mounts",()=>{
  const text = ["[Models]","ResourcesMesh=hull","[Submodels]","Sensors_1=Mast","[Mast]","Mesh=Dummy","Position=1,2,3",
    "[Colliders]","Collider1=Box","[Box]","Parent=Mast","Collider=Box","[SensorSystem1]","Mount=Mast","MountPosition=99,99,99",
    "[WeaponSystem2]","Mount=Dummy","MountParent=Mast","MountPosition=4,5,6","AssociatedMagazine=Locker",
    "[Locker]","Collider=Box","[CombatSystem1]","SystemName=Example","[SensorSystem3]","Mount=Missing",
    "[LaunchPoint1]","Position=invalid"].join("\n");
  const doc = expandEntityIni(text,"file:///test.ini");
  const parts = entityParts(doc,new Set()).map(p=>p.part), objects = entityObjects(doc,parts);
  const {model,outline} = assembledEntity({parts,objects,geometry:[],textures:[],warnings:[]},new LoadingManager());
  assert.deepEqual(outline.map(n=>n.name),["Meshes","Colliders","Objects"]);
  assert.deepEqual(outline[0].children[0].children.map(n=>n.name),["Mast"]);
  assert.deepEqual(outline[1].children.map(n=>n.name),["Box"]);
  assert.equal(objects.find(o=>o.name==="Locker").group,"Magazines");
  const widgets = new Map<string,Mesh>();
  model.traverse(node=>{if (node.userData.widget) widgets.set(node.userData.partId,node as Mesh);});
  assert.equal(widgets.size,3);
  assert.deepEqual(widgets.get("object:sensorsystem1").getWorldPosition(new Vector3()).toArray(),[-1,2,3]);
  assert.deepEqual(widgets.get("object:weaponsystem2").getWorldPosition(new Vector3()).toArray(),[-5,7,9]);
  assert.equal(doc.lines[objects.find(o=>o.name==="SensorSystem3").source.line],"[SensorSystem3]");
  assert.ok(outline[2].children.find(n=>n.name==="Combat systems").children.length);
  const settings = {objects:true, meshes:false,colliders:false,meshWireframe:false,colliderWireframe:true};
  applyDisplay(model,new Map(),new Set(["object:sensorsystem1"]),settings);
  assert.ok(widgets.get("object:weaponsystem2").layers.isEnabled(previewLayer.widget));
  assert.equal(widgets.get("object:sensorsystem1").layers.mask,0);
  applyDisplay(model,new Map(),new Set(),{...settings,objects:false});
  assert.equal(widgets.get("object:weaponsystem2").layers.mask,0);
});

test("referenced colliders use their owners' colors and replace markers only while visible",()=>{
  const doc = expandEntityIni(["[Models]","Mesh=hull","ResourcesMeshHullCollider=chassis","[Colliders]","Collider1=A","Collider2=B","Collider3=C",
    "Collider4=coll_hull1a","Collider5=LockerBox","MeshCollider1=Shell","[Shell]","Collider=chassis","[A]","Collider=Box","[B]","Collider=Sphere","[C]","Collider=Box",
    "[coll_hull1a]","Collider=Box","[LockerBox]","Collider=Box","[SensorSystem1]","MountPosition=1,2,3","Collider=a, B",
    "[WeaponSystem1]","MountPosition=4,5,6","AssociatedMagazine=Locker","Collider=B","[Locker]","Collider=b,LockerBox"].join("\n"));
  const parts=entityParts(doc,new Set()).map(p=>p.part);
  const {model,outline}=assembledEntity({parts,objects:entityObjects(doc,parts),geometry:[],textures:[],warnings:[]},new LoadingManager());
  assert.deepEqual(parts.find(p=>p.id==="b").referencedBy,["SensorSystem1","WeaponSystem1","Locker"]);
  assert.deepEqual(outline[1].children.map(r=>r.colliderStyle),["sensor","weapon","unassigned","hull","magazine","hull"]);
  for (const [name,color] of [["A",0xffae42],["B",0xff4444],["C",0xc0c0c0],["coll_hull1a",0xffffff],["LockerBox",0xff833d]] as const) {
    const mesh=model.getObjectByName(name).children[0];
    assert.ok(mesh instanceof Mesh && mesh.material instanceof MeshBasicMaterial);
    assert.equal(mesh.material.color.getHex(),color);
  }
  const widgets = new Map<string,Mesh>();
  model.traverse(n=>{if(n.userData.widget) widgets.set(n.userData.partId,n as Mesh);});
  const settings={meshes:true,colliders:true,objects:true,meshWireframe:false,colliderWireframe:true};
  const categories=new Map(parts.map(p=>[p.id,p.collider]));
  applyDisplay(model,categories,new Set(),settings);
  assert.equal(widgets.get("object:sensorsystem1").layers.mask,0);
  const hit = (name:string) => ({object:model.getObjectByName(name).children[0]});
  const byId = new Map(parts.map(part=>[part.id,part]));
  const ordered = hoverStack(["C","LockerBox","A","coll_hull1a","B","B","C"].map(hit),byId);
  assert.deepEqual(ordered.map(p=>p.id),["b","lockerbox","a","coll_hull1a","c"]);
  applyDisplay(model,categories,new Set(["b"]),settings);
  assert.equal(widgets.get("object:sensorsystem1").layers.mask,0);
  assert.ok(widgets.get("object:weaponsystem1").layers.isEnabled(previewLayer.widget));
});

test("scenario previews select mod overrides and inline appearances without a mission declaration",async()=>{
  const catalog=new Catalog(),docs=new Map();
  catalog.sourceRanks=new Map([["Workspace",0],["Vanilla",1]]);
  for(const source of ["Vanilla","Workspace"]) {
    const rel="vessels/demo.ini",uri="file:///"+source+"/"+rel;
    const doc=parse("[General]\nUnitType=Vessel\n[Models]\nResourcesMesh="+source+"\n[Variant1]\n[Variant2]\nLiveryTexture=custom");
    catalog.add({uri,rel,source},doc);docs.set(uri,doc);
  }
  const scene=await selectEntity({uri:"file:///missions/demo.ini",text:"",shotUnit:"demo",appearance:"Variant2",scenarioPreview:"model"},
    catalog,new Materials(uri=>docs.get(uri)));
  assert.match(scene.sourceText,/ResourcesMesh=Workspace/);
  assert.equal(scene.appearance,"Variant2");
  assert.equal(paintTexture(scene.paint,"models",true),"custom");
});

test("entity picker resolves each scenario declaration and its own squadron or variant", async () => {
  const catalog = new Catalog(), docs = new Map();
  function add(rel: string,text: string) {
    const uri = "file:///content/"+rel, doc=parse(text);
    catalog.add({uri,rel,source:"Workspace"},doc); docs.set(uri,doc);
  }
  add("aircraft/plane.ini","[General]\nUnitType=Aircraft\n[Models]\nResourcesMesh=airframe");
  add("vessels/ship.ini","[General]\nUnitType=Vessel\n[Models]\nResourcesMesh=hull");
  add("aircraft/plane_squadrons.ini","[Default]\nResourcesLiveryFolder=aircraft/paint\n[Squadron1]\nLiveryTexture=one\n[Squadron2] # Second squadron\nLiveryTexture=two");
  const materials = new Materials(uri=>docs.get(uri));
  const request = {text:"[Taskforce1Vessel1]\nType=ship\n[Taskforce2Aircraft1]\nType=plane\nSquadronReference=Squadron2",uri:"file:///content/missions/demo.ini"};
  const ship = await selectEntity(request,catalog,materials);
  assert.equal(ship.entities.length,2);
  assert.match(ship.sourceText,/ResourcesMesh=hull/);
  const plane = await selectEntity({...request,entity:"Taskforce2Aircraft1"},catalog,materials);
  assert.match(plane.sourceText,/ResourcesMesh=airframe/);
  assert.equal(plane.appearance,"Squadron2");
  assert.equal(paintTexture(plane.paint,"models",true),"aircraft/paint/two");
  const first = await selectEntity({...request,entity:plane.entity,appearance:"Squadron1"},catalog,materials);
  assert.equal(paintTexture(first.paint,"models",true),"aircraft/paint/one");
});

test("repeat expansion retains distinct model instances and nested local transforms",()=>{
  const text = "[Models]\nResourcesMesh=hull\n[Submodels]\nSubmodel1=Pivot\n#!repeat i=1|2\nSubmodel_{i}=Part{i}\n#!end\n[Pivot]\nMesh=Dummy\nRotation=0,90,0\n#!repeat i=1|2 z=2|4\n[Part{i}]\nMesh=shared\nParent=Pivot\nPosition=0,0,{z}\n#!end";
  const warnings=new Set<string>();
  const parts=entityParts(expandEntityIni(text),warnings);
  assert.deepEqual(parts.map(({mesh})=>mesh.value),["hull","Dummy","shared","shared"]);
  assert.deepEqual(parts[3].part.position,[0,0,4]);
  assert.equal(parts[3].part.parent,"pivot");
  assert.deepEqual([...warnings],[]);
  const {model}=assembledEntity({parts:parts.map(p=>p.part),geometry:[],textures:[],warnings:[]},new LoadingManager());
  const nested = model.getObjectByName("Part2");
  assert.equal(nested.parent.name,"Pivot");
  assert.ok(nested.getWorldPosition(new Vector3()).distanceTo(new Vector3(-4,0,0))<1e-6);
});

test("sphere colliders use their scaled in-game size and keep their full extents",()=>{
  function sphere(id: string, scale: Vector, parent?: string): EntityPart {
    return {id,name:id,parent,scale,primitive:"sphere",collider:true,visible:true,position:[0,0,0],rotation:[0,0,0]};
  }
  const parts = [sphere("small",[0.04,0.04,0.04]),sphere("nested",[-0.025,0.025,0.025],"mount"),
    sphere("large",[0.2,0.2,0.2]),sphere("oversized",[2,2,2]),sphere("flat",[0,0,0]),
    {...sphere("mount",[4,2,1]),primitive:undefined}];
  const {model} = assembledEntity({parts,geometry:[],textures:[],warnings:[]},new LoadingManager());
  const surface = (name: string) => model.getObjectByName(name).children[0] as Mesh;
  const triangles = (name: string) => surface(name).geometry.getAttribute("position").count / 3;
  assert.deepEqual(["small","nested","large","oversized","flat"].map(triangles),[8,32,128,128,8]);
  const size = new Box3().setFromObject(surface("nested"),true).getSize(new Vector3());
  assert.ok(size.distanceTo(new Vector3(0.1,0.05,0.025)) < 1e-6);
});

test("editing a transform moves the existing collider without replacing its geometry",()=>{
  const doc = expandEntityIni("[Models]\nMesh=hull\n[Colliders]\nCollider1=Part\n[Part]\nCollider=Sphere");
  const scene = {parts:entityParts(doc,new Set()).map(p=>p.part),objects:[],geometry:[],textures:[],warnings:[]};
  const view = assembledEntity(scene,new LoadingManager()), original=view.surfaces.get("part").geometry;
  const edit=structuredClone(scene);
  edit.parts[1].position=[1,2,3];
  assert.ok(patchEntity(view,scene,edit));
  assert.equal(view.surfaces.get("part").geometry,original);
  assert.deepEqual(view.nodes.get("part").position.toArray(),[-1,2,3]);
  edit.parts[1].scale=[2,2,2];
  assert.equal(patchEntity(view,scene,edit),false);
});

test("preview links retain source headers through repeats and inheritance",async()=>{
  const uri="file:///aircraft/base.ini", derived="file:///aircraft/derived.ini";
  const text="[Models]\nResourcesMesh=hull\n[Submodels]\nSubmodel1=Part2\n[Colliders]\nCollider1=Tip\n#!repeat i=1|2\n[Part{i}]\nMesh=part\n#!end\n[Tip]\nCollider=Sphere";
  const catalog=new Catalog(), doc=parse(text);
  catalog.add({uri,rel:"aircraft/base.ini",source:"Workspace"},doc);
  const merged=await entityDocument("#!copy aircraft/base.ini\n\n[Tip]\nScale=1,1,1",derived,catalog,new Materials(()=>doc));
  const sources=entityParts(merged,new Set()).map(p=>p.part.source);
  assert.deepEqual(sources,[{uri,line:0,header:"Models"},{uri,line:7,header:"Part{i}"},{uri:derived,line:2,header:"Tip"}]);
  assert.deepEqual(sources.map(source=>sourceLocation(source,derived)),["base.ini · line 1","base.ini · line 8","line 3"]);
  assert.deepEqual(expandEntityIni(text,uri).sections.at(-1).source,{uri,line:10,header:"Tip"});
});
test("deck zones use the declared polygon, flight filters and a separate visibility toggle",()=>{
  const doc=parse(["[Models]","Mesh=hull","[FlightDeck]","NumberOfDeckZones=2",
    "DeckTweaksRecoveryParking=True","DeckTweaksClearance=True",
    "[DeckOutline]","NumberOfPoints=3","Point1=0,1,0","Point2=1,1,0","Point3=0,1,1",
    "[DeckZone1]","Type=Parking","Name=Forward parking","NumberOfParkingSpots=1","ParkingSpot1=2,2,2","Edge1Height=12","NumberOfPoints=5",
    "Point1=1,2,1","Point2=4,2,1","Point3=4,2,4","Point4=2,2,2","Point5=1,2,4",
    "[DeckZone2]","Type=Runway","NumberOfPoints=3","Point1=1,2,1","Point2=2,2,2",
    "[DeckZone3]","Type=Deck","NumberOfPoints=3","Point1=0,0,0","Point2=1,0,0","Point3=0,0,1"].join("\n"));
  const parts=entityParts(doc,new Set()).map(p=>p.part);
  const objects=entityObjects(doc,parts), zones=objects.filter(o=>o.zone);
  assert.deepEqual(zones.map(o=>o.system),["Forward parking"]);
  assert.ok(objects.every(o=>!/^DeckOutline$|ParkingSpot/i.test(o.name)));
  const scene={parts,objects,geometry:[],textures:[],warnings:[]};
  const view=assembledEntity(scene,new LoadingManager()), id=zones[0].id, fill=view.widgets.get(id);
  assert.equal(fill.geometry.index.count,9);
  assert.equal(fill.children.length,1);
  assert.deepEqual(fill.position.toArray(),[-1,2,1]);
  assert.ok(fill.material instanceof MeshBasicMaterial);
  assert.equal(fill.material.color.getHex(),0x7fe07f);
  for (const [enabled,hidden] of [[true,false],[false,false],[true,true]] as const) {
    applyDisplay(view.model,new Map(),new Set(hidden ? [id] : []),{
      meshes:true,colliders:false,objects:false,meshWireframe:false,colliderWireframe:false,deckZones:enabled});
    for (const node of [fill,...fill.children]) assert.equal(node.layers.isEnabled(previewLayer.zone),enabled && !hidden);
  }
});
