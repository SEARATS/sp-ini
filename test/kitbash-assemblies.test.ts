import assert from "node:assert/strict";
import {test} from "node:test";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {assemblyMembers,trackedAssemblies} from "../src/kitbash-assemblies";
import {donorMeshes} from "../src/kitbash-library";
import {KitAssets} from "../src/kitbash-assets";
import {Materials} from "../src/materials";
import {MeshFiles} from "../src/meshes";
import {StockAssets} from "../src/stock-assets";

function hull(name:string,sections:Record<string,string>) {
  const fields=Object.keys(sections).map((key,i)=>"SubModel"+(i+1)+"="+key);
  const blocks=Object.entries(sections).map(([key,fields])=>"["+key+"]\n"+fields);
  const ini=["[Models]","ResourcesRoot="+name,"ResourcesFolder=ships/"+name+"/","ResourcesMesh=hull",
    "[Submodels]",...fields,...blocks].join("\n");
  return donorMeshes({uri:"file:///"+name,rel:"vessels/"+name+".ini",source:"Vanilla"},parse(ini));
}

test("only connected or fitted parts form hull assemblies",()=>{
  const parts=hull("workboat",{
    Rudder:"Mesh=rudder",Propeller:"Mesh=prop",Fish:"Mesh=fish",Nets:"Mesh=nets",
    Hangar_Door_A:"Mesh=panel\nPosition=1,0,0",Hangar_Door_B:"Mesh=panel\nPosition=3,0,0"
  });
  const groups=trackedAssemblies(parts);
  assert.deepEqual(groups.map(g=>g.name),["Hangar"]);
  assert.deepEqual(groups[0].members.map(m=>m.part.assemblyPose[0].position),[[0,0,0],[2,0,0]]);
});

test("nested assemblies preserve helper transforms, donor identity and relative INI placement",async()=>{
  const sections={Frame:"Mesh=frame\nPosition=12,0,0",Pivot:"Parent=Frame\nPosition=0,3,0",
    Door:"Mesh=door\nParent=Pivot\nPosition=0,0,2"};
  const parts=[...hull("one",sections),...hull("two",sections)];
  const catalog=new Catalog();
  for (const p of parts) {
    catalog.kitParts.set(p.id,p);
    p.profile={geometryId:p.id,stackId:p.mesh==="door"?0:1,dimensions:[1,1,1]};
  }
  const groups=trackedAssemblies(parts);
  assert.equal(groups.length,2);
  assert.equal(groups[0].stack,groups[1].stack);
  const child=groups[0].members[1].part;
  assert.deepEqual(assemblyMembers(child,catalog.kitParts).map(m=>m.part.donor),["one","one"]);
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),new StockAssets());
  const {ini}=await assets.get({kind:"assemblyIni",id:child.id});
  assert.match(ini,/NumberOfSubmodels=2/);
  assert.match(ini,/Position=0,3,2/);
  assert.doesNotMatch(ini,/RootMesh=two/);
  child.profile.stackId=5;
  const changed=trackedAssemblies(parts);
  assert.notEqual(changed[0].stack,changed[1].stack);
});
