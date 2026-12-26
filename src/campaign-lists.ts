import type {ConfigGroup} from "./campaign-config";
import type {OobChoice} from "./campaign-oob";
import type {UnitInfo} from "./scenario-details";

export const allowedKey="TaskForceModeAllowedRosterUnits",rewardKey="TaskForceModeCompletionRewardedUnits";
export type ListKind="allowed"|"reward"|"vessels"|"pipe"|"comma"|"conditions";
const pipeKeys=new Set(("TaskForceNameOptions TaskForceDifficultyPresets Settings Options OptionLabels_en CommanderNations "+
  "RibbonIds InitialUnlockedLoadouts BasicShipLoadoutVariants CrewSkillThresholds TaskForceModeLoadoutsToUnlock TaskForceModeRibbonAwards").split(" "));

export function listKind(key:string,value:string):ListKind|undefined {
  if(/^(?:TaskForceModeRearmByVariable(?:AND|OR)|VictoryByVariableAND|UnlockByVariable(?:AND|OR))$/i.test(key))return "conditions";
  if(key===allowedKey)return "allowed";
  if(key===rewardKey)return "reward";
  if(/AllowedVesselTypes$/i.test(key))return "vessels";
  if(pipeKeys.has(key))return "pipe";
  // Keep prose and single structured records in their own controls.
  if(/^(?:Description|Name_|TaskForceModeAirTaskingFlight|TaskForceModeRearmByVariable|VictoryByVariable)/i.test(key))return;
  if(value.includes("|"))return "pipe";
  if(value.includes(",")&&value.split(",").every(v=>/^[\w.-]+$/.test(v.trim())))return "comma";
}

export function referenceName(ref:string) {
  return ref.replace(/^(variant|squadron)(\d+)$/i,(_,name,n)=>(/^s/i.test(name)?"Squadron ":"Variant ")+n);
}

export type UnitOption={
  id:string;title:string;air:boolean;source:"Player roster"|"Campaign"|"Catalog";
  references:Map<string,{ref:string;label:string}>;roster:Set<string>;
};

// Keep authored IDs available while indexing, even when their mod isn't installed.
export function listCatalog(groups:ConfigGroup[],units:UnitInfo[],roster:OobChoice[]) {
  const byId=new Map<string,UnitOption>();
  const types=new Set(["Corvette","Cruiser","Destroyer","Frigate","Light Cruiser"]);
  function unit(id:string,air:boolean) {
    const key=id.toLowerCase();
    if(!byId.has(key))byId.set(key,{id,air,title:id,source:"Campaign",references:new Map(),roster:new Set()});
    return byId.get(key);
  }
  function add(u:UnitOption,ref:string,label?:string) {
    if(!ref)return;
    const key=ref.toLowerCase();
    if(label||!u.references.has(key))u.references.set(key,{ref,label:label&&label!==ref?label:referenceName(ref)});
  }
  for(const row of roster) {
    const u=unit(row.unit,row.kind==="Aircraft"||row.kind==="Helicopter");
    u.source="Player roster";
    u.roster.add(row.reference.toLowerCase());
    add(u,row.reference);
  }
  for(const {values} of groups)for(const [key,value] of Object.entries(values)) {
    if(/AllowedVesselTypes$/i.test(key))for(const v of value.split(","))if(v.trim())types.add(v.trim());
    if(key!==allowedKey&&key!==rewardKey)continue;
    for(const item of value.split("|")) {
      const [id,...refs]=item.split(",").map(t=>t.trim());
      if(!id)continue;
      const u=unit(id,key===rewardKey?refs.length>1:refs.some(r=>/^squadron/i.test(r)));
      for(const ref of key===rewardKey?refs.slice(0,1):refs)add(u,ref);
    }
  }
  for(const info of units) {
    if(!info.kinds.some(k=>/^(vessel|submarine|aircraft|helicopter)$/i.test(k)))continue;
    const air=info.kinds.some(k=>/^(aircraft|helicopter)$/i.test(k));
    const known=byId.has(info.name.toLowerCase()),u=unit(info.name,air);
    if(!known)u.source="Catalog";
    u.air=air;
    if(info.title)u.title=info.title+" · "+u.id;
    for(const [key,label] of Object.entries(info.variants??{})) {
      if(key.startsWith(air?"squadron":"variant"))add(u,key[0].toUpperCase()+key.slice(1),label);
    }
  }
  const choices=[...byId.values()].sort((a,b)=>a.title.localeCompare(b.title));
  return {byId,choices,types:[...types].sort()};
}
export type ListCatalog=ReturnType<typeof listCatalog>;
