import {waveConfig} from "./campaign-waves";
import {rewardTerm} from "./variable-checks";
import {activeText,parse} from "./ini";
import {readSection} from "./ini-section";
import {campaignOptions} from "./campaign-fields";
import {find,get,editIniSections,type Change,type Scenario} from "./scenario";

const campaign="Campaign",force="TaskForceMode",dynamic="DynamicUnitGeneration";
const preset="TaskForceModeDifficulty_";
const configGroups={
  "Campaign":{section:campaign,keys:"Difficulty Length DisplayFormat CampaignMapUI HideCompletedMissionNodes BackgroundImage"},
  "Task forces":{section:force,keys:"DefaultTaskForceName TaskForceNameOptions NewTaskForceNameFormat NewTaskForceNameStartIndex MinTaskForces MaxTaskForces MinVessels MaxVessels UseReserveTaskForce TaskForceRequireFlagship ForceFlagshipMustSurvive HistoricalForceFlagship DefaultManagerPresentation TaskForceModeShowDeploymentPanel"},
  "Rosters and files":{section:force,keys:"RosterFile TheaterOrbatFile FormationsFile AirbasesFile PortsFile CommanderSettingsFile CampaignLocalizationFile"},
  "OPFOR":{section:dynamic,keys:"Taskforce2RosterFile"},
  "Years and acquisition":{section:force,keys:"MaxUnitYear MaxLoadoutYear UnitAcquisitionRules DefaultUnitAcquisitionRule BasicShipLoadoutVariants InitialUnlockedLoadouts"},
  "Reinforcement waves":{section:force,keys:"ShowDifficultyInWaves WavesAutoEquipLoadout WavesAutoEquipLoadoutAfterMissions FormationsFileSetting"},
  "Points and crew":{section:force,keys:"StartingPoints PointCap CompletionPointRewardMultiplier CSARPointModifier UnitDecommissionPointReturnModifier UnitDismissPointReturnModifier CrewSkillInitial CrewSkillThresholds DynamicGenerationFormationMultiplier"},
  "Repairs":{section:force,keys:"RepairMode RepairDays RepairPointsCost RepairCostModifier RepairTimeMultiplier RepairIncludesRearm DamageToAllowRepair DamageToDisallowRepair"},
  "Victory":{section:force,keys:"VictoryByVariableAND VictoryEvent"},
  "Difficulty presets":{section:force,keys:"TaskForceDifficultyPresets DefaultTaskForceDifficultyPreset"},
  "Player settings":{section:"CampaignSettings",keys:"Settings"}
};
const difficulty="Name StartingPoints PointCap PurchaseLoadouts ShipIncludesAirwing InitialUnlockedLoadouts CrewSkillInitial CompletionPointRewardMultiplier RepairCostModifier RepairTimeMultiplier DynamicGenerationFormationMultiplier UnitDecommissionPointReturnModifier UnitDismissPointReturnModifier";
const forceKeys=(fields:string)=>fields.split(" ").map(key=>force+key);
export const missionGroups={
  "Deployment":forceKeys("MissionGenerationType DefaultDisposition EnableTaskForceBuilder DeploymentOptions"),
  "Fleet participation":forceKeys("IncludesTaskForce IncludesAirwing IncludesSubmarine RequireEntireTaskForce"),
  "Threat profiles":forceKeys("ThreatProfileShip ThreatProfileAir ThreatProfileSub ThreatProfileLand"),
  "Force limits":[..."MinTaskForces MaxTaskForces MinVessels MaxVessels MinSubmarines MaxSubmarines MinHelicopter MaxHelicopter".split(" "),...forceKeys("MaxUnits MinFilledReplacementSlots")],
  "Unit restrictions":forceKeys("AllowedRosterUnits AllowedVesselTypes RequiredUnitType ReplacementSlotAllowedVesselTypes DeploymentZoneRestrictions"),
  "Support and air operations":forceKeys("Rearm Repair RearmByVariableAND RearmByVariableOR AirTaskingAvailable AirbaseSection AirbasePrepAvailable AirbasePrepReadySlots AirbasePrepInProgressSlots ShipPrepReadyAircraft ShipPrepInProgressAircraft"),
  "Reinforcements":"CampaignForcePresets CampaignForcePresetsPoints DynamicGenerationPersistent HistoricalReinforcementsToReserve HistoricalReinforcementsOnMissionOpen HistoricalReinforcementsAfter AirbaseReinforcementsAfter".split(" "),
  "Completion services":"AutoRearmOnMissionComplete AutoRearmOnMissionCompleteByVariableAND AutoRearmOnMissionCompleteByVariableOR CampaignCompletionRepair CampaignCompletionRepairByVariableAND CampaignCompletionRepairByVariableOR CampaignCompletionRestoreAirGroup CampaignCompletionRestoreAirGroupByVariableAND CampaignCompletionRestoreAirGroupByVariableOR TaskForceModeCompletionRestoreHistoricalAirgroupByVariableAND".split(" "),
  "Completion and rewards":["RewardPointsByVariable","RewardCapByVariable","SingleAttempt","ExpiresAfterMissionComplete","OnCompleteForceOpen",...forceKeys("CompletionPoints CompletionCapPoints CompletionRewardedUnits LoadoutsToUnlock LoadoutYearReward FinalMission CommanderIncreaseRank RibbonAwards RibbonAwardRules")]
};
export const flightKey=/^TaskForceMode(Air|Helicopter)TaskingFlight([1-9]|[12]\d|3[0-2])(_AllowedUnitTypes)?$/i;

// Four fields omit unit roles. Preserve that encoding and any extra fields.
export function flightParts(value:string) {
  const parts=value.split("|"),compact=parts.length===4;
  if(compact)parts.splice(2,0,"");
  while(parts.length<5)parts.push("");
  return {
    fields:parts,
    encode:()=>compact&&!parts[2]?[parts[0],parts[1],parts[3],parts[4]].join("|"):parts.join("|")
  };
}

const mission=Object.values(missionGroups).flat();
const threat=/^TaskForceModeThreatProfile(Ship|Sub|Air|Land)$/;
const special=new Set(["Enabled","EnableCommander","EnableMultipleTaskForces","ShipIncludesAirwing","PurchaseLoadouts","EnableStoresEditor",
  "TaskForceModeMissionGenerationType","TaskForceModeEnableTaskForceBuilder","TaskForceModeIncludesTaskForce"].map(k=>k.toLowerCase()));
const custom="Type Options Default Label_en Description_en OptionLabels_en EditableInCampaign DisplayAsToggle";
const list=(s:string)=>s?.split("|").map(v=>v.trim()).filter(Boolean)??[];
export type ConfigGroup={title:string;section:string;keys:string[];values:Record<string,string>};
export type ConfigAction={kind:"configure";section:string;values:Record<string,string|null>};


// A settings group owns only some keys in a section. Leave other groups,
// author comments and ordering in place by submitting the same field edits.
export function groupSource(group:ConfigGroup,edits:ConfigAction["values"]) {
  const lines=["["+group.section+"]"];
  for(const key of group.keys) {
    const value=Object.hasOwn(edits,key)?edits[key]:group.values[key];
    if(value||value===""&&key==="TaskForceModeAllowedRosterUnits")lines.push(key+"="+value);
  }
  return lines.join("\n");
}

export function groupChanges(group:ConfigGroup,source:string) {
  const s=readSection(group.section,source);
  const allowed=new Map(group.keys.map(key=>[key.toLowerCase(),key]));
  const fields=new Map<string,string>();
  for(const entry of s.keys) {
    const key=allowed.get(entry.name.toLowerCase());
    if(!key)throw Error(entry.name+" is outside this settings group.");
    if(fields.has(key))throw Error("Duplicate "+key+".");
    fields.set(key,entry.value);
  }
  if(source.split(/\r?\n/).some(line=>line.trim()!==activeText(line).trim()))
    throw Error("Edit comments in the source file.");
  const edits:ConfigAction["values"]={};
  for(const key of group.keys) {
    const absent=key==="TaskForceModeAllowedRosterUnits"?null:"";
    const value=fields.get(key)??absent;
    if(value!==(group.values[key]??absent))edits[key]=value;
  }
  return edits;
}

// Include unrecognized authored options without offering to create arbitrary keys.
export function configGroupsFor(doc:Scenario) {
  const groups:ConfigGroup[]=[],seen=new Set<string>();
  function group(title:string,section:string,keys:string[],other=false) {
    const s=find(doc,section);
    const values:Record<string,string>={};
    const included=keys.filter(key=>{
      const id=(section+"\n"+key).toLowerCase();
      if(seen.has(id)||other&&special.has(key.toLowerCase()))return false;
      seen.add(id);
      const value=get(s,key);
      if(value!==undefined)values[key]=value;
      return true;
    });
    if(included.length)groups.push({title,section,keys:included,values});
  }
  for(const [title,{section,keys}] of Object.entries(configGroups))group(title,section,keys.split(" "));
  const choices=waveConfig(doc).files.filter(f=>f.name&&/^[\w .-]+$/.test(f.name));
  if(choices.length)group("Formation files by choice",force,choices.map(f=>"FormationsFile_"+f.name));
  for(const [section,key,prefix,fields] of [[force,"TaskForceDifficultyPresets",preset,difficulty],["CampaignSettings","Settings","CampaignSetting_",custom]]) {
    for(const name of list(get(find(doc,section),key)))group((prefix===preset?"Difficulty · ":"Setting · ")+name,prefix+name,fields.split(" "));
  }
  for(const s of doc.sections) {
    const number=/^Mission([1-9]\d*)$/i.exec(s.name)?.[1];
    if(number&&get(s,"Type")==="Mission") {
      group("Mission #"+number,s.name,[...mission,...s.keys.map(k=>k.name).filter(k=>/^(TaskForceMode|Min|Max|CampaignAirbase|CampaignVariableSet_|MissionType$)/i.test(k)&&!special.has(k.toLowerCase())&&!/_[a-z]{2}$/i.test(k))]);
    } else if(/^(Campaign|TaskForceMode|DynamicUnitGeneration|CampaignSettings|CampaignAirbases|TaskForceModeDifficulty_.+|CampaignSetting_.+)$/i.test(s.name)) {
      group("Other · "+s.name,s.name,s.keys.map(k=>k.name).filter(k=>!(s.name.toLowerCase()==="campaign"&&/^type$/i.test(k))),true);
    }
  }
  return groups;
}

const numeric=/^(?:(?:Min|Max)(?:Vessels|TaskForces|Submarines|Helicopter|UnitYear|LoadoutYear)$|ExpiresAfterMissionComplete$|OnCompleteForceOpen$|Difficulty$|Length$|NewTaskForceNameStartIndex|PointCap|StartingPoints|VictoryEvent|TaskForceMode(?:Completion(Cap)?Points|LoadoutYearReward|MinFilledReplacementSlots|MaxUnits|CommanderIncreaseRank|AirbasePrep(InProgress|Ready)Slots|ShipPrep(InProgress|Ready)Aircraft)$)/i;
const decimal=/Modifier$|Multiplier$/i;
const toggle=/^(AutoRearmOnMissionComplete|CampaignCompletionRepair|CampaignCompletionRestoreAirGroup|ShowDifficultyInWaves|HistoricalReinforcementsOnMissionOpen|SingleAttempt|DynamicGenerationPersistent|HistoricalReinforcementsToReserve|HideCompletedMissionNodes|Enable\w+|UseReserveTaskForce|TaskForceRequireFlagship|ForceFlagshipMustSurvive|RepairIncludesRearm|PurchaseLoadouts|ShipIncludesAirwing|EditableInCampaign|DisplayAsToggle|TaskForceMode(ShowDeploymentPanel|Rearm|Repair|FinalMission|IncludesTaskForce|EnableTaskForceBuilder|DeploymentZoneRestrictions|IncludesAirwing|IncludesSubmarine|DeploymentOptions|AirTaskingAvailable|AirbasePrepAvailable|RequireEntireTaskForce))$/i;
const choices:Record<string,string[]>={
  TaskForceModeDefaultDisposition:campaignOptions.campaignDisposition,TaskForceModeMissionGenerationType:campaignOptions.campaignGeneration,
  DisplayFormat:["Legacy","MapView"],UnitAcquisitionRules:["points","waves","points|waves","waves|points"],
  DefaultUnitAcquisitionRule:["points","waves"],Type:["Choice","Toggle","Number"]
};
export function configType(key:string,current:string) {
  if(threat.test(key))return "threat";
  if(/ByVariable(AND|OR)$/i.test(key))return "text";
  if(Object.hasOwn(choices,key))return choices[key];
  if(toggle.test(key)||key!=="Default"&&/^(true|false)$/i.test(current))return ["True","False"];
  if(key==="CommanderStartingRankLevel"||numeric.test(key))return "integer";
  if(key==="SameNationUnitDiscount"||decimal.test(key))return "number";
  return "text";
}

export function configure(doc:Scenario,action:ConfigAction,eol:string) {
  const {section}=action,values={...action.values};
  const mode=values.TaskForceModeMissionGenerationType;
  if(mode!==undefined&&mode!=="Generated"&&/^mission\d+$/i.test(section)) {
    if(values.TaskForceModeDeploymentOptions==="True")throw Error("Deployment zones require Generated mode.");
    if(/^true$/i.test(get(find(doc,section),"TaskForceModeDeploymentOptions")))values.TaskForceModeDeploymentOptions="False";
  }
  const groups=configGroupsFor(doc).filter(g=>g.section===section);
  if(!groups.length)throw Error("Choose an existing campaign settings group.");
  const changes:Change[]=[];
  for(const [key,value] of Object.entries(values)) {
    const group=groups.find(g=>g.keys.includes(key));
    // Missing permits the entire roster. An explicit empty restriction permits no units.
    const restriction=key==="TaskForceModeAllowedRosterUnits";
    const flight=/^mission\d+$/i.test(section)&&flightKey.exec(key);
    if(!group&&!flight||typeof value!=="string"&&!(restriction&&value===null)||/[:\r\n]/.test(key))throw Error("Unknown campaign option.");
    const type=configType(key,group?.values[key]);
    if(flight&&value&&!flight[3]) {
      const {fields}=flightParts(value);
      if(!fields[0].trim()||!/^\d+$/.test(fields[3].trim())||+fields[3]<1||+fields[3]>2147483647||value.split("|").length<4)
        throw Error(key+" needs a role ID and a positive whole slot count.");
    }
    if(value) {
      if(/^Reward(Points|Cap)ByVariable$/.test(key))for(const term of value.split("|")) {
        if(!rewardTerm(term).valid)
          throw Error(key+" needs a condition and a positive whole reward per row.");
      }
      if(key==="WavesAutoEquipLoadoutAfterMissions"&&value.split(",").some(v=>!/^\d+$/.test(v.trim())||+v<1||+v>2147483647))
        throw Error("Enter positive mission numbers to change the wave loadout.");
      if(Array.isArray(type)&&!type.some(v=>v.toLowerCase()===value.toLowerCase()))throw Error("Invalid "+key+".");
      if(type==="threat"&&!/^(False|True,[1-5?])$/.test(value))throw Error("Choose a threat level from 1 to 5 or unknown.");
      if(type==="integer"&&(!/^\d+$/.test(value)||Number(value)>2147483647))throw Error(key+" needs a nonnegative whole number.");
      if(type==="number"&&!Number.isFinite(Number(value)))throw Error(key+" needs a number.");
      if(/^(TaskForceDifficultyPresets|Settings)$/.test(key)&&list(value).some(id=>!/^[\w .-]+$/.test(id)))throw Error("Invalid preset or setting name.");
    }
    changes.push({section,key,value:restriction?value:value||null});
  }
  const before=doc.lines.join(eol),after=editIniSections(before,doc,changes,true);
  const s=find(parse(after),section);
  for(const suffix of ["TaskForces","Vessels","Submarines","Helicopter"]) {
    const min="Min"+suffix,max="Max"+suffix;
    if((min in values||max in values)&&Number(get(s,min))>Number(get(s,max)))throw Error(min+" exceeds "+max+".");
  }
  if(section===force) {
    const names="TaskForceDifficultyPresets",choice="DefaultTaskForceDifficultyPreset";
    if((names in values||choice in values)&&get(s,choice)&&!list(get(s,names)).includes(get(s,choice)))throw Error("Choose a default from the listed difficulty presets.");
    if("NewTaskForceNameFormat" in values&&values.NewTaskForceNameFormat&&!values.NewTaskForceNameFormat.includes("{0}"))throw Error("Use {0} for the task force number.");
    if("UnitAcquisitionRules" in values||"DefaultUnitAcquisitionRule" in values) {
      const allowed=list(get(s,"UnitAcquisitionRules")||"points");
      const rule=get(s,"DefaultUnitAcquisitionRule");
      if(rule&&!allowed.some(v=>v.toLowerCase()===rule.toLowerCase()))throw Error("Choose a default from the available acquisition rules.");
    }
  }
  return after;
}
