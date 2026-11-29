import {DiagnosticSeverity, Range, type Diagnostic} from "vscode-languageserver/node";
import {field, sectionGroup, type parse} from "./ini";
import {flightDeckUnit, metresPerUnit, numericValue} from "./unit-context";

const systemSection=/^(?:(?:sensor|weapon|combat|decoy|propulsion|rudder)system#|controlsystem|mainpowersystem|magazine#)$/;
const systemPosition=/^(?:mountposition|attachmentpointposition|position|spawnposition)$/;

export function placementBounds(doc:ReturnType<typeof parse>, family:string):Diagnostic[] {
  if (!["vessels","aircraft","land_units","biologic"].includes(family)) return [];
  const general=doc.sections.find(s=>/^general$/i.test(s.name));
  const length=Number(field(general,"length")?.value);
  // Land installations can span entire runways even when the INI omits Length.
  const floor=family==="land_units" ? 100 : 3;
  const limit=Math.max(floor,Number.isFinite(length) && length>0 ? 2*length/metresPerUnit : 12);
  const issues:Diagnostic[]=[];
  for (const section of doc.sections) {
    const group=sectionGroup(section.name);
    const system=systemSection.test(group) || /magazine$/i.test(field(section,"moduletype")?.value ?? "");
    const deck=/^(?:flightdeck|(?:recoverypoint|launchpoint|elevator|taxipoint|taxipath)#)$/.test(group);
    if (!system && !deck) continue;
    for (const entry of section.keys) {
      const key=entry.name.toLowerCase();
      if (entry.repeated || !(system && systemPosition.test(key) || deck && /position$|waypoints?$/.test(key))) continue;
      for (const match of entry.value.matchAll(/[^|]+/g)) {
        const value=match[0].trim();
        if (!numericValue.test(value)) continue;
        const coords=value.split(",").map(Number);
        if (coords.length!==3 || !coords.every(Number.isFinite)) continue;
        const unit=deck ? flightDeckUnit(group,key,value) : "uu";
        const [x,y,z]=coords;
        let reason:string;
        if (unit==="nmi, ft, nmi") {
          if (Math.hypot(x,z)>50) reason="more than 50 nmi horizontally from the unit";
          else if (Math.abs(y)>30000) reason="more than 30,000 ft vertically from the unit";
        } else if (unit==="uu") {
          const radius=group==="taxipath#" ? limit*4 : limit;
          if (Math.hypot(x,y,z)>radius) reason="outside the expected placement radius of "+Number(radius.toFixed(2))+" uu";
        }
        if (!reason) continue;
        const start=entry.valueStart+match.index+match[0].indexOf(value);
        issues.push({code:"placement-out-of-bounds",severity:DiagnosticSeverity.Warning,source:"Sea Power INI",
          range:Range.create(entry.line,start,entry.line,start+value.length),
          message:`[${section.name}] ${entry.name} is ${reason}. Check the coordinates and their units.`});
      }
    }
  }
  return issues;
}
