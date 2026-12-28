import type {UnitInfo} from "./scenario-details";
import type {Point} from "./scenario";

export type Role="Tanker"|"Cargo"|"Fishing"|"Passenger";
export type Track={name:string;role:Role;length?:number;beam?:number;start:string;end:string;points:Point[];complete:boolean};

export function vesselRole(value:string):Role|undefined{
  if(/^8\d$|tanker|gas carrier/i.test(value))return "Tanker";
  if(/^30$|fish|trawl|crab/i.test(value))return "Fishing";
  if(/^6\d$|passenger|liner|ferry/i.test(value))return "Passenger";
  if(/^7\d$|cargo|freighter|container|roll-on|carrier|bulk/i.test(value))return "Cargo";
}
export function civilianRole(u:UnitInfo){
  if(!/^civ_/i.test(u.name)||!u.kinds.some(k=>/^vessel$/i.test(k)))return;
  // The vanilla Ro-Ro ferry shares its dictionary classification with freighters.
  return vesselRole(u.name.includes("ferry")?"ferry":u.category||u.classification||u.name);
}

export function matchHull(track:Pick<Track,"role"|"length"|"beam">,ships:UnitInfo[]){
  // Relative error gives length and beam the same scale. Prefer a class match
  // over an unrelated hull that happens to have exactly the right dimensions.
  const error=(a:number,b:number)=>a>0?b>0?Math.abs(Math.log(a/b)):2:0;
  const score=(ship:UnitInfo)=>error(track.length,ship.length)+.5*error(track.beam,ship.beam);
  const candidates=ships.filter(s=>civilianRole(s)===track.role&&s.length>0);
  return candidates.sort((a,b)=>score(a)-score(b)||a.name.localeCompare(b.name))[0];
}
