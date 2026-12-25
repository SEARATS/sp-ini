import {field,sectionGroup,type IniSection} from "./ini";

export const dllProfiles={
  anchorChainPack:"ACPackSettings", amphibs:"Amphibs", airdrop:"Airdrop", boatOps:"BoatOps",
  deckTweaks:"DeckTweaks", deckpark:"Deckpark", unrep:"UNREP", spacewar:"Spacewar",
  crimeanTom:"CrimeanTom.SeaPower", keel:"SeaPowerKeel", observer:"Observer", ooda:"OODA"
} as const;
type Profile=keyof typeof dllProfiles;
export type DllSettings=Partial<Record<Profile,"auto"|"on"|"off">>;
type Kind="text"|"boolean"|"number"|"integer"|"vector2"|"vector3"|"vector4"|"stabilizationMode";
interface Group {profile:Profile;family:string;section:string;fields:Partial<Record<Kind,string>>}
const groups:Group[]=[];
function schema(profile:Profile,family:string,section:string,fields:Group["fields"]) {
  groups.push({profile,family,section,fields});
}

// Named unit sections and the companion INI files that each plugin reads.
schema("amphibs","land_units","Amphibs",{number:"WaterSpeedKnots LengthMeters WaterlineOffsetMeters BoxScaleX BoxScaleY BoxScaleZ",boolean:"WeaponsAfloat"});
schema("boatOps","boat-ops.ini","*",{integer:"StagingCapacity StorageCapacity PreparationSeconds Crews"});
schema("airdrop","airdrop.ini","*",{integer:"CapacityKg MinAltitudeMeters MaxAltitudeMeters MinSpeedKnots MaxSpeedKnots IntervalSeconds"});
schema("deckTweaks","rearm-times.ini","Defaults",{number:"MountSeconds MountSecondsPerKg WeaponTimeMultiplier RefuelFixedSeconds RefuelSecondsPerKg UnloadMultiplier"});
schema("spacewar","spacewar.ini","*",{text:"Role",number:"PerigeeKm ApogeeKm InclinationDeg AscendingNodeDeg PeriapsisArgumentDeg MeanAnomalyDeg"});
schema("spacewar","mission","TaskforceAircraft1",{text:"SpacewarProfile"});
schema("crimeanTom","mission","CrimeanTom",{boolean:"PreloadPlayerOrders",text:"AlliedAIUnits NearbyAIUnits CampaignContract"});
schema("keel","mod metadata","Keel",{text:"Requires LoadTiming StartEarly"});
schema("keel","keel.ini","GameVersions",{});
schema("deckpark","deckpark.ini","GroundUnits",{});
schema("observer","mission","ObserverSpectator",{});
schema("ooda","mission","OODADrill",{});

// Anchor Chain Expansion Pack. @mesh matches a submodel definition in the current INI.
const pack=(family:string,section:string,fields:Group["fields"])=>schema("anchorChainPack",family,section,fields);
pack("vessels","WellDeck",{boolean:"WellDeck DisableAutoDCWhileOperating",number:"MaxFloodingPercent FloodRatePercentPerSecond PumpRatePercentPerSecond",text:"FloodAnimation PumpAnimation"});
pack("vessels","@mesh",{stabilizationMode:"IsStabilized",text:"Stabilization StabilizedSystem"});
for (const section of ["Models","@mesh"]) pack("vessels",section,{text:"CutOutRootMesh CutOutMesh CutOutMeshReverse CutOutScale",vector3:"CutOutPosition CutOutRotation"});
pack("ammunition","General",{boolean:"Retargetable IsAirDecoy"});
pack("ammunition","Guidance",{text:"OptimalTargetDist",boolean:"OptimizeLoftAlt AutoAttackBelowMinAltitude AutoAttackAboveMaxAltitude ShowLowLowRange",number:"MinAttackAltitude MaxAttackAltitude LoLoMaxLaunchRange",integer:"MidCourseCorrection"});
pack("ammunition","AirDecoy",{text:"MapSymbol BodyAxis"});
pack("ammunition","ECM",{text:"JamChance"});
for (const family of ["vessels","aircraft","land_units"]) pack(family,"WeaponSystem1",{text:"SystemGroup OpenSystemAnimation CloseSystemAnimation LoadAmmunitionAnimation",number:"SharedLaunchInterval AirDecoyAutoLaunchDelay AirDecoyHatchCloseDelay",boolean:"PerContainerReload EnableAirDecoy ReloadableWithoutMagazine"});
pack("ammunition","CustomTracers",{boolean:"Enabled WaterRicochet",integer:"EveryNthRound",text:"Color",number:"SizeMultiplier LengthMultiplier Brightness BurnTime"});
pack("hulldamage.ini","HullDamage",{boolean:"UseKeelGroove UseFlyingDebris UseFlyingFragments UseFlyingSubmodels",number:"KeelGrooveWidthMeters KeelGrooveDepthMeters"});
pack("ammunition","Models",{number:"ControlSurfaceFullDeflectionRate ControlSurfaceResponseTime ControlSurfaceMaxAngle"});
pack("ammunition","@mesh",{boolean:"ControlSurface",text:"ControlStages ControlDirection ControlStage"});

pack("ammunition","ExtendedWarhead",{text:"EffectType AirMode SurfaceMode",boolean:"AdaptiveFuze",number:"Caliber"});
pack("ammunition","ExtendedGuidance",{text:"SeekerProfile",number:"SeekerCoastTime SeekerUpdateInterval SeekerRangeResolution"});
pack("ammunition","Particles",{text:"HighSpeedHitDefaultExplosion",boolean:"HighSpeedHitDefaultExplosionUseTargetVelocity"});
pack("ammunition","MissileLaunchControl",{boolean:"Enabled ReplaceInitialFlightPhase TurnoverBraking DelayStage1EffectsUntilTurnoverComplete",
  text:"Profile TurnoverAim ControlEffects",number:"ClearanceDistance TurnoverRate TurnoverTolerance TurnoverBrakeAngle TurnoverBrakeDuration HandoffTime MaxControlTime"});
pack("ammunition","Models",{integer:"NumberOfStages ThermalGlowStartStage",text:"ThermalGlowMaterial",number:"ThermalGlowStartSpeed ThermalGlowFullSpeed ThermalGlowMaxIntensity ThermalGlowHeatUpTime ThermalGlowCoolDownTime ThermalGlowFadeInTime"});
schema("unrep","vessels","UNREP",{number:"AviationFuelCapacityKg AviationFuelKg CargoFuelCapacityKg FoodCapacityKg FoodCapacityMultiplier FoodKg FoodMultiplier FoodUseMultiplier FuelCapacityKg FuelKg SparePartsCapacityMultiplier SparePartsMultiplier SparePartsUseMultiplier WaterCapacityKg WaterCapacityMultiplier WaterKg WaterMultiplier WaterProductionMultiplier"});
schema("unrep","supplies.ini","Defaults",{number:"AviationFuelBaseKg AviationFuelCapacityBaseKg AviationFuelCapacityKgPerTonne AviationFuelKgPerTonne FoodBaseKg FoodCapacityBaseKg FoodCapacityKgPerTonne FoodKgPerTonne FuelBaseKg FuelCapacityBaseKg FuelCapacityKgPerTonne FuelKgPerTonne SparePartsBaseKg SparePartsCapacityBaseKg SparePartsCapacityKgPerTonne SparePartsKgPerTonne WaterBaseKg WaterCapacityBaseKg WaterCapacityKgPerTonne WaterKgPerTonne"});
schema("unrep","supplies.ini","Reserves",{boolean:"AviationFuel Food SpareParts Water"});
schema("unrep","supplies.ini","Propulsion",{boolean:"StopWhenOutOfFuel"});
schema("unrep","supplies.ini","ShipEstimates",{boolean:"Enabled"});
schema("amphibs","amphibious-variants.ini","WakeCoefficients",{boolean:"ShowTuningPanel",number:"DisplacementEnabled RipplesEnabled SurfaceFoamEnabled HullFoamEnabled SternFoamEnabled BowSprayEnabled PropwashEnabled WakeScale BowPosition SternPosition SprayScale SpraySpeed BowSpray Propwash HullFoam WakeWidth WakeLength WakePosition WaveHeightCoefficient NormalStrength SurfaceFoam MinEffectSpeed MaxEffectSpeed BowSprayY BowSpraySpeed PropwashY PropwashSpeed"});
schema("anchorChainPack","weaponaudioclip_mapping.ini","*",{text:"WeaponAudioAudibility WeaponAudioClip WeaponAudioRollOff SonarAudioAudibility SonarAudioClip SonarAudioRollOff", number:"WeaponAudioVolume SonarAudioVolume SonarAudioPitch", vector2:"WeaponAudioDistance SonarAudioDistance", vector3:"WeaponAudioPosition SonarAudioPosition"});
schema("anchorChainPack","sonaraudioclip_mapping.ini","*",{text:"SonarAudioAudibility SonarAudioClip SonarAudioRollOff", number:"SonarAudioPitch SonarAudioVolume", vector2:"SonarAudioDistance", vector3:"SonarAudioPosition"});
schema("anchorChainPack","noisemakeraudioclip_mapping.ini","*",{text:"SonarAudioAudibility SonarAudioClip SonarAudioRollOff", number:"SonarAudioPitch SonarAudioVolume", vector2:"SonarAudioDistance", vector3:"SonarAudioPosition"});

// MultiStageMissiles accepts up to sixteen numbered stages. SeparationTime also accepts named events.
for (let i=1;i<=16;i++) {
  const names=(suffixes:string)=>suffixes.split(" ").map(s=>"Stage"+i+s).join(" ");
  pack("ammunition","Models",{text:names("Mesh FlightEffect SeparationEffect SeparationTime JettisonMesh GlowMesh"),
    vector3:names("MeshPosition MeshRotation FlightEffectPosition SeparationEffectPosition JettisonMeshPosition JettisonMeshRotation JettisonVelocity JettisonAngularVelocity"),
    number:names("BurnTime BurnTimeDelay JettisonLifetime GlowStartDelay GlowFadeInTime"),boolean:names("InheritGlow")});
}

interface ModEntry {name:string;type:Kind;profile:Profile;detail:string}
const labels:Partial<Record<Profile,string>>={anchorChainPack:"Anchor Chain Expansion Pack",keel:"Keel"};
const scopes=new Map<string,Map<string,Map<string,ModEntry>>>();
for (const {profile,family,section,fields} of groups) {
  if (!scopes.has(family)) scopes.set(family,new Map());
  const sections=scopes.get(family),id=sectionGroup(section);
  if (!sections.has(id)) sections.set(id,new Map());
  const keys=sections.get(id);
  for (const [type,names] of Object.entries(fields)) for (const name of names.split(" ")) {
    keys.set(name.toLowerCase(),{name,type:type as Kind,profile,detail:labels[profile] ?? dllProfiles[profile]});
  }
}
const dllIds=new Map(Object.entries(dllProfiles).map(([profile,dll])=>[dll.toLowerCase()+".dll",profile as Profile]));

export class DllMods {
  private readonly detected=new Set<Profile>();
  readonly files=new Map<string,Profile>();
  constructor(private readonly settings:DllSettings={}) {}
  detect(filename:string,full?:string) {
    const id=dllIds.get(filename.toLowerCase());
    if (id) {
      this.detected.add(id);
      if (full) this.files.set(full,id);
    }
  }
  enabled(id:Profile) {
    const mode=this.settings[id];
    return mode==="on" || (mode!=="off" && this.detected.has(id));
  }
  sections(family:string) {
    return groups.filter(g=>g.family===family && !["*","@mesh"].includes(g.section))
      .map(g=>({name:g.section,profile:g.profile,detail:labels[g.profile] ?? dllProfiles[g.profile]}));
  }
  private scopes(family:string,section:string,mesh:boolean) {
    const groups=scopes.get(family);
    return groups ? [groups.get(sectionGroup(section)),mesh && groups.get("@mesh"),groups.get("*")].filter(Boolean) as Map<string,ModEntry>[] : [];
  }
  keys(family:string,section:IniSection,prefix="") {
    if (family==="deckpark.ini" && section.name.toLowerCase()!=="groundunits") {
      const used=new Set(section.keys.map(k=>k.name));
      let index=1;
      while (used.has(String(index))) index++;
      return index<=8 ? [this.deckparkKey(section.name,String(index))] : [];
    }
    const entries=this.scopes(family,section.name,isMesh(section)).flatMap(g=>[...g.values()]);
    if (family!=="ammunition" || section.name.toLowerCase()!=="models") return entries;
    const count=Math.min(16,Number(section.keys.find(k=>/^numberofstages$/i.test(k.name))?.value) || 1);
    return entries.filter(e=>{
      const stage=/^stage(\d+)/i.exec(e.name);
      return !stage || Number(stage[1])<=count || (/^stage\d/i.test(prefix) && e.name.toLowerCase().startsWith(prefix.toLowerCase()));
    });
  }
  private deckparkKey(section:string,name:string):ModEntry {
    return {name,type:section.toLowerCase()==="groundunits" ? "boolean" : "vector4",profile:"deckpark",detail:"Deckpark"};
  }
  key(family:string,section:string,name:string,owner?:IniSection) {
    const key=name.toLowerCase();
    if (family==="mod metadata" && section.toLowerCase()==="keel" && /^requires\d+$/.test(key)) return {name,type:"text" as const,profile:"keel" as const,detail:"Keel"};
    if (family==="deckpark.ini" && (section.toLowerCase()==="groundunits" || /^[1-9]\d*$/.test(key))) return this.deckparkKey(section,name);
    for (const group of this.scopes(family,section,isMesh(owner))) {
      const field=group.get(key);
      if (field) return field;
    }
  }
}
function isMesh(section?:IniSection) {
  return section && section.name.toLowerCase()!=="models" && !!(field(section,"mesh") || field(section,"object"));
}
