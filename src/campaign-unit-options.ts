import type {CampaignUnit,Fleet} from "./campaign-units";

export const rosterKey=(s:string)=>s.toLowerCase().replace(/^tf2$/,"taskforce2");
export function slotPools(fleet:Fleet,unit:CampaignUnit,roster:string) {
  return fleet.pools.filter(p=>p.kind===unit.kind&&rosterKey(p.roster)===rosterKey(roster));
}

// Keep the picker and the host's allowlist identical. A fixed aircraft can
// also use a squadron authored in another mission without a dynamic roster.
export function fixedChoices(fleet:Fleet,unit:CampaignUnit,roster:string) {
  const choices=new Map([[unit.hull.id,unit.hull]]);
  for(const pool of slotPools(fleet,unit,roster))for(const h of pool.hulls)choices.set(h.id,h);
  if(unit.flight)for(const m of fleet.missions)for(const s of m.aircraft)
    if(s.kind===unit.kind&&s.hull.id)choices.set(s.hull.id,s.hull);
  return choices;
}

export function flightLoadouts(fleet:Fleet,unit:CampaignUnit,id:string) {
  const type=id.split(",")[0].toLowerCase();
  const options=new Set(fleet.loadouts[type]??[]);
  if(unit.flight?.loadout&&type===unit.hull.id.split(",")[0].toLowerCase())options.add(unit.flight.loadout);
  return [...options];
}
