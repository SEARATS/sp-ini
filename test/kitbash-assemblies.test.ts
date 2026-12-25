import assert from "node:assert/strict";
import {test} from "node:test";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {assemblyMembers,assemblyMetadata,assemblyType,matchesTags,trackedAssemblies} from "../src/kitbash-assemblies";
import {donorMeshes} from "../src/kitbash-library";
import {KitAssets,assemblyBoundsKey} from "../src/kitbash-assets";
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

test("assembly categories collapse individual names and the early size key preserves placement",()=>{
  assert.equal(assemblyType("Port hangar 1"),assemblyType("Starboard hangar 2"));
  assert.equal(assemblyType("Pier crane"),assemblyType("Boat davit"));
  assert.notEqual(assemblyType("Deck elevator"),assemblyType("Hangar"));
  const [group]=trackedAssemblies(hull("bay",{
    Hangar_Door_A:"Mesh=left\nPosition=0,0,0",Hangar_Door_B:"Mesh=right\nPosition=2,0,0"
  }));
  const parts=group.members.map(m=>m.part);
  const early=assemblyBoundsKey(parts,false);
  for (const part of parts) part.profile={geometryId:part.id,dimensions:[1,1,1]};
  assert.equal(assemblyBoundsKey(parts,false),early);
  assert.notEqual(assemblyBoundsKey(parts),early);
  parts[1].assemblyPose[0].position[0]+=1;
  assert.notEqual(assemblyBoundsKey(parts,false),early);
});

test("assembly filters use every member without detaching matching parts",()=>{
  const [group]=trackedAssemblies(hull("workboat",{
    Hangar_Door_A:"Mesh=panel\nPosition=1,0,0",Hangar_Door_B:"Mesh=panel\nPosition=3,0,0"
  }));
  Object.assign(group.members[0].part,{mesh:"canvas",meshSize:1,nations:["Norway"],shapeTags:["Box"]});
  Object.assign(group.members[1].part,{mesh:"lights",meshSize:3,nations:["Norway"],systemTags:["Lighting"]});
  const tags=assemblyMetadata(group);
  assert.deepEqual(tags.assemblyType,["Hangars"]);
  assert.deepEqual(tags.nations,["Norway"]);
  assert.deepEqual(tags.shapeTags,["Box"]);
  assert.deepEqual(tags.systemTags,["Lighting"]);
  assert.ok(matchesTags(tags.memberTypes,{include:["Lights","Seats"],exclude:[]}));
  assert.ok(!matchesTags(tags.memberTypes,{include:["Lights"],exclude:["Canvas"]}));
  assert.equal(group.members.length,2);
});

test("only connected or fitted parts form hull assemblies",()=>{
  const parts=hull("workboat",{
    Rudder:"Mesh=rudder",Propeller:"Mesh=prop",Fish:"Mesh=fish",Nets:"Mesh=nets",
    Hangar_Door_A:"Mesh=panel\nPosition=1,0,0",Hangar_Door_B:"Mesh=panel\nPosition=3,0,0"
  });
  const groups=trackedAssemblies(parts);
  assert.deepEqual(groups.map(g=>g.name),["Hangar"]);
  assert.deepEqual(groups[0].members.map(m=>m.part.assemblyPose[0].position),[[0,0,0],[2,0,0]]);
});

test("rigidly rotated openings stack but changing panel separation splits them",()=>{
  const parts=["2,0,0","0,0,-2","0,0,-3"].flatMap((position,i)=>{
    const rows=hull("bay"+i,{
      Hangar_Door_A:"Mesh=left\nPosition=0,0,0",Hangar_Door_B:"Mesh=right\nPosition="+position
    });
    for (const p of rows) p.profile={geometryId:p.mesh,dimensions:[1,1,1]};
    return rows;
  });
  const [a,b,c]=trackedAssemblies(parts);
  assert.equal(a.stack,b.stack);
  assert.notEqual(b.stack,c.stack);
});

test("reviewed fittings require an unambiguous set of sibling meshes on one hull",()=>{
  const frame="Mesh=usn_dd_gearing_fram2_mod_canvas_support";
  const canvas="Mesh=usn_dd_gearing_fram2_mod_canvas";
  const parts=hull("awning",{Frame:frame+"\nPosition=2,0,1",Canvas:canvas+"\nPosition=2,1,1"});
  const [group]=trackedAssemblies(parts);
  assert.equal(group.name,"Canvas awning");
  assert.deepEqual(group.members.map(m=>m.part.assemblyPose[0].position),[[0,0,0],[0,1,0]]);
  assert.deepEqual(trackedAssemblies([...hull("one",{Frame:frame}),...hull("two",{Canvas:canvas})]),[]);
  assert.deepEqual(trackedAssemblies(hull("ambiguous",{Frame:frame,Canvas:canvas,Spare:canvas})),[]);
  const linked=hull("linked",{Frame:frame,Anchor:"Mesh=anchor",Canvas:canvas+"\nParent=Anchor"});
  assert.deepEqual(trackedAssemblies(linked).map(g=>g.name),["Anchor"]);
});

test("parked aircraft keep their glazing separate from other deck and hangar meshes",()=>{
  const parts=hull("carrier",{
    Body:"Mesh=wp_cv_orel_ka-27",Glass:"Mesh=wp_cv_orel_ka-27_cockpit",
    Below:"Mesh=wp_cv_orel_ka-27_hangar",BelowGlass:"Mesh=wp_cv_orel_ka-27_cockpit_hangar",
    Canopies:"Mesh=wp_cv_orel_canopies"
  });
  assert.deepEqual(trackedAssemblies(parts).map(g=>g.members.map(m=>m.part.section)),[["Body","Glass"],["Below","BelowGlass"]]);
});

test("hangar openings stay independent and do not absorb the elevator",()=>{
  const sections:Record<string,string>={Hangar:"Mesh=room",Hangar_Elevator_L:"Mesh=lift"};
  for (const side of ["l","r"]) for (const section of ["hangar_hatch_1","hangar_hatch_2","hangar_door_1","hangar_door_2","hatch_actuator"])
    sections[section+"_"+side]="Mesh=wp_bpk_udaloy_early_"+section+"_"+side;
  const groups=trackedAssemblies(hull("two_bays",sections));
  assert.equal(groups.length,2);
  for (const [i,side] of ["l","r"].entries()) {
    assert.equal(groups[i].members.length,5);
    assert.ok(groups[i].members.every(m=>m.part.mesh.endsWith("_"+side)));
  }
});

test("a fitted hangar interior includes its paired doors but excludes loose cargo",()=>{
  const [group]=trackedAssemblies(hull("bay",{
    Hangar_Interior:"Mesh=interior",Hangar_Door_L:"Mesh=left",Hangar_Door_R:"Mesh=right",Hangar_Cargo:"Mesh=crate"
  }));
  assert.deepEqual(group.members.map(m=>m.part.mesh),["interior","left","right"]);
});

test("nested assemblies preserve helper transforms, donor identity and relative INI placement",async t=>{
  const sections={Frame:"Mesh=frame\nMaterial=base\nPosition=12,0,0",Pivot:"Parent=Frame\nPosition=0,3,0",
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
  const stock=new StockAssets(),hash="LEHV6nWB2yk8pyo0adR*.7kCMdnj";
  t.mock.method(stock,"placeholder",()=>hash);
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),stock);
  const {ini}=await assets.get({kind:"assemblyIni",id:child.id});
  assert.match(ini,/NumberOfSubmodels=2/);
  assert.match(ini,/\[door\]\nParent=frame\n/);
  assert.match(ini,/Position=0,3,2/);
  assert.doesNotMatch(ini,/RootMesh=two/);
  const positions=Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64");
  Object.assign(assets,{geometry:async()=>({positions,uvs:""})});
  const measured=await assets.get({kind:"assemblyBounds",id:child.id});
  assert.deepEqual(measured.dimensions,[1,4,2]);
  let paints=0;
  Object.assign(assets,{paint:async()=>{paints++;return {maps:[]};}});
  const preview=await assets.get({kind:"subassemblyGeometryThumbnail",id:child.id});
  assert.ok(preview.image);
  const detail=await assets.get({kind:"subassembly",id:child.id});
  assert.equal(detail.members.find(m=>m.part.mesh==="frame").blurHash,hash);
  assert.equal(paints,0);
  const textured=await assets.get({kind:"subassemblyThumbnail",id:child.id});
  assert.ok(textured.image);
  assert.equal(paints,2);
  child.profile.stackId=5;
  const changed=trackedAssemblies(parts);
  assert.notEqual(changed[0].stack,changed[1].stack);
});

test("sibling subtrees preserve placement, descendants and complete assembly export",async()=>{
  const sections={
    Silex_Launcher:"Mesh=wp_bpk_udaloy_early_silex_launcher\nPosition=10,0,0\nRotation=0,90,0",
    Hatch:"Mesh=hatch\nParent=Silex_Launcher\nPosition=0,0,1",
    Silex_Tubes:"Mesh=wp_bpk_udaloy_early_silex_launchers\nPosition=12,0,0\nRotation=0,-90,0",
    Detail:"Mesh=detail\nParent=Silex_Tubes\nPosition=0,0,2"
  };
  const parts=hull("joined",sections),[group]=trackedAssemblies(parts);
  assert.deepEqual(group.members.map(m=>m.part.section),Object.keys(sections));
  assert.deepEqual(group.members[2].part.assemblyPose[0].position,[2,0,0]);
  assert.deepEqual(group.members[3].part.assemblyPose[0].rotation,[0,-90,0]);
  const catalog=new Catalog();
  for (const part of parts) catalog.kitParts.set(part.id,part);
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),new StockAssets());
  const {ini}=await assets.get({kind:"assemblyIni",id:group.members[3].part.id});
  assert.match(ini,/NumberOfSubmodels=4/);
  assert.match(ini,/Rotation=0,90,0/);
  assert.match(ini,/Rotation=0,-90,0/);
  assert.deepEqual(ini.match(/^Parent=.*$/gm),["Parent=RootObject","Parent=wp_bpk_udaloy_early_silex_launcher",
    "Parent=RootObject","Parent=wp_bpk_udaloy_early_silex_launchers"]);
  assert.deepEqual(ini.match(/^Position=.*$/gm),["Position=0,0,0","Position=0,0,1","Position=2,0,0","Position=0,0,2"]);
  const ambiguous=hull("ambiguous",{...sections,Duplicate:sections.Silex_Tubes});
  assert.deepEqual(trackedAssemblies(ambiguous).map(g=>g.members.length),[2,2]);
});

test("hatch-only labels are restricted to verified partial models",()=>{
  const sections={Frame:"Mesh=wp_bpk_kara_silex_launcher",Hatch_A:"Mesh=panel\nParent=Frame"};
  const [partial]=trackedAssemblies(hull("partial",sections));
  assert.equal(assemblyType(partial.name),"Doors & hatches");
  assert.match(partial.name,/hatches only/);
  assert.equal(trackedAssemblies(hull("full",{...sections,Frame:"Mesh=body"}))[0].name,"Frame");
  assert.equal(trackedAssemblies(hull("extra",{...sections,Floor:"Mesh=floor\nParent=Frame"}))[0].name,"Frame");
});

test("library transport keeps per-part overrides and shares only donor and assembly data",async()=>{
  const {packLibrary,libraryParts}=await import("../src/kitbash-inventory");
  const sections={Panel:"Mesh=door",Trim:"Parent=Panel\nMesh=trim\nMaterialTextureDiffuse=red"};
  const parts=[...hull("first",sections),...hull("second",sections)];
  const wire=JSON.parse(JSON.stringify(packLibrary(parts)));
  assert.equal(wire.donors.length,2);
  assert.equal(wire.assemblies.length,2);
  const decoded=libraryParts(wire);
  assert.deepEqual(decoded,JSON.parse(JSON.stringify(parts)));
  assert.equal(decoded[1].assembly,decoded[2].assembly);
  assert.notEqual(decoded[1].assembly,decoded[4].assembly);
});

test("prefab scales are world-relative through helpers while INI overrides stay local",async t=>{
  const parts=hull("scene",{
    Frame:"Mesh=frame",Pivot:"Parent=Frame\nPosition=0,1,0",
    Panel:"Mesh=panel\nParent=Pivot\nPosition=0,0,2",
    Trim:"Mesh=trim\nParent=Panel\nScale=2,2,2"
  });
  const catalog=new Catalog(),stock=new StockAssets();
  for (const part of parts) catalog.kitParts.set(part.id,part);
  stock.directory="fixture";
  t.mock.method(stock,"read",async(kind,_name)=>{
    assert.equal(kind,"MeshHierarchy");
    return [{path:"frame",scale:[.5,.5,.5]},{path:"panel",scale:[.25,.25,.25]},{path:"trim",scale:[10,10,10]}];
  });
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),stock);
  const {ini}=await assets.get({kind:"assemblyIni",id:parts[3].id});
  assert.deepEqual(ini.match(/^Scale=.*$/gm),["Scale=0.5,0.5,0.5","Scale=0.5,0.5,0.5","Scale=2,2,2"]);
  assert.deepEqual(ini.match(/^Parent=.*$/gm),["Parent=RootObject","Parent=frame","Parent=panel"]);
  assert.match(ini,/Position=0,1,2/);
  Object.assign(assets,{geometry:async()=>({positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64")})});
  const {members}=await assets.get({kind:"subassembly",id:parts[1].id});
  assert.deepEqual(members[2].chain.map(n=>n.scale[0]),[.5,1,.5,2]);
  const {dimensions}=await assets.get({kind:"assemblyBounds",id:parts[1].id});
  assert.deepEqual(dimensions,[.5,1,1]);
});

test("copied mounts use the renamed parent and do not apply its yaw twice",async()=>{
  const parts=hull("mounts",{
    Base:"Mesh=turret\nPosition=12,0,0",Pivot:"Mesh=turret\nParent=Base\nRotation=0,90,0",
    Launcher:"Mesh=box\nParent=Pivot\nPosition=0,0,1\nRotation=-15,0,0"
  });
  const catalog=new Catalog();
  for (const part of parts) catalog.kitParts.set(part.id,part);
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),new StockAssets());
  const {ini}=await assets.get({kind:"assemblyIni",id:parts.at(-1).id});
  assert.match(ini,/\[turret_2\]\nParent=turret\n/);
  assert.match(ini,/\[box\]\nParent=turret_2\n/);
  assert.match(ini,/Position=0,0,1\nRotation=-15,0,0/);
});
