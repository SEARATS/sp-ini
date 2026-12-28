import {comparisonValue,comparisons} from "./variable-checks";
import type {IniSection} from "./ini";
import {find,get,kinds,sides,unitPattern,type Scenario} from "./scenario";

// Stored tokens from the mission editor. Numeric speeds stay numeric on disk.
export const windDirections=["N","NE","E","SE","S","SW","W","NW"];
export const telegraph:Record<string,string>={
  "-1":"Full reverse","0":"All stop","1":"Ahead ⅓","2":"Ahead ⅔","3":"Ahead standard","4":"Ahead full","5":"Ahead flank"
};
export const conditionTypes=["Time","OnMissionStart","UnitDestroyed","UnitsInTheArea","UnitDetected","UnitClassified",
  "UnitDamageState","TriggerCompleted","TriggerFailed","VariableCheck","HasNoUnitsOfType","NoIncomingWeapons",
  "UnitsAreOutOfAmmo","UnitHasNoGuidanceSystems","AircraftRecovered","Generic","JoinedCondition"];
export const missionOptions:Record<string,string[]>={
  missionScenarioType:["Historical","Fictional"],
  missionFog:["0","1","2","3","4"],
  missionMapTheme:["Auto","Light","Dark"],
  missionCrew:["Green","Trained","Seasoned","Veterans","Ultra"],
  missionTelegraph:["-1","0","1","2","3","4","5"],
  missionFill:["Fill","RadialGradient","CrosshatchLeft","CrosshatchRight","Crosshatch","PlusPattern","Grid","XPattern"],
  missionLine:["Solid","Dashed","Dotted"],
  missionCondition:conditionTypes,
  missionDamage:["IntegrityBelow","AnySensorInoperable","AllSensorsInoperable","AnyWeaponInoperable",
    "AllWeaponsInoperable","AnyPropulsionInoperable","AllPropulsionInoperable"],
  missionCheck:Object.keys(comparisons)
};
export function missionRule(section:string,key:string) {
  if(/^general$/i.test(section)&&/^scenariotype$/i.test(key))return "missionScenarioType";
  if(/^environment$/i.test(section)&&/^fogamount$/i.test(key))return "missionFog";
  if(/^language_/i.test(section)&&/^missionbriefingmaptheme$/i.test(key))return "missionMapTheme";
  if(unitPattern.test(section)) {
    if(/^crewskill$/i.test(key))return "missionCrew";
    if(/^telegraph$/i.test(key)&&/(vessel|submarine)\d+$/i.test(section))return "missionTelegraph";
  }
  if(/^trigger\d+$/i.test(section)) {
    if(/^condition_(?:.+_)?type$/i.test(key))return "missionCondition";
    if(/^condition_(?:.+_)?damageconditionmode$/i.test(key))return "missionDamage";
    if(/^condition_(?:.+_)?checktype$/i.test(key))return "missionCheck";
  }
  if(/^language_/i.test(section))return;
  if(/^fillstyle$/i.test(key))return "missionFill";
  if(/^linestyle$/i.test(key))return "missionLine";
}
export function recoveryPoints(doc:Scenario,unit:IniSection) {
  const side=unitPattern.exec(unit.name)?.[1]?.toLowerCase();
  if(!side)return [];
  const mission=find(doc,"Mission");
  const anchors=find(doc,"GameplayAnchors")?.keys.filter(k=>/^anchor\d+$/i.test(k.name)).map(k=>k.value.toLowerCase());
  return doc.sections.filter(s=>{
    if(!/^true$/i.test(get(s,"AircraftRecovery"))||!/^GameplayAnchor$/i.test(get(s,"Type"))||
      anchors&&!anchors.includes(s.name.toLowerCase()))return false;
    let owner=get(s,"Side")?.toLowerCase();
    if(owner==="blue"||owner==="red")owner=get(mission,owner==="blue"?"PlayerTaskforce":"EnemyTaskforce")?.toLowerCase()??(owner==="blue"?"taskforce1":"taskforce2");
    return owner===side;
  });
}
export function mapColor(raw:string){
  if(!raw)return;
  if(/^[\da-f]{6}$/i.test(raw))return "#"+raw;
  const rgb=raw.split(",").map(v=>v.trim());
  if(rgb.length===3&&rgb.every(v=>/^\d+$/.test(v)&&+v<=255))
    return "#"+rgb.map(v=>(+v).toString(16).padStart(2,"0")).join("");
}
export function missionProperties(s:IniSection) {
  if(/^general$/i.test(s.name))return ["ScenarioAuthor","ScenarioType"];
  if(/^environment$/i.test(s.name))return ["Weather","FogAmount"];
  if(/^language_/i.test(s.name))return ["MissionBriefingMapTheme"];
  if(/^sides$/i.test(s.name))return s.keys.filter(k=>/^side\d+$/i.test(k.name)).flatMap(k=>[k.name+"MapColor",k.name+"MapColorNight"]);
  if(/(Aircraft|Helicopter)\d+$/i.test(s.name))return ["OnboardFuelState","CargoFuelState"];
  return [];
}
export function missionSuggestions(doc:Scenario,s:IniSection,key:string):string[] {
  const fixed=missionOptions[missionRule(s.name,key)];
  if(fixed)return fixed;
  if(/^recoverypoint$/i.test(key))return recoveryPoints(doc,s).map(p=>p.name);
  if(/^action_unitsfromcondition$/i.test(key))return s.keys
    .filter(k=>/^condition_.+_type$/i.test(k.name)&&/^unitsinthearea$/i.test(k.value))
    .map(k=>k.name.slice(10,-5));
  if(/^unitType$|^condition_.*_unittype$/i.test(key))return kinds;
  if(/^side$|taskforce$|_victory$/i.test(key))return sides(doc);
  if(/^relations$/i.test(s.name))return ["Friendly","Hostile","Neutral"];
  if(/^(Action_Set)?WindDirection$/i.test(key))return windDirections;
  if(/^Clouds$/i.test(key))return ["Clear","Scattered","Scattered_1","Scattered_2","Broken","Broken_2","Broken_3","Overcast"];
  if(/_areadisplayside$/i.test(key))return ["None","Blue","Red","Both",...sides(doc)];
  if(/^Shape$/i.test(key))return ["Rectangle","Circle","Oval","Polygon"];
  if(/^telegraph$/i.test(key))return ["0","1","2","3","4","5"];
  return [];
}

export function pretty(name:string) {
  return name.replace(/_/g," ").replace(/([a-z])([A-Z0-9])/g,"$1 $2").replace(/([A-Z])([A-Z][a-z])/g,"$1 $2")
    .replace(/\bNm\b/g,"nm").replace(/\bId\b/g,"ID");
}
export function optionLabel(s:IniSection,key:string,value:string) {
  if(missionRule(s.name,key)==="missionFog")return ["None","Light","Moderate","Dense","Very dense"][+value]??value;
  if(missionRule(s.name,key)==="missionTelegraph"&&Object.hasOwn(telegraph,value))return telegraph[value]+" ("+value+")";
  if(/^Telegraph$/i.test(key)&&/Aircraft\d+$/i.test(s.name)&&/^[0-4]$/.test(value))
    return ["Very low","Low","Medium","High","Very high"][Number(value)]+" ("+value+")";
  return pretty(value);
}

// Protect the last required input, not every field that gets a default in the
// new-condition form. For example a missing MinimumUnits is resolved in game.
export function requiredScenarioField(s:IniSection,key:string,read=(key:string)=>get(s,key)) {
  if(unitPattern.test(s.name))return /^Type$/i.test(key);
  if(/^Mission$/i.test(s.name))return /^NumberOf(?:Triggers|.+(?:Vessels|Submarines|LandUnits|Aircraft|Helicopters|Biologics))$/i.test(key)&&+read(key)>0;
  if(!/^Trigger\d+$/i.test(s.name))return false;
  if(/^ConditionsCompleted$/i.test(key))return s.keys.some(k=>/^Condition_.+_Type$/i.test(k.name));
  const part=conditionField(s,key);
  if(!part)return false;
  const field=part.field.toLowerCase(),value=(id:string)=>read(part.prefix+id)?.trim();
  if(field==="type")return true;
  const type=value("Type")?.toLowerCase();
  if(type==="aircraftrecovered")return ["taskforce","recoveryhost","unittypes"].includes(field);
  if(type==="triggercompleted"||type==="triggerfailed")return field==="triggers";
  if(type==="variablecheck")return field==="variable";
  if(type==="hasnounitsoftype"||type==="noincomingweapons")return field==="taskforce";
  if(type==="unitdetected"||type==="unitclassified") {
    if(field==="taskforce")return true;
  }
  const generated=value("UnitsSpawnAnchor")||value("DynamicGenerationGroupIdentifiers");
  if(type==="unitsinthearea") {
    if(field==="positionnm")return true;
    if(field==="units")return !generated&&!(value("Taskforce")&&(value("UnitType")||value("UnitTypes")));
    if(generated||value("Units"))return false;
    return field==="taskforce"||field==="unittype"&&!value("UnitTypes")||field==="unittypes"&&!value("UnitType");
  }
  if(type==="unitsareoutofammo") {
    if(field==="ammunition")return !value("AmmoCategory");
    if(field==="ammocategory")return !value("Ammunition");
  }
  return field==="units"&&!generated&&["unitdetected","unitclassified","unitdestroyed","unitdamagestate",
    "unitsareoutofammo","unithasnoguidancesystems"].includes(type);
}

// Prefer the value that distinguishes two conditions of the same type.
export function conditionValue(read:(field:string)=>string,resolve:(id:string)=>string) {
  const type=read("Type").toLowerCase();
  const references=(ids:string)=>ids.split(",").map(id=>id.trim()).filter(Boolean).map(resolve).join(", ");
  const amount=(field:string,unit:string)=>read(field)?read(field)+unit:"";
  switch(type) {
    case "time":return amount("Time"," s");
    case "onmissionstart":return "";
    case "variablecheck": {
      const variable=read("Variable"),check=read("CheckType")||"IsTrue";
      if(!variable)return "";
      return variable+" "+comparisonValue(check,read("CompareTo"));
    }
    case "triggercompleted":case "triggerfailed":return references(read("Triggers"));
    case "unitdamagestate": {
      const mode=read("DamageConditionMode")||"IntegrityBelow";
      if(!/^IntegrityBelow$/i.test(mode))return pretty(mode);
      if(read("DamageThresholdPercent"))return "Integrity < "+amount("DamageThresholdPercent","%");
      break;
    }
    case "unitsinthearea":case "generic":
      if(read("AreaRadiusNM"))return amount("AreaRadiusNM"," nm");
      if(type==="generic"&&read("Time"))return amount("Time"," s");
      break;
  }
  const units=read("Units")||read("RecoveryHost")||read("UnitsSpawnAnchor")||read("UnitTypes");
  const target=units?references(units):read("UnitType")||read("Taskforce");
  const minimum=read("MinimumUnits");
  return +minimum>1?"≥ "+minimum+(target?" · "+target:""):target;
}

// Group named and legacy conditions without assuming Condition1, Condition2, etc.
export function conditionField(section:IniSection,key:string) {
  if(!/^Trigger\d+$/i.test(section.name)||!/^Condition_/i.test(key))return;
  const type=section.keys.filter(k=>/^Condition_(?:.+_)?Type$/i.test(k.name))
    .map(k=>k.name.slice(0,-4)).sort((a,b)=>b.length-a.length)
    .find(prefix=>key.toLowerCase().startsWith(prefix.toLowerCase()));
  if(type)return {prefix:type,name:type.slice(10,-1)||"Condition",field:key.slice(type.length)};
}
