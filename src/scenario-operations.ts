// Adapted from null's heading, route queue and consistency tools. Keep the
// checks shared between the map inspector and the language server.
import {mapColor} from "./scenario-fields";
import {unitChoices} from "./scenario-choices";
import {usesContent} from "./scenario-content";
import {find,get,unitPattern,kinds,sides,placement,mapCenter,route,wrap,editScenario,type Scenario,type Change} from "./scenario";
import {formations,measure,readWing,stationChange,type Wing} from "./scenario-placement";
import {parse,type IniSection,type IniEntry} from "./ini";

export const routeId=/^(CivilianRoute|AirRoute)\d+$/i;
export const members=(s:IniSection,key:string)=>(get(s,key)||"").split(",").map(x=>x.trim()).filter(Boolean);
export function launchQueue(s:IniSection){
  const start=get(s,"StartTime");
  if(!start?.trim()||!Number.isFinite(+start)||+start<0)return [];
  const times=[+start];
  for(const value of members(s,"SpawnInterval")){
    if(!Number.isFinite(+value)||+value<0)break;
    times.push(times.at(-1)+Number(value));
  }
  return times;
}

export function courseTargets(doc:Scenario){
  const origin=mapCenter(doc),targets=new Map<string,number>();
  for(const s of doc.sections){
    if(!unitPattern.test(s.name)||!get(s,"Waypoints"))continue;
    const from=placement(s,origin);
    if(!from)continue;
    for(const wp of route(get(s,"Waypoints"),origin)){
      if(!wp.point)continue;
      const q=measure(from.point,wp.point);
      if(q.range<.1)continue;
      // Legacy relative coordinates use flat east/north offsets.
      const course=from.legacy&&!/^geo,/i.test(get(s,"Waypoints").split("|")[wp.index])?
        Math.atan2(wrap(wp.point.lon-from.point.lon),wp.point.lat-from.point.lat)*180/Math.PI:q.bearing;
      targets.set(s.name,Math.round(wrap(course)));
      break;
    }
  }
  for(const {ids} of formations(doc)){
    const source=ids.find(id=>targets.has(id));
    if(source)for(const id of ids)targets.set(id,targets.get(source));
  }
  return targets;
}
export function faceCourse(doc:Scenario,only?:Set<string>){
  const changes:Change[]=[];
  for(const [section,angle] of courseTargets(doc)){
    const s=find(doc,section);
    if(!s||only&&!only.has(section)||/^true$/i.test(get(s,"LockPosition")))continue;
    if(wrap(Number(get(s,"Heading"))-angle)!==0)changes.push({section,key:"Heading",value:String(angle)});
  }
  return changes;
}

// Update only affected units in the same undo step. Explicit headings win.
export function editWithCourse(text:string,changes:Change[]){
  const result=editScenario(text,changes);
  // Rebasing map offsets changes their encoding, not the unit's course.
  if(changes.some(c=>c.section==="Environment"&&c.key==="LambertExtent"))return result;
  const touched=new Set<string>(),manual=new Set<string>(),groups=new Set<string>();
  for(const c of changes){
    if(unitPattern.test(c.section)){
      if(/^(GeoPosition|RelativePositionIn(NM|Km)|Waypoints)$/i.test(c.key))touched.add(c.section);
      if(/^Heading$/i.test(c.key))manual.add(c.section);
    }
    if(/^Mission$/i.test(c.section)&&/_Formation\d+$/i.test(c.key))groups.add(c.key.toLowerCase());
  }
  if(!touched.size&&!groups.size)return result;
  const doc=parse(result);
  for(const {key,ids} of formations(doc))if(groups.has(key.name.toLowerCase())||ids.some(id=>touched.has(id)))for(const id of ids)touched.add(id);
  for(const id of manual)touched.delete(id);
  const turn=faceCourse(doc,touched);
  return turn.length?editScenario(result,turn):result;
}

export function countFixes(doc:Scenario){
  const mission=find(doc,"Mission"),fixes:Change[]=[],gaps:string[]=[],warnings:{section:IniSection;key:string;message:string}[]=[];
  if(!mission||doc.modifiers.length)return {fixes,gaps,warnings};
  if(doc.sections.filter(s=>/^mission$/i.test(s.name)).length>1){
    warnings.push({section:mission,key:"",message:"Multiple [Mission] sections. Resolve the duplicates before checking counts."});
    return {fixes,gaps,warnings};
  }
  function count(s:IniSection,key:string,prefix:string,names:string[]){
    if(s.keys.some(k=>k.repeated||k.name.includes("{"))||names.some(n=>n.includes("{")&&n.toLowerCase().startsWith(prefix.toLowerCase())))return;
    const ids=names.flatMap(name=>{
      const suffix=name.slice(prefix.length);
      return name.toLowerCase().startsWith(prefix.toLowerCase())&&/^\d+$/.test(suffix)?[+suffix]:[];
    }).sort((a,b)=>a-b);
    const raw=get(s,key);
    if(!ids.length&&raw===undefined)return;
    const gap=ids.findIndex((n,i)=>n!==i+1);
    if(gap>=0){
      gaps.push(prefix);
      const problem=ids[gap]>gap+1?"Missing "+prefix+(gap+1):"Repeated or invalid "+prefix+ids[gap];
      warnings.push({section:s,key,message:problem+". Check numbering before updating "+key+"."});
      return;
    }
    if(!raw||Number(raw)!==ids.length)fixes.push({section:s.name,key,value:String(ids.length)});
  }
  const names=doc.sections.map(s=>s.name);
  for(const kind of ["Trigger","CivilianRoute","PatrolZone"])count(mission,"NumberOf"+kind+"s",kind,names);
  const teams=new Map(sides(doc).map(side=>[side.toLowerCase(),side]));
  for(const k of mission.keys){
    const side=/^(Taskforce\d+|Blue|Red|Neutral)_(?:NumberOfFormations|Formation\d+)$/i.exec(k.name)?.[1];
    if(side)teams.set(side.toLowerCase(),side);
  }
  for(const side of teams.values()){
    if(!/^[\w.-]+$/.test(side))continue;
    for(const kind of kinds)count(mission,"NumberOf"+side+kind+(kind==="Aircraft"?"":"s"),side+kind,names);
    count(mission,side+"_NumberOfFormations",side+"_Formation",mission.keys.map(k=>k.name));
  }
  for(const s of doc.sections)if(unitPattern.test(s.name))count(s,"FlightDeck_ReadyUpTasks","FlightDeck_ReadyUpTask",s.keys.map(k=>k.name));
  for(const [id,kind] of [["Zones","Zone"],["MapSymbols","Symbol"],["GameplayAnchors","Anchor"]]){
    if(id!=="GameplayAnchors"&&usesContent(doc))continue;
    const registry=find(doc,id);
    if(registry)count(registry,"NumberOf"+kind+"s",kind,registry.keys.map(k=>k.name));
  }
  return {fixes,gaps,warnings};
}

export type Repair={title:string;changes:Change[]};
export type Issue={key:IniEntry;message:string;hint:boolean;repair?:Repair};
export function missionIssues(doc:Scenario,wings:Record<string,Wing[]>={}){
  const issues:Issue[]=[];
  if(!find(doc,"Mission"))return issues;
  function report(s:IniSection,name:string,message:string,hint=false,repair?:Repair){
    const key=s?.keys.find(k=>k.name.toLowerCase()===name.toLowerCase());
    if(key)issues.push({key,message,hint,repair});
  }
  for(const s of doc.sections)if(unitPattern.test(s.name)){
    const type=get(s,"Type");
    if(type&&/[,|]/.test(type)){
      try{unitChoices(type);}catch(e){report(s,"Type",e.message);}
    }
    if(/(Aircraft|Helicopter)\d+$/i.test(s.name))for(const key of ["OnboardFuelState","CargoFuelState"]){
      const value=get(s,key);
      if(value!==undefined&&(!/^\d+$/.test(value)||+value>100))report(s,key,"Fuel must be a percentage from 0 to 100.");
    }
  }
  const env=find(doc,"Environment");
  if(Number(get(env,"FogAmount"))>0&&!get(env,"Weather")?.split(",").some(w=>/^fog$/i.test(w.trim())))
    report(env,"FogAmount","Add Fog to Weather to use this amount.",true);
  const sideList=find(doc,"Sides");
  for(const k of sideList?.keys??[])if(/^Side\d+MapColor(Night)?$/i.test(k.name)&&k.value&&!mapColor(k.value))
    report(sideList,k.name,"Enter six hexadecimal digits or three RGB bytes separated by commas.");
  const courses=courseTargets(doc),off=new Set<string>(),origin=mapCenter(doc);
  for(const s of doc.sections)if(/^Trigger\d+$/i.test(s.name)&&/^false$/i.test(get(s,"Action_SetEnabledStatus")))
    for(const id of members(s,"Action_Units"))off.add(id.toLowerCase());
  for(const s of doc.sections){
    const unit=unitPattern.exec(s.name);
    if(unit){
      const base=get(s,"HomeBase"),owner=unitPattern.exec(base)?.[1];
      if(owner&&owner.toLowerCase()!==unit[1].toLowerCase()&&find(doc,base))
        report(s,"HomeBase",base+" belongs to a different side.",false,
          {title:"Clear opposing home base "+base,changes:[{section:s.name,key:"HomeBase",value:""}]});
      const angle=courses.get(s.name);
      if(angle!==undefined&&Math.abs(wrap(Number(get(s,"Heading"))-angle))>20)
        report(s,"Heading","Heading differs from the initial course of "+angle+"° by over 20°.",true,
          /^true$/i.test(get(s,"LockPosition"))?undefined:{title:"Face initial course ("+angle+"°)",changes:[{section:s.name,key:"Heading",value:String(angle)}]});
    }
    if(/^Trigger\d+$/i.test(s.name)&&/^true$/i.test(get(s,"Action_SetEnabledStatus"))){
      const already=members(s,"Action_Units").filter(id=>{
        const u=find(doc,id);
        return u&&unitPattern.test(u.name)&&!off.has(id.toLowerCase())&&!/^true$/i.test(get(u,"Disabled"))&&!u.keys.some(k=>/^SpawnByVariable/i.test(k.name));
      });
      if(already.length)report(s,"Action_SetEnabledStatus","No deactivation found for "+already.join(", ")+". Check whether these units start active.",true,
        {title:"Start disabled: "+already.join(", "),changes:already.map(section=>({section,key:"Disabled",value:"True"}))});
    }
    if(routeId.test(s.name)){
      const id=get(s,"SpawnFrom"),base=id&&find(doc,id);
      if(!base)continue;
      const wing=/^true$/i.test(get(base,"CustomAirGroup"))?readWing(base):wings[base.name];
      if(!wing?.length||!/^(aircraft|helicopter)$/i.test(get(s,"UnitType")))continue;
      const allowed=members(s,"AllowedUnits");
      const available=allowed.filter(type=>wing.some(w=>w.count>0&&w.type.toLowerCase()===type.toLowerCase()));
      for(const type of allowed)if(!available.includes(type))
        report(s,"AllowedUnits",base.name+" has no "+type+" in its air group.",false,
          available.length?{title:"Remove "+type+" from allowed units",changes:[{section:s.name,key:"AllowedUnits",value:allowed.filter(v=>v!==type).join(",")}]}:undefined);
    }
  }
  for(const {ids} of formations(doc)){
    const leader=find(doc,ids[0]),a=leader&&placement(leader,origin)?.point;
    if(!a)continue;
    for(const id of ids.slice(1)){
      const s=find(doc,id),station=s&&get(s,"StationPosition");
      if(!station)continue;
      const b=placement(s,origin)?.point;
      if(!b)continue;
      const [r,x,z]=station.split(","),q=measure(a,b);
      const repair=()=>({title:"Match station to starting position relative to "+leader.name,changes:[stationChange(doc,s.name,a,b)]});
      if(!/^rangebearing$/i.test(r)){
        // Legacy station offsets are world units, not nautical miles.
        if(station.split(",").length===3&&[r,x,z].every(n=>n?.trim()&&Number.isFinite(+n))){
          const scale=1653.5697936324739;
          if(Math.hypot(wrap(b.lon-a.lon)*scale-Number(r),(b.lat-a.lat)*scale-Number(z))>scale/60)
            report(s,"StationPosition","Station differs from the starting offset relative to "+leader.name+" by over a mile.",true,repair());
        }
        continue;
      }
      if(!x?.trim()||!z?.trim()||!Number.isFinite(+x + +z)||+x<0)report(s,"StationPosition","Check station range and bearing.",false,/^rangebearing,/i.test(station)?repair():undefined);
      else if(Math.abs(+x-q.range)>.5||q.range>.5&&Math.abs(wrap(+z-q.bearing))>10)
        report(s,"StationPosition","Station differs from the starting position relative to "+leader.name+".",true,repair());
    }
  }
  return issues;
}
