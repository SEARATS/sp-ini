// Stock meshes verified together at their authored positions. Each row is a complete
// set, never a prefix match. Other aircraft on the deck can share a single canopy mesh.
const fittings=new Map<string,{name:string;meshes:string[]}>();
function register(name:string,stem:string,...suffixes:string[]) {
  const meshes=suffixes.map(s=>stem+s);
  fittings.set(meshes[0],{name,meshes});
}

register("Canvas awning","usn_dd_gearing_fram2_mod_canvas","_support","");
register("Sail & antennas","usn_ss_balao_guppy_sail","","_antenna_port","_antenna_stbd");
for (const ship of ["usn_cgn_virginia","usn_ddg_coontz"])
  register("Datalink antenna",ship+"_syr1","","_trans");

// Each opening has its own pair of leaves. The elevator below is a separate object.
for (const side of ["l","r"])
  register("Hangar doors · "+side.toUpperCase(),"wp_bpk_udaloy_early_",
    "hangar_hatch_1_"+side,"hangar_hatch_2_"+side,"hangar_door_1_"+side,
    "hangar_door_2_"+side,"hatch_actuator_"+side);

register("Parked A-4C","ara_cv_veinticinco_a-4c_","parked","glass_parked");
register("Parked S-2E","ara_cv_veinticinco_s-2e_","parked","windshield_parked");
for (const ship of ["cv_centaur","cvs_invincible"])
  register("Sea King · hangar","rn_",ship+"_sea_king","sea_king_cockpit");
for (const ship of ["wp_cv_orel","wp_takr_kiev"]) {
  register("Ka-27 · deck",ship+"_ka-27","","_cockpit");
  register("Ka-27 · hangar",ship+"_ka-27","_hangar","_cockpit_hangar");
}

export function hullFittings<T extends {part:{mesh:string}}>(rows:T[]) {
  const byMesh=new Map<string,T>();
  for (const row of rows) {
    const mesh=row.part.mesh.toLowerCase();
    // With more than one instance we cannot infer which sibling goes with which.
    byMesh.set(mesh,byMesh.has(mesh)?undefined:row);
  }
  const result:{name:string;members:T[]}[]=[];
  for (const key of byMesh.keys()) {
    const fitting=fittings.get(key);
    if (!fitting) continue;
    const members=fitting.meshes.map(mesh=>byMesh.get(mesh));
    if (members.every(Boolean)) result.push({name:fitting.name,members});
  }
  return result;
}
