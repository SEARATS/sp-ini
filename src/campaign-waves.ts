import {parse,type IniSection} from "./ini";
import {editIniSections,find,get,type Scenario,type Change} from "./scenario";

const lower=(s:string)=>s.trim().toLowerCase();
const yes=(s:string)=>/^true$/i.test(s);
export function presetIds(value="") {
  const seen=new Set<string>();
  return value.split(/[|,;]/).map(s=>s.trim()).filter(s=>{
    if(!s||seen.has(lower(s)))return false;
    seen.add(lower(s));return true;
  });
}

export function waveConfig(doc:Scenario) {
  const force=find(doc,"TaskForceMode"),read=(key:string)=>get(force,key)??"";
  const setting=read("FormationsFileSetting");
  const choice=find(doc,"CampaignSetting_"+setting);
  const valid=setting&&presetIds(get(find(doc,"CampaignSettings"),"Settings")).some(id=>lower(id)===lower(setting))
    &&/^choice$/i.test(get(choice,"Type"))&&/^false$/i.test(get(choice,"EditableInCampaign"));
  const choices=valid?presetIds(get(choice,"Options")):[];
  const file=read("FormationsFile");
  const files=(choices.length?choices:[""]).map(name=>({name,file:read("FormationsFile_"+name)||file}));
  const missions=doc.sections.filter(s=>/^mission[1-9]\d*$/i.test(s.name)).map(s=>({
    id:Number(s.name.slice(7)),section:s.name,waves:presetIds(get(s,"CampaignForcePresets")),
    points:presetIds(get(s,"CampaignForcePresetsPoints")),after:get(s,"HistoricalReinforcementsAfter")||"",
    open:yes(get(s,"HistoricalReinforcementsOnMissionOpen")),reserve:get(s,"HistoricalReinforcementsToReserve")??""
  }));
  return {files,setting,defaultChoice:choices.find(c=>lower(c)===lower(get(choice,"Default")||""))||files[0].name,
    localization:read("CampaignLocalizationFile"),missions,
    reserve:yes(read("EnableMultipleTaskForces"))&&yes(read("UseReserveTaskForce")),
    difficulties:presetIds(read("TaskForceDifficultyPresets")),difficulty:read("DefaultTaskForceDifficultyPreset")||"Moderate",
    refit:read("WavesAutoEquipLoadout"),after:read("WavesAutoEquipLoadoutAfterMissions")?read("WavesAutoEquipLoadoutAfterMissions").split(",").map(v=>v.trim()):[]};
}

export function deliveryState(mission:WaveMission,state:{milestone:boolean;unlocked:boolean;complete:boolean;opened:boolean;granted:boolean}) {
  if(state.granted)return "Already granted";
  if(!mission.after||!state.milestone)return "Waiting for milestone";
  if(!state.unlocked&&!state.complete)return "Mission locked";
  if(mission.open&&!state.opened&&!state.complete)return "Waiting for mission to open";
  return "Ready to deliver";
}

export type WaveMission=ReturnType<typeof waveConfig>["missions"][number];
export type Flight={unit:string;variant:string;count:string;difficulties:string};
export type Hull={unit:string;variant:string;loadout:string;crew:string;offset:string;difficulties:string;aircraft:Flight[]};
export type Pair={unit:string;variant:string};
export type Formation={id:string;name:string;flagship:string;ships:Hull[];aircraft:Flight[];detach:Pair[];errors:string[]};
export const skills=["Green","Trained","Seasoned","Veterans","Ultra"];
const prefix="Force_Preset_";
const entries=(value="")=>value.split("|").filter(Boolean).map(row=>row.split(",").map(v=>v.trim()));
function flights(value:string) {
  return entries(value).map(([unit,variant="",count="",...filters])=>({unit,variant,count,difficulties:filters.join(",")}));
}
function formation(s:IniSection,local:Scenario,language:string):Formation {
  const id=s.name.slice(prefix.length),title="ForcePreset_"+id+"Name",errors:string[]=[];
  const name=get(find(local,"Language_"+language),title)||get(find(local,"Language_en"),title)||id;
  const raw=get(s,"NumberOfUnits")??"0",count=Number(raw);
  // Do not allocate a list based on an untrusted count alone.
  if(!/^\d+$/.test(raw)||count>4096||count>s.keys.length)errors.push("Invalid NumberOfUnits ("+raw+").");
  if(s.keys.some(k=>Number(/^Unit(\d+)Vessel$/i.exec(k.name)?.[1])>count))errors.push("Station beyond NumberOfUnits. Check the count in source.");
  const ships=Array.from({length:errors.length?0:count},(_,i)=>{
    const read=(suffix:string)=>get(s,"Unit"+(i+1)+suffix)??"";
    return {unit:read("Vessel"),variant:read("Variant"),loadout:read("Loadout"),crew:read("CrewSkillOverride"),
      offset:read("FormationOffsetNm"),difficulties:read("Difficulties"),aircraft:flights(read("Aircraft"))};
  });
  const detach=entries(get(s,"DetachUnits")).map(([unit,variant="",...extra])=>{
    if(extra.length)errors.push("Invalid detachment for "+unit+".");
    return {unit,variant};
  });
  return {id,name,ships,detach,flagship:get(s,"FlagshipUnit")??"",aircraft:flights(get(s,"IndependentAircraft")),errors};
}
export function formations(doc:Scenario,local=parse(""),language="en") {
  return doc.sections.filter(s=>/^Force_Preset_.+/i.test(s.name)).map(s=>formation(s,local,language));
}

const key=(p:Pair)=>lower(p.unit)+"|"+lower(p.variant||"Default");
export function stationOffset(value:string) {
  const pair=value.split(",");
  if(pair.length!==2||pair.some(n=>!n.trim()||!Number.isFinite(+n)))return;
  return {x:+pair[0],z:+pair[1]};
}

export function projectWave(presets:Formation[],ids:string[],difficulty:string,submarine:(id:string)=>boolean=()=>false) {
  const level=lower(difficulty)==="custom"?"moderate":lower(difficulty);
  const allowed=(v:string)=>!v.trim()||v.split(",").some(d=>lower(d)===level);
  const errors:string[]=[],hulls=new Set<string>(),detached=new Set<string>();
  let ships=0,aircraft=0;
  const groups=ids.flatMap(id=>{
    const matches=presets.filter(p=>lower(p.id)===lower(id));
    const fail=(message:string)=>errors.push(id+" · "+message);
    if(matches.length!==1){fail(matches.length?"Duplicate preset section.":"Preset not found.");return [];}
    const [p]=matches;
    p.errors.forEach(fail);
    const detach=p.detach.filter(row=>{
      if(!row.unit||!row.variant)fail("Detachments need a vessel and variant.");
      if(detached.has(key(row)))return false;
      detached.add(key(row));return true;
    });
    function eligible(rows:Flight[]) {
      return rows.filter(row=>{
        if(!row.unit||!row.variant||!/^\+?\d+$/.test(row.count)||+row.count<1||+row.count>2147483647) {
          fail("Check aircraft, squadron and count for "+(row.unit||"unnamed flight")+".");return false;
        }
        if(!allowed(row.difficulties))return false;
        aircraft+=Number(row.count);return true;
      });
    }
    const arrivals=p.ships.flatMap((ship,i)=>{
      if(!allowed(ship.difficulties))return [];
      if(!ship.unit)fail("Station "+(i+1)+" needs a vessel.");
      if(hulls.has(key(ship)))fail("Duplicate hull "+ship.unit+" "+(ship.variant||"Default")+".");
      hulls.add(key(ship));
      if(ship.crew&&!skills.some(s=>lower(s)===lower(ship.crew))&&!/^[0-4]$/.test(ship.crew))fail("Unknown crew skill "+ship.crew+".");
      ships++;
      return [{...ship,station:i+1,aircraft:eligible(ship.aircraft)}];
    });
    const independent=eligible(p.aircraft);
    if(!p.ships.length&&!p.aircraft.length&&!p.errors.length)fail("Empty formation.");
    const requested=Number(p.flagship||1),selected=arrivals.find(s=>s.station===requested);
    const flagship=selected&&!submarine(selected.unit)?selected:arrivals.find(s=>!submarine(s.unit));
    if(arrivals.length||independent.length) {
      if(p.flagship&&(!Number.isInteger(requested)||requested<1||requested>p.ships.length||selected&&submarine(selected.unit)))fail("Invalid flagship station.");
      for(const ship of arrivals)if(ship.offset) {
        const point=stationOffset(ship.offset);
        if(submarine(ship.unit)||!point)fail("Invalid station offset for "+ship.unit+".");
        else if(selected&&ship===flagship&&(point.x!==0||point.z!==0))fail("Flagship offset must be 0,0.");
      }
    }
    return [{preset:p,arrivals,independent,detach,flagship:flagship?.station}];
  });
  return {groups,ships,aircraft,detach:detached.size,errors};
}

// Diff only the fields owned by the form. Preserve comments, unknown keys and
// the exact spelling of unchanged lists, including custom difficulty names.
function fields(p:Formation) {
  const result=new Map<string,string>();
  const token=(s:string)=>{if(typeof s!=="string"||/[\r\n|,]/.test(s))throw Error("Invalid formation value.");return s.trim();};
  const filters=(s:string)=>s.split(",").map(token).filter(Boolean).join(",");
  const air=(rows:Flight[])=>rows.map(r=>[token(r.unit),token(r.variant),token(r.count),filters(r.difficulties)].filter((v,i)=>i<3||v).join(",")).join("|");
  result.set("NumberOfUnits",String(p.ships.length));
  result.set("FlagshipUnit",token(p.flagship));
  result.set("DetachUnits",p.detach.map(r=>token(r.unit)+","+token(r.variant)).join("|"));
  result.set("IndependentAircraft",air(p.aircraft));
  p.ships.forEach((ship,i)=>{
    const k="Unit"+(i+1);
    for(const [name,value] of Object.entries({Vessel:token(ship.unit),Variant:token(ship.variant),Loadout:token(ship.loadout),
      CrewSkillOverride:token(ship.crew),FormationOffsetNm:ship.offset,Difficulties:filters(ship.difficulties),Aircraft:air(ship.aircraft)}))
      result.set(k+name,value);
  });
  return result;
}

export function editFormation(text:string,p:Formation,create:boolean) {
  const doc=parse(text),section=prefix+p.id;
  if(!/^[\w .-]+$/.test(p.id)||!p.id.trim())throw Error("Choose a preset ID using letters, numbers, spaces, dots, underscores or hyphens.");
  const original=formations(doc).find(row=>lower(row.id)===lower(p.id));
  if(create===!!original)throw Error(create?"That preset already exists.":"Preset no longer exists.");
  if(original?.errors.length)throw Error(original.errors[0]);
  if(!p.ships.length&&!p.aircraft.length)throw Error("Add a ship or an independent flight.");
  const previous=original?fields(original):new Map<string,string>(),next=fields(p);
  const changes:Change[]=[];
  for(const key of new Set([...previous.keys(),...next.keys()])) {
    if((previous.get(key)||"")!==(next.get(key)||""))changes.push({section,key,value:next.get(key)||null});
  }
  const output=editIniSections(text,doc,changes);
  const updated=formation(find(parse(output),section),parse(""),"en");
  const levels=new Set(["Moderate",...[...updated.ships,...updated.aircraft,...updated.ships.flatMap(s=>s.aircraft)].flatMap(s=>s.difficulties.split(",").filter(Boolean))]);
  for(const level of levels) {
    const error=projectWave([updated],[p.id],level).errors[0];
    if(error)throw Error(error);
  }
  return output;
}
