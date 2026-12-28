// Section and value names follow the linear campaign editor guide and shipped campaigns.
import {field, sectionGroup, type parse} from "./ini";

export const campaignLanguages:Record<string,string>={
  en:"English",cn:"Chinese",fr:"French",de:"German",ja:"Japanese",ko:"Korean",ru:"Russian",es:"Spanish",vn:"Vietnamese"
};
export const campaignLanguage=(code:string)=>Object.hasOwn(campaignLanguages,code)?code:"en";

export const campaignOptions:Record<string,string[]>={
  campaignType:["Linear"],
  campaignDisplay:["Legacy","MapView"],
  campaignEntry:["Mission","FreeEvent","NewspaperEvent"],
  campaignResult:["Incomplete","CompleteDefeat","CrushingDefeat","DecisiveDefeat","MajorDefeat","Defeat","MinorDefeat",
    "MarginalDefeat","TechnicalDefeat","PyrrhicVictory","Draw","CostlyVictory","MarginalVictory","MinorVictory","Victory",
    "SignificantVictory","MajorVictory","DecisiveVictory"],
  campaignGeneration:["Authored","Generated","Replaced"],
  campaignDisposition:["Formation","Dispersed"],
  campaignSetting:["Choice","Toggle","Number"]
};

type Fields=Record<string,Record<string,string>>;
const fields:Fields={
  File:{path:"Base"},
  Campaign:{campaignType:"Type",integer:"Difficulty Length",campaignDisplay:"DisplayFormat",path:"BackgroundImage",
    text:"CampaignMapUI",boolean:"HideCompletedMissionNodes"},
  Language_en:{text:"Name Description"},
  Missions:{count:"NumberOfMissions"},
  Mission1:{
    campaignEntry:"Type",campaignResult:"RequiredResult",campaignGeneration:"TaskForceModeMissionGenerationType",
    campaignDisposition:"TaskForceModeDefaultDisposition",
    path:"MissionFile FilePath_en",
    text:"Parents Name_en MissionSequenceName_en Description_en MissionIntro_en MissionSpecialNote_en MissionSpecialNoteHighlightColor AssetsPath_en OriginalLanguage NewspaperDate_en NewspaperArticle1Headline_en NewspaperArticle1Body_en UnlockByVariableAND UnlockByVariableOR UnlockVariablesMission CampaignVariablesMission UnlockConditionsJSON OnCompleteActionJSON TaskForceModeLoadoutsToUnlock TaskForceModeCompletionRewardedUnits TaskForceModeThreatProfileShip TaskForceModeThreatProfileAir TaskForceModeThreatProfileSub TaskForceModeThreatProfileLand TaskForceModeAllowedVesselTypes TaskForceModeAllowedRosterUnits TaskForceModeRequiredUnitType TaskForceModeReplacementSlotAllowedVesselTypes TaskForceModeRibbonAwards TaskForceModeRibbonAwardRules TaskForceModeRearmByVariableAND TaskForceModeRearmByVariableOR TaskForceModeAirbaseSection CampaignForcePresets CampaignForcePresetsPoints AutoRearmOnMissionCompleteByVariableAND AutoRearmOnMissionCompleteByVariableOR CampaignCompletionRepairByVariableAND CampaignCompletionRepairByVariableOR CampaignCompletionRestoreAirGroupByVariableAND CampaignCompletionRestoreAirGroupByVariableOR TaskForceModeCompletionRestoreHistoricalAirgroupByVariableAND RewardPointsByVariable RewardCapByVariable HistoricalReinforcementsAfter AirbaseReinforcementsAfter",
    boolean:"AutoRearmOnMissionComplete CampaignCompletionRepair CampaignCompletionRestoreAirGroup HistoricalReinforcementsOnMissionOpen IsUnlocked IsComplete SingleAttempt UseAuthoredNavigation DocumentFollowsGameLanguage TaskForceModeIncludesTaskForce TaskForceModeEnableTaskForceBuilder TaskForceModeRearm TaskForceModeRepair TaskForceModeFinalMission TaskForceModeAirTaskingAvailable TaskForceModeAirbasePrepAvailable TaskForceModeDeploymentOptions TaskForceModeIncludesAirwing TaskForceModeIncludesSubmarine TaskForceModeRequireEntireTaskForce TaskForceModeDeploymentZoneRestrictions DynamicGenerationPersistent HistoricalReinforcementsToReserve",
    integer:"ExpiresAfterMissionComplete OnCompleteForceOpen MinTaskForces MaxTaskForces MinVessels MaxVessels MinSubmarines MaxSubmarines MinHelicopter MaxHelicopter TaskForceModeMaxUnits TaskForceModeLoadoutYearReward TaskForceModeMinFilledReplacementSlots TaskForceModeCommanderIncreaseRank TaskForceModeAirbasePrepReadySlots TaskForceModeAirbasePrepInProgressSlots TaskForceModeShipPrepReadyAircraft TaskForceModeShipPrepInProgressAircraft",
    number:"TaskForceModeCompletionPoints TaskForceModeCompletionCapPoints"
  },
  TaskForceMode:{
    path:"RosterFile TheaterOrbatFile FormationsFile CampaignLocalizationFile AirbasesFile PortsFile CommanderSettingsFile",
    boolean:"ShowDifficultyInWaves Enabled EnableCommander EnableMultipleTaskForces UseReserveTaskForce TaskForceRequireFlagship ShipIncludesAirwing PurchaseLoadouts EnableStoresEditor ForceFlagshipMustSurvive TaskForceModeShowDeploymentPanel RepairIncludesRearm",
    number:"StartingPoints PointCap",integer:"MinTaskForces MaxTaskForces MinVessels MaxVessels MaxUnitYear MaxLoadoutYear NewTaskForceNameStartIndex",
    text:"WavesAutoEquipLoadout WavesAutoEquipLoadoutAfterMissions FormationsFileSetting VictoryByVariableAND DefaultTaskForceName TaskForceNameOptions NewTaskForceNameFormat UnitAcquisitionRules DefaultUnitAcquisitionRule TaskForceDifficultyPresets DefaultTaskForceDifficultyPreset"
  },
  DynamicUnitGeneration:{path:"Taskforce2RosterFile"},
  CampaignVariables:{},
  CampaignSettings:{text:"Settings"},
  CampaignSetting_:{campaignSetting:"Type",text:"Options Default Label_en Description_en OptionLabels_en",boolean:"EditableInCampaign DisplayAsToggle"}
};
const descriptions:Record<string,string>={
  base:"Path to this campaign.ini from campaigns/ under the mod root.",
  numberofmissions:"Count every numbered entry, including story events. Start at Mission1 and leave no gaps.",
  missionfile:"Path from campaigns/ to the mission INI, including the filename.",
  parents:"All listed entries must be complete. Separate their numbers with commas.",
  missionintro_en:"Introduction shown to the player before this mission.",
  missionspecialnote_en:"Player-facing note for this mission.",
  requiredresult:"Minimum result that counts as completion. Incomplete imposes no minimum.",
  unlockvariablesmission:"Read unlock conditions from the variables saved after this entry.",
  campaignvariablesmission:"Read variables for the event page from this entry's saved result.",
  filepath_en:"Path to the English story page in XML or XAML.",
  assetspath_en:"Folder containing the story page's images and other assets.",
  rewardpointsbyvariable:"Matching rewards add to the point balance on completion. Separate rules with | and end each rule with a positive amount.",
  rewardcapbyvariable:"Matching rewards increase the point cap on completion. End each rule with a positive amount.",
  autorearmonmissioncomplete:"Rearm after completion. Even an explicit False changes the default for pre-mission rearming.",
  campaigncompletionrepair:"Repair surviving units on completion. False blocks any conditional grant.",
  campaigncompletionrestoreairgroup:"Replenish the air group on completion in historical mode or when ships include their air wing.",
  campaignforcepresetspoints:"Reinforcement presets for the points economy, separated by |.",
  taskforcemoderearmbyvariableand:"Rearm only if all checks pass. This takes priority over the OR list.",
  taskforcemoderearmbyvariableor:"Rearm if any check passes, unless the AND list is set.",
  victorybyvariableand:"All checks must pass for task force campaign victory.",
  taskforcemodeshipprepreadyaircraft:"Fleet-wide ready aircraft limit. Leave both ship prep counts unset for unlimited preparation.",
  taskforcemodeshipprepinprogressaircraft:"Fleet-wide aircraft in preparation. Defaults to zero if only the ready limit is set.",
  taskforcemodemissiongenerationtype:"Authored uses placed units. Generated deploys the player force. Replaced fills designated ship slots."
};

const schema=new Map<string,Map<string,{name:string;type:string;detail:string}>>();
for (const [section,groups] of Object.entries(fields)) {
  const keys=new Map();
  for (const [type,list] of Object.entries(groups)) for (const name of list.split(" ")) {
    const key=name.toLowerCase();
    keys.set(key,{name,type,detail:descriptions[key] ?? (section==="Mission1" ? "Campaign entry" : "Linear campaign · "+section)});
  }
  if(section==="Mission1")for(const language of Object.keys(campaignLanguages)) {
    const name="MissionIntro_"+language;
    keys.set(name.toLowerCase(),{...keys.get("missionintro_en"),name});
  }
  schema.set(sectionGroup(section),keys);
}

export function campaignKeys(section:string) {
  const group=sectionGroup(section);
  return schema.get(group.startsWith("campaignsetting_") ? "campaignsetting_" : group);
}

type Doc=ReturnType<typeof parse>;
export function campaignSections(doc:Doc) {
  const used=new Set(doc.sections.map(s=>s.name.toLowerCase()));
  let next=1;
  while (used.has("mission"+next)) next++;
  const names=Object.keys(fields).filter(name=>!used.has(name.toLowerCase()) && name!=="Mission1");
  const settings=field(doc.sections.find(s=>/^campaignsettings$/i.test(s.name)),"settings");
  for (const id of settings?.value.split("|") ?? []) {
    if (id.trim() && !used.has("campaignsetting_"+id.trim().toLowerCase())) names.push("CampaignSetting_"+id.trim());
  }
  return ["Mission"+next,...names].map(name=>({name,detail:"Linear campaign"}));
}

export function isLinearCampaign(name:string,doc:Doc) {
  if (name!=="campaign.ini") return false;
  const header=doc.sections.find(s=>/^campaign$/i.test(s.name));
  const type=field(header,"type")?.value;
  if (type && /^dynamic$/i.test(type)) return false;
  const missions=doc.sections.find(s=>/^missions$/i.test(s.name));
  if (field(missions,"numberofmissionfiles")) return false;
  if (field(missions,"numberofmissions") || doc.sections.some(s=>/^mission\d+$/i.test(s.name))) return true;
  if (type) return "linear".startsWith(type.toLowerCase());
  return !doc.entries.length || !!header || !!missions || doc.modifiers.length>0 ||
    doc.sections.some(s=>/^file$/i.test(s.name) && /^campaigns[\\/]/i.test(field(s,"base")?.value ?? ""));
}
