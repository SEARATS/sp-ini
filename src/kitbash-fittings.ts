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

// These are sibling roots, each of which may already have its own subtree.
register("Silex Launcher","wp_bpk_udaloy_early_silex_","launcher","launchers");
register("Hangar","wp_em_sovremenny_hangar","","_interior");
for (const ship of ["knm_ffg_oslo","knm_fs_sleipner"])
  register("Terne Arm",ship+"_terne_","arm","hatch_l1","hatch_l2","hatch_r1","hatch_r2");
for (const ship of ["jmsdf_dd_takatsuki","jmsdf_dd_yamagumo"])
  register("VDS Winch",ship+"_vds_","winch","door_l","door_r");
for (const ship of ["wp_skr_krivak1","wp_skr_krivak2","wp_bpk_kashin_mod"])
  register("VDS Winch",ship+"_vds_","winch","door");
for (const ship of ["wp_bpk_kara","wp_rkr_slava"])
  register("VDS Winch",ship+"_vds_","winch","door","interior");
for (const ship of ["wp_bpk_udaloy_early","wp_rkr_kirov"])
  register("VDS Winch",ship+"_vds_","winch","actuator","door","interior");
for (const ship of ["usn_ff_knox","usn_ff_knox_72","es_ffg_baleares"])
  register("VDS Winch",ship+"_vds_","winch","interior","hatch1","hatch_l","hatch_r");
register("VDS Winch","rn_ff_leander_vds_","winch","actuator_1","actuator_2");
register("VDS Winch","wp_pkr_moskva_vds_","winch","actuator");
register("VDS Winch","wp_takr_kiev_vds_","winch","actuator","door_l","door_r");

for (const ship of ["ara_cl_belgrano","ara_cv_veinticondo_de_mayo"])
  register("DA-02 antenna",ship+"_da-02","_mount","_radar");
register("Type 967/968 antenna","rn_ff_broadsword_type967_968","_base","");
register("Platform & rails","civ_ms_andizhan_gunplatform","","_trans");
register("Mk141 mount","usn_avp_barnegat_mod_mk141","_mount","","_trans");
// The alternate post base is hidden in the variants that show this post.
register("Strut Pair antenna","wp_bpk_udaloy_early_strut_pair","_post","");
register("Mk23 antenna","usn_dd_spruance_","early_mk23_tas_base","mk23_tas");

const hatchAnchors=new Set(["wp_bpk_kara_silex_launcher","wp_bpk_kresta2_silex_launcher",
  "wp_em_sovremenny_sunburn_launcher","wp_ptg_tarantul_topsail","wp_ptg_tarantul_re_topsail"]);
export function fittingLabel(anchor:{mesh:string;section:string},children:{part:{section:string}}[]) {
  const hatches=hatchAnchors.has(anchor.mesh.toLowerCase()) && children.length && children.every(c=>/hatch/i.test(c.part.section));
  return anchor.section.replaceAll("_"," ")+(hatches?" · hatches only":"");
}

export function hullFittings<T extends {part:{mesh:string;section:string}}>(rows:T[]) {
  const byMesh=new Map<string,T>();
  for (const row of rows) {
    const mesh=row.part.mesh.toLowerCase();
    // With more than one instance we cannot infer which sibling goes with which.
    byMesh.set(mesh,byMesh.has(mesh)?undefined:row);
  }
  const result:{name:string;members:T[]}[]=[];
  // The two instances reuse one mesh. The authored section distinguishes them.
  const stem="wp_bpk_udaloy_early_cross_sword";
  for (const [index,end] of [["1","fwd"],["2","aft"]]) {
    const post=byMesh.get(stem+"_post_"+end),platform=byMesh.get(stem+"_platform_"+end);
    if (!post || !platform) continue;
    const heads=rows.filter(r=>r.part.mesh.toLowerCase()===stem && r.part.section.toLowerCase()==="cross_sword_"+index);
    if (heads.length===1) result.push({name:"Cross Sword "+index,members:[heads[0],post,platform]});
  }
  for (const key of byMesh.keys()) {
    const fitting=fittings.get(key);
    if (!fitting) continue;
    const members=fitting.meshes.map(mesh=>byMesh.get(mesh));
    if (members.every(Boolean)) result.push({name:fitting.name,members});
  }
  return result;
}
