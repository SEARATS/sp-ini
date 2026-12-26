import {field,type IniSection} from "./ini";

// Defaults used by the game when the campaign omits a switch.
const defaults={
  Enabled:false,EnableCommander:true,EnableMultipleTaskForces:false,
  ShipIncludesAirwing:false,PurchaseLoadouts:false,EnableStoresEditor:true
};
export type CampaignSwitch=keyof typeof defaults;
export type MissionSwitch="TaskForceModeEnableTaskForceBuilder"|"TaskForceModeIncludesTaskForce";
export type SettingsAction={kind:"setting"} & (
  | {key:CampaignSwitch|"DefaultUnitAcquisitionRule";value:string;mission?:never}
  | {key:MissionSwitch|"TaskForceModeMissionGenerationType";value:string;mission:number|"all"}
);

const read=(s:IniSection,key:string)=>field(s,key.toLowerCase())?.value;
const flag=(s:IniSection,key:string,fallback:boolean)=>/^true$/i.test(read(s,key)??String(fallback));
function acquisition(value:string) {
  if(/^(points|pointsbased)$/i.test(value))return "points";
  if(/^(waves|historical|historicalreinforcements)$/i.test(value))return "waves";
}

export function campaignSettings(s:IniSection) {
  const switches={...defaults};
  for(const key of Object.keys(defaults))switches[key]=flag(s,key,defaults[key]);
  const rules=[...new Set((read(s,"UnitAcquisitionRules")??"").split(/[|,;]/)
    .map(v=>acquisition(v.trim())).filter(Boolean))];
  if(!rules.length)rules.push("points");
  const rule=acquisition(read(s,"DefaultUnitAcquisitionRule")??"points");
  const purchase=read(s,"PURCHASE_LOADOUTS");
  if(purchase!=null)switches.PurchaseLoadouts=/^true$/i.test(purchase);
  return {switches,rules,rule:rules.includes(rule)?rule:rules[0],purchaseOverride:purchase!=null};
}

// A missing profile has no badge. An enabled profile may have an unknown score.
export function threatLevel(value:string) {
  const [token,rank]=(value||"").split(",").map(v=>v.trim()).filter(Boolean);
  if(!token||/^(false|no|none|0)$/i.test(token))return "";
  const raw=rank||token;
  return /^[+-]?\d+$/.test(raw)?String(Math.max(1,Math.min(5,Number(raw)))):"?";
}

export function missionSettings(s:IniSection) {
  return {
    TaskForceModeEnableTaskForceBuilder:flag(s,"TaskForceModeEnableTaskForceBuilder",true),
    TaskForceModeIncludesTaskForce:flag(s,"TaskForceModeIncludesTaskForce",true),
    threats:["Ship","Air","Sub","Land"].map(kind=>{
      const level=threatLevel(read(s,"TaskForceModeThreatProfile"+kind));
      return level?kind+" "+level:"";
    }).filter(Boolean).join(" · "),
    section:s.name,disposition:read(s,"TaskForceModeDefaultDisposition")||"",
    zones:flag(s,"TaskForceModeDeploymentOptions",false),
    generation:read(s,"TaskForceModeMissionGenerationType")||"Authored"
  };
}

export function validateSetting(action:SettingsAction,settings:ReturnType<typeof campaignSettings>) {
  const {key,value,mission}=action;
  if(key==="DefaultUnitAcquisitionRule"&&mission===undefined) {
    if(!settings.rules.some(rule=>rule===value))throw Error("Choose a starting rule allowed by this campaign.");
    return;
  }
  if(key==="TaskForceModeMissionGenerationType") {
    if(!["Authored","Generated","Replaced"].includes(value)||mission!=="all"&&!Number.isSafeInteger(mission))
      throw Error("Choose a valid mission generation type.");
    return;
  }
  if(value!=="True"&&value!=="False")throw Error("Choose On or Off.");
  if(key==="TaskForceModeEnableTaskForceBuilder"||key==="TaskForceModeIncludesTaskForce") {
    if(mission!=="all"&&!Number.isSafeInteger(mission))throw Error("Choose a mission.");
  } else if(mission!==undefined||typeof key!=="string"||!Object.hasOwn(defaults,key))throw Error("Invalid campaign setting.");
  if(key==="PurchaseLoadouts"&&settings.purchaseOverride)throw Error("Edit the PURCHASE_LOADOUTS override in the INI.");
}
