import type {CampaignUnit,Fleet} from "./campaign-units";

export const enemyShip=(u:CampaignUnit)=>u.role==="OPFOR"&&(u.kind==="Vessel"||u.kind==="Submarine");
export const rosterHull=(u:CampaignUnit)=>u.hull.id.includes(",")?u.hull.id:u.hull.id+",Default";
export function enemyPoolOptions(fleet:Fleet,unit:CampaignUnit) {
  const roster=fleet.enemyRoster;
  if(!enemyShip(unit)||unit.dynamic||unit.theater?.persistent||!/^taskforce2$/i.test(unit.side)||
    !roster||roster.problem||!unit.hull.id)return [];
  const prefix=unit.kind==="Submarine"?"SubmarinesPersistent":"SurfacePersistent";
  const sections=roster.sections.filter(s=>s.toLowerCase().startsWith(prefix.toLowerCase()));
  const nation=unit.theater?.pool.split("_").at(-1);
  const choices=nation?[nation]:roster.nations;
  for(const n of choices)if(!sections.some(s=>s.split("_").at(-1).toLowerCase()===n.toLowerCase()))
    sections.push(prefix+"_"+n);
  return nation?sections.filter(s=>s.split("_").at(-1).toLowerCase()===nation.toLowerCase()):sections;
}

export const rosterKey=(s:string)=>s.toLowerCase().replace(/^tf2$/,"taskforce2");
export function slotPools(fleet:Fleet,unit:CampaignUnit,roster:string) {
  return fleet.pools.filter(p=>p.kind===unit.kind&&rosterKey(p.roster)===rosterKey(roster));
}

// The picker and host accept the same assignments. Air and ground units
// may also use types authored in another mission without a dynamic roster.
export function fixedChoices(fleet:Fleet,unit:CampaignUnit,roster:string) {
  const choices=new Map([[unit.hull.id,unit.hull]]);
  for(const pool of slotPools(fleet,unit,roster))for(const h of pool.hulls)choices.set(h.id,h);
  if(unit.flight||unit.kind==="LandUnit")for(const m of fleet.missions)for(const s of unit.flight?m.aircraft:m.ground)
    if(s.kind===unit.kind&&s.hull.id)choices.set(s.hull.id,s.hull);
  return choices;
}

export function flightLoadouts(fleet:Fleet,unit:CampaignUnit,id:string) {
  const type=id.split(",")[0].toLowerCase();
  const options=new Set(fleet.loadouts[type]??[]);
  if(unit.flight?.loadout&&type===unit.hull.id.split(",")[0].toLowerCase())options.add(unit.flight.loadout);
  return [...options];
}
