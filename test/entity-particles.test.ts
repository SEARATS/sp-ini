import assert from "node:assert/strict";
import {test} from "node:test";
import {PerspectiveCamera,Points,Vector2,Vector3} from "three";
import {entityParticles,type ParticleSystemData} from "../src/entity-particles";
import {particlePreview,pickEmitter} from "../src/particle-preview";
import {sectionImage} from "../src/section-preview";
import type {EntityPart} from "../src/entity-model";
import {PNG} from "pngjs";
import {parse,previewSourceRange} from "../src/ini";
import {entityDocument} from "../src/entity-selection";
import {Catalog} from "../src/catalog";
import {Materials} from "../src/materials";
import type {StockAssets} from "../src/stock-assets";

test("particle placement combines INI offsets with the prefab child and shape transforms",async()=>{
  const system:ParticleSystemData={transforms:[{position:[1,2,3],rotation:[0,0,0,1],scale:[1,2,1]}],
    origins:[[1,0,-2]],shapePosition:[0,1,0],shapeRotation:[0,0,0],shapeScale:[1,1,1],
    life:2,rate:5,size:0.01,velocity:[[0,0],[0,0],[0,0]],worldVelocity:false};
  const paths:string[]=[];
  const stock={read:async (_kind,_name,scope)=>{paths.push(scope);return scope==="particles/bubbles" ? [system] : undefined;}} as StockAssets;
  const warnings=new Set<string>();
  const emitters=await entityParticles(parse(`[Particles]
Cavitation=particles/bubbles
CavitationPosition=2,3,4
BowWave=False
PropWash=unknown/wake
FunnelSmoke=None
[Physics]
CavitationNoise=5`),stock,warnings);
  assert.deepEqual(paths,["particles/bubbles","unknown/wake"]);
  assert.equal(warnings.size,1);
  const preview=particlePreview(emitters);
  assert.equal(preview.rows.size,1);
  const {effect,debug,description}=preview.rows.get("Cavitation");
  const points=effect.children[0] as Points;
  const position=points.geometry.getAttribute("position");
  assert.equal(position.count,10);
  assert.deepEqual([position.getX(0),position.getY(0),position.getZ(0)],[-4,7,5]);
  assert.ok(points.geometry.getAttribute("velocity").getZ(0)<0);
  assert.equal(debug.visible,false);
  const markers=debug.getObjectByProperty("type","Points") as Points;
  assert.deepEqual([...markers.geometry.getAttribute("position").array],[-4,7,5]);
  assert.match(description,/5 particles\/s/);
  const camera=new PerspectiveCamera(45,1,0.1,100);
  camera.position.set(-4,7,10);
  camera.updateMatrixWorld();
  const origin=new Vector3(-4,7,5).project(camera), pointer=new Vector2(origin.x,origin.y);
  effect.visible=false;debug.visible=true;
  assert.equal(pickEmitter(preview,camera,pointer,400,400),"particle:Cavitation");
  debug.visible=false;
  assert.equal(pickEmitter(preview,camera,pointer,400,400),undefined);
  const hull:EntityPart={id:"models",name:"Hull",primitive:"box",collider:false,visible:true,
    position:[0,0,0],rotation:[0,0,0],scale:[14,4,16]};
  const md=sectionImage({parts:[hull],geometry:[],textures:[],warnings:[],particles:emitters},
    {id:"particles",roles:new Map()});
  const panels=[...md.matchAll(/data:image\/png;base64,([^)]*)/g)];
  assert.equal(panels.length,2);
  const overview=PNG.sync.read(Buffer.from(panels[0][1],"base64"));
  const alpha=overview.data.filter((_,i)=>i%4===3);
  assert.ok(alpha.includes(95) && alpha.includes(255),"Hull context and emitter overlay should both be visible");
});

test("emitter navigation selects the authored assignment through overrides and repeats",async()=>{
  const uri="file:///vessels/base.ini", derived="file:///vessels/derived.ini";
  const base="[Particles]\n  Cavitation=stock/bubbles\n#!repeat part=FunnelSmoke|BowWave\n{part}=stock/wake\n#!end\n[Other]\nCavitation=other";
  const override="#!copy vessels/base.ini\n[Particles]\nBowWave=custom/wake\nCavitationPosition=0,0,1";
  const catalog=new Catalog(), doc=parse(base);
  catalog.add({uri,rel:"vessels/base.ini",source:"Workspace"},doc);
  const merged=await entityDocument(override,derived,catalog,new Materials(()=>doc));
  const stock={read:async()=>[{}]} as unknown as StockAssets;
  const emitters=await entityParticles(merged,stock,new Set());
  const destinations=emitters.map(({name,source})=>{
    const text=source.uri===uri ? base : override;
    const range=previewSourceRange(text,source);
    assert.ok(range);
    return [name,source.uri,range.line,text.split("\n")[range.line].slice(range.start,range.start+range.length)];
  });
  assert.deepEqual(destinations,[
    ["Cavitation",uri,1,"Cavitation"],["BowWave",derived,2,"BowWave"],["FunnelSmoke",uri,3,"{part}"]
  ]);
  const source=emitters[0].source;
  assert.deepEqual(previewSourceRange("\n"+base,source),{line:2,start:2,length:10});
  assert.equal(previewSourceRange(base.replace("Cavitation=stock/bubbles",""),source),undefined);
});
