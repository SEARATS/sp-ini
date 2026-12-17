import assert from "node:assert/strict";
import test from "node:test";
import {BoxGeometry} from "three";
import {proportions,shapeDistance} from "../src/kitbash-profile";
import {isBoxMesh,orientedDimensions,simpleShapeTags} from "../src/mesh-shape";
import {rawMesh} from "../src/kitbash-library";
import {meshCategory,meshPartTags} from "../src/kitbash-category";
import {assemblyMembers,meshAssembly} from "../src/kitbash-assemblies";
import {meshStacks} from "../src/kitbash-stacks";
import {packInventory,inventoryParts} from "../src/kitbash-inventory";

test("primitive tags check the actual faces in any orientation",()=>{
  const cube=new BoxGeometry().toNonIndexed().rotateY(.34);
  assert.ok(simpleShapeTags(cube.getAttribute("position").array).includes("Cube"));
  const a=[0,0,0],b=[1,1,0],c=[-1,1,0],d=[0,2,0];
  const face=[...a,...b,...c];
  assert.deepEqual(simpleShapeTags(face),["Simple","Triangle"]);
  assert.deepEqual(simpleShapeTags([...face,...c,...b,...d]),["Simple","Rectangle","Square"]);
  assert.deepEqual(simpleShapeTags([0,0,0,2,0,0,0,1,0,2,1,0,2,0,0,0,1,0]),["Simple","Rectangle"]);
  for (const other of [a,[0,2,1],[0,3,0]])
    assert.deepEqual(simpleShapeTags([...face,...b,...c,...other]),["Simple"]);
  assert.deepEqual(simpleShapeTags([...a,...a,...b]),["Simple"]);
});

test("individual part names respect donor scope and export suffixes",()=>{
  const plane=(mesh:string)=>meshPartTags(rawMesh("aircraft/jet",mesh));
  const ship=(mesh:string)=>meshPartTags(rawMesh("ships/liner",mesh));
  assert.ok(plane("main_gear_truck_1").includes("Landing gear"));
  assert.ok(!plane("main_gear_truck_1").includes("Vehicles"));
  assert.ok(plane("jet_fuel_tanks").includes("Fuel tanks"));
  assert.ok(!plane("jet_fuel_tanks").includes("Storage tanks"));
  assert.ok(!plane("jet_fuel_tank_pylon").includes("Fuel tanks"));
  assert.ok(plane("jet_afterburner").includes("VFX"));
  assert.ok(plane("crew_seat").includes("Seats"));
  assert.ok(ship("liner_trans_d_lod1").includes("Transparent details"));
  assert.ok(ship("liner_signals").includes("Signal flags"));
  assert.ok(ship("liner_emblem").includes("Decals"));
  assert.ok(!ship("cargo_volume_2x1").includes("Cargo"));
  assert.ok(!ship("liner_sail").includes("Submarine sails"));
  assert.ok(meshPartTags(rawMesh("ships/test_ss_boat","sail1")).includes("Submarine sails"));
});

test("optional near-duplicate stacks keep exact references, distinct components and hierarchies",()=>{
  const part=(donor:string,name:string,id:string,dims:number[],triangles=196,count=1)=>({
    ...rawMesh("ships/"+donor,donor+"_"+name),profile:{geometryId:id,dimensions:dims,triangles,stackId:["a","b"].includes(id)?0:undefined},pickCount:count
  });
  const a=part("aliya","ciws_gun","a",[.040996,.031201,.015348]);
  const b=part("iowa","ciws_gun","b",[.040996,.031198,.015343]);
  const mount=part("iowa","ciws_mount","mount",a.profile.dimensions);
  const large=part("large","ciws_gun","large",[1,1,1]);
  const different=part("other","ciws_gun","other",a.profile.dimensions,40);
  const hierarchy={...b,pickCount:2};
  const refs=[a,mount,b,{...b,id:"another"},large,different,hierarchy];
  assert.equal(meshStacks(refs,false).length,6);
  const stacks=meshStacks(refs,true);
  assert.deepEqual(stacks.map(s=>s.length),[3,1,1,1,1]);
  assert.deepEqual(stacks[0].map(r=>r.id),[a.id,b.id,"another"]);
});

test("pier crane members stay within the selected resource and source",()=>{
  const root="scenery/ammo_storage_temporary/ammo_storage_temporary";
  const crane=rawMesh(root,"ammo_storage_temporary_cranes"),rail=rawMesh(root,"ammo_storage_temporary_trans");
  const setupRail=rawMesh(root+"_pier setup",rail.mesh),cargo=rawMesh(root,"ammo_storage_temporary_cargo");
  const parts=[setupRail,{...rail,source:"Local demo"},cargo,rail,crane];
  assert.equal(meshAssembly(cargo),undefined);
  assert.equal(meshAssembly(setupRail)?.name,"Pier crane");
  for (const member of [crane,rail]) assert.deepEqual(assemblyMembers(member,parts).map(m=>m.part),[crane,rail]);
});

test("stock component tags distinguish the part from nearby equipment and effects",()=>{
  for (const [mesh,tag] of [
    ["ara_cl_belgrano_152mm_barrel_2","Barrel"],["ara_dd_gearing_fram2_127mm_barrels","Barrel"],
    ["ara_cl_belgrano_boats_d","Boats"],["civ_fv_fishingboat_a","Boats"],
    ["civ_fv_crabboat_coll_hull1","Collider"],["Colliders/hull","Collider"],
    ["ship_funnel","Funnel"],["ship_rudder_left_d","Rudder"],["ship_prop_l01","Prop"],["plane_prop_disc_lod2","Prop"]
  ]) assert.ok(meshPartTags(rawMesh("ships/unit",mesh)).includes(tag));
  for (const name of ["boat_hangars","gun_barrel_netting","ship_propwash","ship_funnelsmoke","civ_fv_crabboat_lights"])
    assert.equal(meshCategory(rawMesh("ships/unit",name)),undefined);
});

test("cavitation always carries the VFX tag, including dedicated emitter resources",()=>{
  for (const part of [rawMesh("ships/crabboat","civ_fv_crabboat_cavitation"),rawMesh("emitters/cavitation","quad")])
    assert.deepEqual([...meshPartTags(part)].sort(),["Cavitation","VFX"]);
  assert.deepEqual(meshPartTags(rawMesh("ships/crabboat","prop")),["Prop"]);
});

test("environment and variant tags preserve their parent categories and mesh scope",()=>{
  const tags=(root:string,name:string)=>meshPartTags(rawMesh(root,name));
  for (const name of ["HighAltitudeClouds","Overcast_Bottom","Overcast_Top"]) assert.deepEqual(tags("environment/skyspheregeo",name),["Clouds","VFX"]);
  assert.deepEqual(tags("environment/skyspheregeo","SkySpereGeo"),[]);
  for (const name of ["plan_ssn_han_emergencyblow","es_ssk_delfin_emergency_blow"]) assert.deepEqual(tags("ships/unit",name),["Emergency blow","VFX"]);
  assert.deepEqual(tags("ships/unit","es_ssk_delfin_bubbles"),["Bubbles","VFX"]);
  for (const name of ["civ_fv_crabboat_funnelsmoke","ship_funnelsmoke02","Funnel_Smoke"]) assert.deepEqual(tags("ships/unit",name),["Funnel smoke","VFX"]);
  assert.deepEqual(tags("environment/unit","LightshaftPlane"),["Lights"]);
  assert.deepEqual(tags("terrain/unit","pine_trees"),["Trees","Vegetation"]);
  assert.deepEqual(tags("ships/unit","civ_fv_fishingboat_b_boats_d"),["Boats","Damage model"]);
  assert.deepEqual(tags("aircraft/unit","usn_a-4b_d1"),["Damage model"]);
  for (const name of ["nor_airfield_1_buildings","pg_filler_warehouses","hospital","school","military_port_3_piers","module_industry_buildings_2_brown"])
    assert.ok(tags("scenery/unit",name).includes("Static installations"));
  for (const name of ["autogen_SEA_highrise_4_lod_1","autogen_SEA_medium_city_4","autogen_SEA_hut_6_blue","older_residential","autogen_offices_10","housing_8","UK/Farmland/autogen_UK_house_4 (5)"])
    assert.deepEqual(tags("scenery/autogen/unit",name),["Terrain buildings"]);
  for (const mesh of ["autogen_SEA_large_2 (24)","Highest Urban Density Tile (1)/Building 1 (mesh LODs auto handled, NAME: somemesh_lod123)","old_downtown (8)","hall2","autogen_PG_blockhouse_12","market_large","highrise_24_stores"])
    assert.ok(tags("scenery/autogen/autogen_ne_cities",mesh).includes("Terrain buildings"));
  assert.deepEqual(tags("scenery/autogen/autogen_ne_cities","ne_tree_2"),["Trees","Vegetation"]);
  assert.deepEqual(tags("ground objects/civ_comm_buildings","civ_comm_buildings_dishes"),[]);
  for (const name of ["arg_dagger_serial","fr_sa350_serial_lod1","SerialNumber"]) assert.deepEqual(tags("aircraft/unit",name),["Serial number","Decals"]);
  assert.deepEqual(tags("aircraft/unit","serial_d_1"),["Damage model","Serial number","Decals"]);
  assert.deepEqual(tags("terrain/unit","runway_decal"),["Decals","Airfields","Runways"]);
  assert.deepEqual(tags("ships/unit","mast_antenna_stbd"),["Masts","Antennas"]);
  assert.deepEqual(tags("aircraft/unit","canopy_glass_d1"),["Damage model","Canopies","Glass"]);
  assert.deepEqual(tags("aircraft/unit","gear_actuator_l"),["Actuators","Landing gear"]);
  assert.deepEqual(tags("ships/unit","reduction_gear"),[]);
  assert.deepEqual(tags("aircraft/unit","arg_e111_nose_gear_wheel"),["Landing gear","Wheels"]);
  assert.deepEqual(tags("aircraft/unit","arg_e111_wheelwells"),["Landing gear","Wheel wells"]);
  assert.deepEqual(tags("ground objects/unit","wheel_left"),["Wheels"]);
  assert.deepEqual(tags("aircraft/unit","windshield_glass_d1"),["Damage model","Glass","Windshields"]);
  for (const name of ["usn_sh-3_tailrotor_disc","usn_sh-3_rotorhub","rotor_CCW_blade_a"]) assert.deepEqual(tags("aircraft/unit",name),["Rotors"]);
  assert.deepEqual(tags("scenery/ammo_storage_temporary","ammo_storage_temporary_cranes"),["Cranes"]);
});

test("Crew identifies people independently of their donor and nearby equipment",()=>{
  for (const mesh of ["arg_pucara_crew_lod1","crew01","civ_sailor_b","fr_f1_pilot","usa_m51_turret/usa_m51_crew"])
    assert.equal(meshCategory(rawMesh("models/unit",mesh)),"Crew");
  assert.equal(meshCategory(rawMesh("aircraft/emitters/usn_pilot_a_eject","usn_pilot_a_seated")),"Crew");
  assert.equal(meshCategory(rawMesh("ground objects/wp_b-13_shore_gun","wp_b-13_turret_crew_seats")),undefined);
  assert.equal(meshCategory(rawMesh("models/crew","screw")),undefined);
});

test("part types identify trail effects and globe land meshes",()=>{
  for (const root of ["terrain/3d_globe","terrain/3d_globe_high poly"]) {
    for (const name of ["Alaska-USA","Albania","Algeria"]) assert.equal(meshCategory(rawMesh(root,name)),"Countries");
    assert.equal(meshCategory(rawMesh(root,"water")),undefined);
  }
  for (const suffix of ["1","2","3","4","5","6_fuel"])
    assert.equal(meshCategory(rawMesh("aircraft/emitters/aircraft_trail_fx","aircraft_trail_fx_"+suffix)),"VFX");
  assert.equal(meshCategory(rawMesh("ships/test","Albania")),undefined);
  assert.equal(meshCategory(rawMesh("aircraft/test","fuel_tank")),undefined);
});

test("terrain clutter and permanent installations can be filtered independently",()=>{
  const tags=(scope:string,name:string)=>meshPartTags(rawMesh(scope,name));
  for (const name of ["autogen_SEA_large_2_lod_1","autogen_SEA_large_storage_1","nor_shoretown1_houses2_MeshPart0","bergen_smallhouses_4"])
    assert.deepEqual(tags("scenery/unit",name),["Terrain buildings"]);
  assert.deepEqual(tags("scenery/military_port_1","military_port_1_piers"),["Static installations","Docks & piers"]);
  assert.deepEqual(tags("scenery/pier","pier_chunk_6_crew"),["Crew"]);
  assert.deepEqual(tags("scenery/harbour","harbour_generic_4_trees"),["Trees","Vegetation"]);
  assert.deepEqual(tags("scenery/port","container_port_small_containers"),["Containers"]);
  assert.deepEqual(tags("ships/carrier","ship_hangar"),["Hangars"]);
  assert.deepEqual(tags("ground objects/wp_sam_site_sa-5","wp_sa5_site_buildings"),["Static installations","Air defense sites"]);
  const site={...rawMesh("ground objects/unit","base"),role:"Body" as const,landSubtype:"SAM"};
  assert.deepEqual(meshPartTags(site),["Static installations","Air defense sites"]);
  assert.deepEqual(meshPartTags({...site,groundVehicle:true}),[]);
});

test("part tags respect donor context and overlapping details",()=>{
  const tags=(scope:string,name:string)=>meshPartTags(rawMesh(scope,name));
  assert.deepEqual(tags("aircraft/unit","nosegear_door_l"),["Doors","Landing gear"]);
  assert.deepEqual(tags("aircraft/unit","usn_sh-3_blade_5"),["Rotors"]);
  assert.deepEqual(tags("ships/unit","prop_blade_5"),[]);
  assert.deepEqual(tags("aircraft/unit","canopyglass"),["Canopies","Glass"]);
  assert.deepEqual(tags("aircraft/unit","wing_outer_l"),["Wings"]);
  assert.deepEqual(tags("ships/unit","elevator_1_deck"),["Decks","Deck elevators"]);
  assert.deepEqual(tags("ships/unit","hullnumber_2"),["Hull numbers","Decals"]);
  assert.deepEqual(tags("ships/unit","animatedflag"),["Flags"]);
  assert.deepEqual(tags("aircraft/unit","smokeemitter"),["Smoke","VFX"]);
  assert.deepEqual(tags("aircraft/unit","engine_fire_l"),["Fire","VFX"]);
});

test("box tags require six closed faces and survive rotation and reversed winding",()=>{
  const mesh=new BoxGeometry(6,1,0.25).rotateZ(0.7).rotateX(-0.3).toNonIndexed();
  const positions=Array.from(mesh.getAttribute("position").array);
  assert.ok(isBoxMesh(positions));
  assert.ok(isBoxMesh(positions.slice().reverse()));
  const missingFace=positions.slice();
  missingFace.splice(0,9,...positions.slice(9,18));
  assert.equal(isBoxMesh(missingFace),false);
  assert.equal(isBoxMesh(positions.map((v,i)=>i%3===2?0:v)),false);
});

test("rotated sheets and solid bars preserve their proportions and similarity ranking",()=>{
  const bar=new BoxGeometry(12,2,1).rotateX(0.7).rotateY(-0.4).toNonIndexed();
  const dims=orientedDimensions(bar.getAttribute("position").array);
  assert.deepEqual(proportions(dims),["Long","Thin"]);
  assert.ok(shapeDistance(dims,[12,2,1]) < shapeDistance(dims,[4,4,4]));
  const sheet=[0,0,0,2,2,0,0,0,2,2,2,0,2,2,2,0,0,2];
  assert.ok(proportions(orientedDimensions(sheet)).includes("Flat panel"));
  assert.ok(!proportions([12,2,0.01]).includes("Flat panel"));
});

test("packed inventory keeps shape tags scoped to each mesh",()=>{
  const a=rawMesh("models/test","antenna"),b=rawMesh("models/test","dish");
  a.shapeTags=["Simple","Box","Rectangular prism"];
  a.profile={dimensions:[6,1,0.25],geometryId:"example"};
  const rows=[...inventoryParts(packInventory([a,b],{}).groups)];
  assert.deepEqual(rows[0].shapeTags,a.shapeTags);
  assert.equal(rows[1].shapeTags,undefined);
  assert.deepEqual(rows[0].profile,a.profile);
  assert.equal(rows[1].profile,undefined);
});

test("individual fittings and aircraft details get contextual tags",()=>{
  const tags=(mesh:string,scope="ships/example")=>meshPartTags(rawMesh(scope,mesh));
  assert.deepEqual(tags("example_inflatable02"),["Boats","Inflatable boats"]);
  assert.deepEqual(tags("example_navigationlights"),["Lights","Navigation lights"]);
  assert.deepEqual(tags("example_hangardoor_l"),["Doors","Hangar doors"]);
  assert.deepEqual(tags("example_vds_winch"),["Winches"]);
  assert.deepEqual(tags("example_emblem_flipped"),["Emblems","Decals"]);
  assert.deepEqual(tags("example_fish","ships/crab_boat"),["Fishing gear"]);
  assert.deepEqual(tags("example_fish"),[]);
  assert.deepEqual(tags("example_airbreak_4","aircraft/example"),["Air brakes"]);
  assert.deepEqual(tags("example_canopyframe","aircraft/example"),["Canopies","Canopy frames"]);
  assert.deepEqual(tags("example_wheel_well","aircraft/example"),["Landing gear","Wheel wells"]);
  assert.deepEqual(tags("example_alerion_l","aircraft/example"),["Ailerons"]);
  assert.deepEqual(tags("example_tail_hook","aircraft/example"),["Arresting hooks"]);
});

test("authored section labels refine individual ship mesh tags",()=>{
  const lights=rawMesh("ships/workboat","workboat_lights");
  assert.deepEqual(meshPartTags({...lights,section:"Nav_Lights"}),["Lights","Navigation lights"]);
  assert.deepEqual(meshPartTags(lights),["Lights"]);
  assert.deepEqual(meshPartTags(rawMesh("ships/boat","civ_fv_sterntrawler_b_nets")),["Netting","Fishing gear"]);
  assert.deepEqual(meshPartTags(rawMesh("ships/unit","unit_hangar_ceilings")),["Hangar ceilings","Hangars"]);
});
