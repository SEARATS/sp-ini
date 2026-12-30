import {contentChanges,nextMapId,usesContent} from "./scenario-content";
import {unitChoices} from "./scenario-choices";
import {oppositeKey} from "./variable-checks";
import {field,parse,type IniSection} from "./ini";

export type Scenario = ReturnType<typeof parse>;
export type Point = {lat:number;lon:number};
export type Position = Point & {height:string};
export type Change = {section:string; key:string; value:string|null; rename?:string};
export const unitPattern=/^(.+?)(Vessel|Submarine|LandUnit|Helicopter|Aircraft|Biologic)(\d+)$/i;
export const oldKey=/^RelativePositionIn(?:NM|Km)$/i;
export const get=(s:IniSection,k:string)=>field(s,k.toLowerCase())?.value;
export const find=(doc:Scenario,name:string)=>doc.sections.find(s=>s.name.toLowerCase()===name.toLowerCase());
export function scenarioUnit(s?:IniSection) {
  if(!s||!unitPattern.test(s.name))return;
  const shotUnit=get(s,"Type");
  if(!shotUnit)return;
  if(/[,|]/.test(shotUnit)){
    try{
      const main=unitChoices(shotUnit).reduce((a,b)=>a.weight>=b.weight?a:b);
      return {shotUnit:main.type,appearance:main.variants?.split("/")[0]??(get(s,"SquadronReference")||get(s,"VariantReference")),
        loadout:main.loadout??get(s,"LoadoutVariant")};
    }catch{return;}
  }
  return {shotUnit,appearance:get(s,"SquadronReference")||get(s,"VariantReference"),loadout:get(s,"LoadoutVariant")};
}
export const wrap=(lon:number)=>((lon+180)%360+360)%360-180;
export const format=(n:number)=>String(Number(n.toFixed(6)));
export const geo=(p:Point)=>format(p.lat)+","+format(p.lon);
export const valid=(p:Point)=>Math.abs(p.lat)<=90 && Math.abs(p.lon)<=180;
function number(s:string) {
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s?.trim()) ? Number(s) : NaN;
}
export function mapCenter(doc:Scenario):Point|undefined {
  const env=find(doc,"Environment");
  if (!env || env.keys.filter(k=>/^MapCenter(Latitude|Longitude)$/i.test(k.name)).length!==2 ||
      doc.sections.filter(s=>/^environment$/i.test(s.name)).length!==1) return;
  const p={lat:number(get(env,"MapCenterLatitude")),lon:number(get(env,"MapCenterLongitude"))};
  if(valid(p)) return p;
}
export function position(value:string,origin?:Point,relative=false,km=false):Position|undefined {
  const v=value?.split(",").map(s=>s.trim());
  if (!v || (v.length!==3 && (relative || v.length!==2))) return;
  const height=v[relative?1:2] ?? "0";
  if (!height || (!Number.isFinite(number(height)) && !/^(?:grounded|shallow|deep|verydeep|low|p|periscope|abovelayer|belowlayer|surface|current)$/i.test(height))) return;
  const p={lat:number(v[0]),lon:number(v[1]),height};
  if (relative) {
    if (!origin) return;
    // Mirror Sea Power's single precision vector scaling before converting to degrees.
    // Both axes use the same factor, even far from the equator.
    const scale=(n:number)=>km ? Math.fround(Math.fround(n)*Math.fround(0.5399568)) : Math.fround(n);
    const degrees=(n:number)=>Math.fround(scale(n)*Math.fround(27.559496))/1653.5697936324739;
    p.lat=origin.lat+degrees(number(v[2]));
    p.lon=wrap(origin.lon+degrees(number(v[0])));
    if (km) {
      if (!Number.isFinite(number(height))) return;
      p.height=String(Math.trunc(scale(number(height))));
    }
  }
  if (valid(p)) return p;
}
export function placement(s:IniSection,origin?:Point) {
  const entries=s.keys.filter(k=>oldKey.test(k.name) || /^GeoPosition$/i.test(k.name));
  if (entries.length!==1 || s.keys.some(k=>/^(PositionRelativeTo|PositionsList(?:_.*)?)$/i.test(k.name))) return;
  const entry=entries[0],legacy=oldKey.test(entry.name);
  const point=position(entry.value,origin,legacy,/km$/i.test(entry.name));
  if (point) return {entry,point,legacy};
}
export function moved(s:IniSection,origin:Point|undefined,target:Point,height?:string):Change {
  const loc=placement(s,origin);
  if (!loc || !unitPattern.test(s.name) || !valid(target)) throw Error("Cannot resolve the unit position.");
  const value=geo(target)+","+(height??loc.point.height);
  if (!position(value)) throw Error("Enter a valid altitude or depth.");
  return {section:s.name,key:loc.entry.name,rename:"GeoPosition",value};
}
const randomKey=/^RandomSpawn(Center|Range|Direction)$/i;
export function shiftedSpawn(raw:string,from:Point,target:Point) {
  const [east,depth,north,...rest]=raw.split(",");
  if (rest.length || !depth?.trim() || !Number.isFinite(number(east)+number(north)))
    throw Error("Check the random spawn center before moving the spawn area.");
  const nm=1653.5697936324739/27.559496;
  const x=Number(east)+wrap(target.lon-from.lon)*nm;
  const z=Number(north)+(target.lat-from.lat)*nm;
  return [format(x),depth,format(z)].join(",");
}
export function conversions(doc:Scenario) {
  const changes:Change[]=[], skipped:string[]=[], reasons=new Map<string,string>();
  const origin=mapCenter(doc);
  const seen=new Set<string>(),duplicates=new Set<string>();
  for(const {name} of doc.sections) {
    const id=name.toLowerCase();
    if(seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  const environments=doc.sections.filter(s=>/^environment$/i.test(s.name));
  for (const s of doc.sections) {
    if(!unitPattern.test(s.name) || !s.keys.some(k=>oldKey.test(k.name))) continue;
    const loc=placement(s,origin);
    const reason=duplicates.has(s.name.toLowerCase())?"Duplicate unit section":
      get(s,"PositionRelativeTo")?"Position relative to another unit":
      !origin?(environments.length>1?"Multiple environments · lines "+environments.map(s=>s.line+1).join(", "):"Missing or invalid map center"):
      !loc?.legacy?"Ambiguous or invalid position":s.keys.some(k=>randomKey.test(k.name))?"Random spawn":
      doc.modifiers.length || !find(doc,"Mission")?"Check source directives":"";
    if(reason){skipped.push(s.name);reasons.set(s.name,reason);}
    else changes.push(moved(s,origin,loc.point));
  }
  return {changes,skipped,reasons};
}
export function route(value:string,origin?:Point) {
  return value.split("|").map((raw,index)=>{
    const coords=raw.split(/[¦/]/,1)[0],absolute=/^geo,/i.test(coords);
    const point=position(absolute?coords.slice(4):coords,origin,!absolute);
    return {point,index,suffix:raw.slice(coords.length)};
  });
}
export function reorderWaypoint(value:string,origin:Point|undefined,from:number,to:number) {
  const points=route(value,origin);
  if(!points[from]?.point||!points[to]?.point||points.slice(Math.min(from,to),Math.max(from,to)+1).some(w=>!w.point))
    throw Error("Move points within a continuous route.");
  const tokens=value.split("|");
  tokens.splice(to,0,tokens.splice(from,1)[0]);
  return tokens.join("|");
}
export function editRoute(value:string,origin:Point|undefined,target:Point|null,index?:number,height?:string) {
  const parts=value ? value.split("|") : [];
  if (index===undefined) {
    if(!target) throw Error("Missing waypoint.");
    parts.splice(/^loop$/i.test(parts.at(-1)) ? parts.length-1 : parts.length,0,"geo,"+geo(target)+","+(height??"0"));
  } else {
    const wp=route(value,origin)[index];
    if (!wp?.point) throw Error("Cannot resolve waypoint.");
    if(target) parts[index]="geo,"+geo(target)+","+(height??wp.point.height)+wp.suffix;
    else parts.splice(index,1);
  }
  return parts.length===1 && /^loop$/i.test(parts[0]) ? "" : parts.join("|");
}

export const missionCount=/^(?:NumberOf(?:Triggers|CivilianRoutes|PatrolZones|.+(?:Vessels|Submarines|LandUnits|Aircraft|Helicopters|Biologics))|.+_NumberOfFormations)$/i;
// SceneCreator's load defaults. MapInitialZoom inherits the UI setting.
export const environmentDefaults={Date:"1970,1,1",Time:"0,0",ConvertTimeToLocal:"False",SeaState:"4",Clouds:"Clear",
  WindDirection:"N",Weather:"",FogAmount:"",LoadBackgroundData:"False",MapInitialZoom:""};
export const missionDefaults={Difficulty:"0",PlayerTaskforce:"Player",EnemyTaskforce:"Enemy",NeutralTaskforce:"Neutral"};
export function scenarioDefault(section:string,key:string,weather=""){
  const lookup=(table:Record<string,string>)=>table[Object.keys(table).find(name=>name.toLowerCase()===key.toLowerCase())];
  if(/^environment$/i.test(section)){
    if(/^LambertMarginNm$/i.test(key))return "1";
    if(/^fogamount$/i.test(key))return weather.split(",").some(w=>/^fog$/i.test(w.trim()))?"2":"0";
    return lookup(environmentDefaults);
  }
  if(/^mission$/i.test(section))return lookup(missionDefaults)??(missionCount.test(key)?"0":
    /_RulesOfEngagement$/i.test(key)?"Restricted":/_RelativePositionsScale$/i.test(key)?"1":/_Nation$/i.test(key)?"":undefined);
  if(/^sides$/i.test(section)&&/^Side\d+MapColor(Night)?$/i.test(key))return "";
  if(/^relations$/i.test(section)&&(key.includes(",")||/^default$/i.test(key)))return "";
}

// Only reset explicitly edited properties. An unrelated save must not strip
// authored defaults or mod-specific values.
export function scenarioDraftChanges(s:IniSection,drafts:ReadonlyMap<string,string>):Change[] {
  const changes:Change[]=[];
  const byName=new Map([...drafts].map(([key,value])=>[key.toLowerCase(),{key,value}]));
  for(const [key,value] of drafts) {
    const fallback=scenarioDefault(s.name,key,byName.get("weather")?.value??get(s,"Weather"));
    if(fallback!==undefined&&(!value||value===fallback)){
      changes.push({section:s.name,key,value:null});
      continue;
    }
    const peer=oppositeKey(key);
    if(peer&&unitPattern.test(s.name)) {
      const other=byName.get(peer.toLowerCase());
      if(!value) {
        if(other?.value&&get(s,peer)===undefined)continue;
        changes.push({section:s.name,key,value:null});
        continue;
      }
      if(other?.value===""&&get(s,key)===undefined&&get(s,peer)!==undefined) {
        changes.push({section:s.name,key:other.key,rename:key,value});
        continue;
      }
    }
    changes.push({section:s.name,key,value});
  }
  return changes;
}

export function editScenario(text:string,changes:Change[]) {
  const doc=parse(text);
  if(!find(doc,"Mission"))throw Error("Edit this file in the text editor.");
  for(const c of changes)if(unitPattern.test(c.section)&&/^type$/i.test(c.key)&&c.value&&/[,|]/.test(c.value))unitChoices(c.value);
  const normalized=changes.map(c=>/^mission$/i.test(c.section)&&missionCount.test(c.key)&&c.value==="0"?{...c,value:null}:c);
  return editIniSections(text,doc,contentChanges(doc,normalized));
}

function backgroundRenumber(section:string,key:string,rename:string) {
  if(!/^BackgroundData$/i.test(section))return false;
  const pattern=/^(Background\w+File)(\d+)(_.+)$/i;
  const a=pattern.exec(key),b=pattern.exec(rename);
  return a&&b&&a[1].toLowerCase()===b[1].toLowerCase()&&a[3]===b[3]&&+b[2]>0&&+b[2]<+a[2];
}

// Missions and theater rosters share the same line-preserving edits.
export function editIniSections(text:string,doc:Scenario,changes:Change[],allowIdentical=false) {
  if(doc.modifiers.length)throw Error("Edit this file in the text editor.");
  const eol=text.match(/\r\n|\n|\r/)?.[0]??"\n";
  const lines=text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g);
  const additions=new Map<string,string[]>(), touched=new Set<string>();
  for (const {section,key,value,rename} of changes) {
    const normalized=section.toLowerCase();
    if (!section.trim() || !key.trim() || /[\[\]\r\n;#=]|\/\//.test(section+key) ||
        (value!==null && (typeof value!=="string" || /[\r\n]/.test(value))) ||
        (rename && !backgroundRenumber(section,key,rename) && !((oldKey.test(key)||/^geoposition$/i.test(key))&&rename==="GeoPosition") &&
          !(unitPattern.test(section)&&oppositeKey(key)?.toLowerCase()===rename.toLowerCase()&&get(find(doc,section),rename)===undefined)))
      throw Error("Invalid section, key or value.");
    const id=normalized+"\n"+key.toLowerCase();
    const matches=doc.sections.filter(s=>s.name.toLowerCase()===normalized);
    const entries=matches[0]?.keys.filter(k=>k.name.toLowerCase()===key.toLowerCase())??[];
    if (touched.has(id) || matches.length>1 || entries.length>1&&(!allowIdentical||entries.some(k=>k.value!==entries[0].value))) throw Error("Ambiguous entry in ["+section+"] for "+key+".");
    touched.add(id);
    if (value!==null && parse(key+"="+value).entries[0]?.value!==value.trim())
      throw Error("The value contains an INI comment marker. Edit it in source.");
    for(const k of entries) {
      const line=lines[k.line];
      if(value===null) lines[k.line]="";
      else lines[k.line]=line.slice(0,k.start)+(rename??k.name)+line.slice(k.start+k.name.length,k.valueStart)+value+line.slice(k.valueStart+k.value.length);
    }
    if(!entries.length&&value!==null) {
      const name=matches[0]?.name??section;
      if (!additions.has(name)) additions.set(name,[]);
      additions.get(name).push(key+"="+value);
    }
  }
  for(const [name,keys] of additions) {
    const section=find(doc,name);
    if(section) {
      const line=section.keys.at(-1)?.line??section.line;
      lines[line]+=(lines[line].endsWith("\n")||lines[line].endsWith("\r")?"":eol)+keys.join(eol)+eol;
    } else lines.push(eol+"["+name+"]"+eol+keys.join(eol)+eol);
  }
  return lines.join("");
}

export const starter='[Language_en]\nName=New scenario\nDescription=\n\n[File]\nFormatVersion=2.0.0\n\n'+
  '[Environment]\nDate=1982,4,25\nTime=12,0\nConvertTimeToLocal=True\nSeaState=3\nClouds=Scattered\nWindDirection=N\nMapCenterLatitude=-54\nMapCenterLongitude=-36.6\n\n'+
  '[Mission]\nDifficulty=2\nPlayerTaskforce=Taskforce1\nEnemyTaskforce=Taskforce2\nNeutralTaskforce=Neutral\nNumberOfTriggers=0\n\n'+
  '[Sides]\nSide1=Taskforce1\nSide2=Taskforce2\nSide3=Neutral|Civilian\n\n[Relations]\nTaskforce1,Taskforce2=Hostile\nTaskforce1,Neutral=Neutral\nTaskforce2,Neutral=Neutral\n';
export const kinds=["Vessel","Submarine","Aircraft","Helicopter","LandUnit","Biologic"];
export function sides(doc:Scenario) {
  const mission=find(doc,"Mission");
  return [...new Set([...(find(doc,"Sides")?.keys.filter(k=>/^Side\d+$/i.test(k.name)).map(k=>k.value.split("|")[0])??[]),
    ...["Player","Enemy","Neutral"].map(k=>get(mission,k+"Taskforce")),
    ...doc.sections.map(s=>unitPattern.exec(s.name)?.[1]),
    ...mission?.keys.map(k=>/^NumberOf(Neutral|Taskforce\d+)(?:Vessels|Aircraft|Helicopters|LandUnits|Submarines|Biologics)$/i.exec(k.name)?.[1])??[]].filter(Boolean))];
}
export function createItem(doc:Scenario,kind:string,side:string,name:string,p:Point,members:string[]=[],reference?:string,heading=0) {
  const changes:Change[]=[];
  function put(section:string,values:Record<string,string>) {
    for(const [key,value] of Object.entries(values)) changes.push({section,key,value});
  }
  function next(key:string,registry="Mission") {
    const n=Number(get(find(doc,registry),key)??0)+1;
    if(!Number.isSafeInteger(n)||n<1) throw Error("Invalid count for "+key);
    put(registry,{[key]:String(n)});
    return n;
  }
  let section=kind;
  const unit=kinds.includes(kind);
  if(unit || ["Trigger","CivilianRoute","PatrolZone"].includes(kind)) {
    const prefix=(unit?side:"")+kind;
    section=prefix+next("NumberOf"+prefix+(kind==="Aircraft"?"":"s"));
    if(unit) {
      if(!name) throw Error("Select a unit type.");
      const air=["Aircraft","Helicopter"].includes(kind);
      put(section,{Type:name,...(air?{SquadronReference:reference||"Squadron1"}:{VariantReference:reference||"Variant1"}),
        GeoPosition:geo(p)+","+(air?"1000":"0"),Heading:String(heading),Telegraph:"2",CrewSkill:"Trained"});
    } else if(kind==="Trigger") put(section,{Name:name||section,Disabled:"False",Condition_Condition1_Type:"Time",
      Condition_Condition1_Time:"60",ConditionsCompleted:"<Condition1>"});
    else if(kind==="CivilianRoute") put(section,{Name:name||section,OperationKey:section,Taskforce:side,
      UnitType:"Vessel",AllowedUnits:"",SpawnFrom:"",DespawnAt:"",MaxUnits:"1",SpawnInGroupsOf:"1",StartTime:"0",SpawnInterval:"1200,1600",Waypoints:"",Disabled:"True"});
    else put(section,{ID:section,Name:name||section,Taskforce:side,Type:"CAP",Center:geo(p)+",0",
      AreaPoints:"-0.1,-0.1,0|-0.1,0.1,0|0.1,0.1,0|0.1,-0.1,0",AttachedUnits:"",AttachedAirbases:"",PatrolAltitudeFeet:"10000"});
  } else if(["Zone","Symbol","Anchor"].includes(kind)) {
    const registry={Zone:"Zones",Symbol:"MapSymbols",Anchor:"GameplayAnchors"}[kind];
    const key=kind+(kind!=="Anchor"&&usesContent(doc)?nextMapId(doc,kind):next("NumberOf"+kind+"s",registry));
    section=kind==="Symbol"?"MapSymbol_"+key:key;
    if(get(find(doc,registry),key)!==undefined) throw Error(key+" already registered.");
    put(registry,{[key]:section});
    put(section,{...(kind==="Zone"?{Type:"Deployment",Shape:"Rectangle",WidthNm:"10",HeightNm:"5"}:
      kind==="Anchor"?{Type:"GameplayAnchor",AircraftRecovery:"True",RecoveryRadiusNm:"10"}:{Kind:"Label",VisibleIn:"CampaignMap,BriefingMap"}),
      Side:side,GeoPoint:geo(p),LockPosition:"False",LabelKey:section+"Label"});
    put("Language_en",{[section+"Label_en"]:name||section});
  } else if(kind==="Formation") {
    if(members.length<2) throw Error("Choose a leader and at least one other unit.");
    const key=side+"_Formation"+next(side+"_NumberOfFormations");
    if(get(find(doc,"Mission"),key)!==undefined) throw Error("Formation already exists.");
    section="Mission";
    put(section,{[key]:members.join(",")+"|Local|"+(name||key)+"|LineAstern|1.5|OverrideSpawnPositions"});
  } else if(kind==="Objective") {
    section=side+"_Objectives";
    if(!/^\w+$/.test(name)||get(find(doc,section),name)!==undefined || get(find(doc,"Language_en"),"Objective_"+name)!==undefined)
      throw Error("Use a unique objective identifier with letters, digits or underscores.");
    put(section,{[name]:"20,-20,Complete,Main"});
    put("Language_en",{["Objective_"+name]:name});
  } else if(kind==="Side") {
    section="Sides";
    const n=(find(doc,section)?.keys.filter(k=>/^side\d+$/i.test(k.name)).length??0)+1;
    if(!/^\w+$/.test(name)||sides(doc).includes(name)||get(find(doc,section),"Side"+n)!==undefined) throw Error("Choose a unique side identifier.");
    put(section,{["Side"+n]:name});
    for(const other of sides(doc)) put("Relations",{[other+","+name]:"Neutral"});
  } else throw Error("Unknown mission item.");
  if(!["Formation","Objective","Side"].includes(kind)&&find(doc,section)) throw Error("Check scenario counts. "+section+" exists.");
  return {changes,section};
}

// A snapshot survives a source edit but never retains a live section or a
// reference to its existing formation. Allocate IDs against the destination.
export function copyUnit(s:IniSection,origin?:Point) {
  const pose=placement(s,origin),id=unitPattern.exec(s.name);
  if(!pose||!id||!get(s,"Type"))return;
  const skip=/^(GeoPosition|RelativePositionInNM|RelativePositionInKm|Waypoints|TaskForceModeAnchor|TaskForceModePlaceholderUnit)$/i;
  return {kind:kinds.find(k=>k.toLowerCase()===id[2].toLowerCase()),side:id[1],type:get(s,"Type"),point:pose.point,
    fields:s.keys.filter(k=>!skip.test(k.name)).map(k=>({key:k.name,value:k.value}))};
}
export function pasteUnit(doc:Scenario,copy:ReturnType<typeof copyUnit>,p:Point,keepSpawn=false) {
  if(!copy||!valid(p))throw Error("Select a unit and a valid position first.");
  const {section,changes}=createItem(doc,copy.kind,copy.side,copy.type,p);
  const entries=changes.filter(c=>c.section==="Mission");
  for(const field of copy.fields) {
    if(randomKey.test(field.key)&&!keepSpawn)continue;
    if(/^RandomSpawnCenter$/i.test(field.key)) {
      entries.push({section,key:field.key,value:shiftedSpawn(field.value,copy.point,p)});
    } else entries.push({section,...field});
  }
  entries.push({section,key:"GeoPosition",value:geo(p)+","+copy.point.height});
  return {section,changes:entries};
}

// Scenario unit IDs are positional. Never compact a list or orphan a reference silently.
export function conditionDefaults(type:string,center:Point):Record<string,string> {
  switch(type) {
    case "Time":return {Time:"60"};
    case "UnitsInTheArea":return {PositionNM:"geo,"+geo(center)+",0",AreaRadiusNM:"5",Units:"",MinimumUnits:"1"};
    case "UnitDamageState":return {DamageConditionMode:"IntegrityBelow",DamageThresholdPercent:"70",Units:"",MinimumUnits:"1"};
    case "UnitDetected":
    case "UnitClassified":return {Taskforce:"",Units:"",MinimumUnits:"1"};
    case "UnitDestroyed":return {Units:"",MinimumUnits:"1"};
    case "HasNoUnitsOfType":return {Taskforce:"",UnitType:""};
    case "UnitsAreOutOfAmmo":
    case "UnitHasNoGuidanceSystems":return {Units:""};
    case "AircraftRecovered":return {Taskforce:"",UnitTypes:"",RecoveryHost:"",MinimumUnits:"1"};
    case "TriggerCompleted":
    case "TriggerFailed":return {Triggers:""};
    case "VariableCheck":return {Variable:"",CheckType:"IsTrue"};
    default:return {};
  }
}
export function nextConditionName(s:IniSection) {
  let n=1;
  while(s.keys.some(k=>k.name.toLowerCase().startsWith("condition_condition"+n+"_")))n++;
  return "Condition"+n;
}

export function checkConditionName(s:IniSection,name:string,previous?:string) {
  if(!/^[\p{L}\p{N}_-]+$/u.test(name))throw Error("Use letters, numbers, underscores or hyphens for the condition name.");
  if(name.toLowerCase()!==previous?.toLowerCase()&&get(s,"Condition_"+name+"_Type")!==undefined)
    throw Error("A condition named "+name+" already exists.");
}

export function addCondition(s:IniSection,type:string,operator:string,center:Point,group=false,id=nextConditionName(s)) {
  if(!/^Trigger\d+$/i.test(s.name)||get(s,"Condition_Type")!==undefined)
    throw Error("This trigger uses a single unnamed condition. Edit it under Properties.");
  checkConditionName(s,id);
  const prefix="Condition_"+id+"_";
  const existing=get(s,"ConditionsCompleted")?.trim();
  if(!existing && s.keys.some(k=>/^Condition_/i.test(k.name)))throw Error("Set ConditionsCompleted before adding another condition.");
  const fields:Record<string,string>={[prefix+"Type"]:type,ConditionsCompleted:(existing?(group?"("+existing+")":existing)+" "+operator+" ":"")+"<"+id+">"};
  for(const [field,value] of Object.entries(conditionDefaults(type,center)))fields[prefix+field]=value;
  return Object.entries(fields).map(([key,value])=>({section:s.name,key,value}));
}
