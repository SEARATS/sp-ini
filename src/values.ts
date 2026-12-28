import {missionOptions,missionRule} from "./scenario-fields";
import {campaignOptions,campaignKeys} from "./campaign-fields";
import fields from "./unit-fields.json";
import { sectionGroup } from "./ini";

const unitFamilies = new Set(["vessels", "aircraft", "land_units", "biologic"]);
const rules = new Map();
function register(family, section, type, keys) {
  keys.forEach(key => rules.set([family, sectionGroup(section), key.toLowerCase()].join("/"), type));
}
for (const [family, sections] of Object.entries(fields))
  for (const [section, types] of Object.entries(sections))
    for (const [type, keys] of Object.entries(types)) register(family, section, type, keys);

register("shared", "General", "number", ["Length", "Beam", "CompartmentsHeight", "FrontalArea", "SideArea", "BottomArea", "Volume"]);
register("shared","HIFR","boolean",["Enabled"]);
register("shared","HIFR","vector3",["Connection","Pickup","Station"]);
register("shared","HIFR","number",["Rate"]);
register("shared","HIFR","integer",["MaxSeaState"]);
register("shared","Measured","number",["FrontalArea","SideArea","BottomArea","Volume"]);
register("shared","WeaponSystem1","boolean",["EarlyLoad"]);
register("shared","WeaponSystem1","number",["AirReadyTrainPosition","AirReadyElevationAngles"]);
register("shared","FlightDeck","boolean",["HasAircraftHangar","TransientHelipadOnly","HelipadCanRefuel","HelipadCanRearm","AllowDeckParkLoadoutChanges"]);
register("shared","TaxiPoint1","boolean",["IsParking"]);
register("shared","TaxiPoint1","integer",["ParkingElevator"]);
register("shared", "SensorData", "count", ["BladesCount"]);
register("shared", "FlightDeck", "count", ["NumberOfDeckZones", "NumberOfElevators", "NumberOfLaunchPoints", "NumberOfRecoveryPoints", "NumberOfTaxiPaths", "NumberOfTaxiPoints"]);
register("shared", "DeckZone1", "count", ["NumberOfPoints"]);
register("shared", "PropulsionSystems", "count", ["NumberOfPropulsionSystems"]);
register("shared", "RudderSystems", "count", ["NumberOfRudderSystems"]);
register("shared", "DepthRudderSystems", "count", ["NumberOfDepthRudderSystems"]);
register("shared", "WeaponSystem1", "count", ["NumberOfGuns", "NumberOfContainers", "NumberOfHatchesPerContainer", "NumberOfAssociatedSensors"]);
register("aircraft", "FlightControls", "count", ["NumberOfAilerons", "NumberOfElevators", "NumberOfElevons", "NumberOfRotors", "NumberOfRudders", "NumberOfSpeedbrakes", "NumberOfSpoilerons"]);
register("aircraft", "WingSweep", "count", ["NumberOfAngles"]);
register("mission", "Environment", "latitude", ["MapCenterLatitude"]);
register("mission", "Environment", "longitude", ["MapCenterLongitude"]);

const armor = ["None", "Minor", "Moderate", "Heavy"];
const boolean = ["True", "False"];
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const isNumber = text => decimal.test(text.trim()) && Number.isFinite(Number(text));
const choices = type => type === "stabilizationMode" ? ["FlightOps","SystemActive"] : type === "armor" ? armor : type === "boolean" ? boolean : campaignOptions[type] ?? missionOptions[type] ?? [];

// Count adjacent transpositions as one typo. The length check bounds the table by the enum label.
function typoDistance(input:string, label:string) {
  const limit=Math.ceil(label.length/3);
  if (!input || Math.abs(input.length-label.length)>limit) return Infinity;
  let prev=Array.from({length:label.length+1},(_,j)=>j), before=prev;
  for (let i=1; i<=input.length; i++) {
    const row=[i];
    for (let j=1; j<=label.length; j++) {
      row[j]=Math.min(prev[j]+1,row[j-1]+1,prev[j-1]+Number(input[i-1]!==label[j-1]));
      if (i>1 && j>1 && input[i-1]===label[j-2] && input[i-2]===label[j-1])
        row[j]=Math.min(row[j],before[j-2]+1);
    }
    before=prev;
    prev=row;
  }
  const distance=prev[label.length];
  return distance<=limit ? distance : Infinity;
}

export function rankedValueFixes(type:string, value:string) {
  const normalize=(text:string)=>text.toLowerCase().replace(/[\s_-]+/g,"");
  const input=normalize(value);
  const ranked=choices(type).map(label=>{
    // Medium describes the Moderate armor level, but the spellings aren't close.
    const distance=type==="armor" && input==="medium" && label==="Moderate" ? 0 : typoDistance(input,normalize(label));
    return {label,distance};
  }).sort((a,b)=>a.distance===b.distance ? 0 : a.distance-b.distance);
  return ranked.map(({label,distance},i)=>({label,preferred:i===0 && distance<(ranked[1]?.distance ?? Infinity)}));
}
const descriptions = { stabilizationMode:"FlightOps or SystemActive", armor: armor.join(", "), boolean: "True or False", integer: "an integer", number: "a number",
  count: "a whole-number count", step: "time|position|rotation|smoothness with a numeric time",
  latitude: "a latitude from -90 to 90", longitude: "a longitude from -180 to 180" };

function scalarType(value) {
  if (boolean.some(v => v.toLowerCase() === value.toLowerCase())) return "boolean";
  if (isNumber(value)) return "number";
  const tuple = value.split(",");
  if (tuple.length >= 2 && tuple.length <= 4 && tuple.every(isNumber)) return "vector" + tuple.length;
  return "text";
}

function valueRule(group, section, key, catalog, owner?:import("./ini").IniSection) {
  if (!section) return;
  const name = key.toLowerCase(), id = sectionGroup(section) + "/" + name;
  if (group==="linear campaign") {
    const kind=campaignKeys(section)?.get(name)?.type;
    if (!kind || kind==="text" || kind==="path") return;
    return {type:kind};
  }
  if(group==="mission") {
    const type=missionRule(section,key);
    if(type)return {type};
  }
  const unit = unitFamilies.has(group);
  if (unit && name === "armortype" && /^(general|controlsystem|mainpowersystem|.*system\d+|.*magazine.*)$/i.test(section))
    return { type: "armor" };
  const type = rules.get(group + "/" + id) || (unit && rules.get("shared/" + id));
  if (group === "animations") {
    if (/^numberof(steps|sequencestoplay)$/.test(name) || (id === "animations/numberofanimations")) return { type: "count" };
    if (/^(?:time|(?:position|rotation)[xyz])\d+$/.test(name)) return { type: "number" };
    if (/^(?:position|rotation)\d+$/.test(name)) return { type: "vector3" };
    if (/^step\d+$/.test(name)) return { type: "step" };
  }
  if (id === "models/numberofsubmodels" || /^colliders\/numberof(?:mesh)?colliders$/.test(id)) return { type: "count" };
  if (type === "integer" && name.startsWith("numberof")) return { type: "count" };
  if (type) return { type };
  const mod=catalog?.dllMods?.key(group,section,name,owner);
  if (mod && catalog.dllMods.enabled(mod.profile) && mod.type!=="text") return {type:mod.type};
  const sample = catalog?.sections.get(sectionGroup(section))?.get(group)?.keys.get(name)?.stock;
  if (sample?.multiple && sample.type !== "text") return { type: sample.type, inferred: true };
}

// Compact steps leave nonnumeric axes unchanged. Stock files use x/y/z, empty fields or None.
function* ignoredStepComponents(value: string) {
  const fields = value.split("|");
  let start = fields[0].length + 1;
  for (const [column, field] of fields.slice(1, 3).entries()) {
    if (!/^(?:none)?$/i.test(field.trim())) {
      let offset = start;
      for (const [axis, component] of field.split(",").entries()) {
        const raw = component.trim();
        if (raw && (axis >= 3 || (!isNumber(raw) && !/^[xyz]$/i.test(raw)))) {
          const at = offset + component.indexOf(raw);
          const name = column === 0 ? "position" : "rotation";
          yield {start: at, end: at + raw.length, message: axis >= 3
            ? "Sea Power ignores " + name + " components after Z."
            : "Sea Power leaves the " + name + " " + "XYZ"[axis] + " axis unchanged for '" + raw + "'."};
        }
        offset += component.length + 1;
      }
    }
    start += field.length + 1;
  }
}

function validValue(type, value) {
  if ((type==="campaignGeneration"||type==="missionScenarioType"||type==="missionMapTheme") && !value) return true;
  if (campaignOptions[type]) return campaignOptions[type].includes(value);
  const options = choices(type);
  if (options.length) return options.some(option => option.toLowerCase() === value.toLowerCase());
  if (type.startsWith("vector")) return scalarType(value) === type;
  if (type === "step") {
    const fields = value.split("|");
    return fields.length === 4 && isNumber(fields[0]);
  }
  if (!isNumber(value)) return false;
  const number = Number(value);
  if (type === "integer" || type === "count") return Number.isInteger(number);
  if (type === "latitude") return Math.abs(number) <= 90;
  if (type === "longitude") return Math.abs(number) <= 180;
  return true;
}

const expected = type => descriptions[type] || campaignOptions[type]?.join(", ") || missionOptions[type]?.join(", ") || type.slice(-1) + " comma-separated numbers";
export { ignoredStepComponents, scalarType, valueRule, validValue, choices, expected };
