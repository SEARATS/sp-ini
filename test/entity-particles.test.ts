import assert from "node:assert/strict";
import {test} from "node:test";
import {Points} from "three";
import {entityParticles,type ParticleSystemData} from "../src/entity-particles";
import {particlePreview} from "../src/particle-preview";
import {parse} from "../src/ini";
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
});
