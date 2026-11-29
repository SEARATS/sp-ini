import type {parse} from "./ini";
import {flightDeckUnit,numericValue} from "./unit-context";
import {sectionGroup} from "./ini";

export interface Collection {separator:","|"|"; columns:number;variable:boolean;choices?:string[];airGroup?:boolean}

export function formCollection(doc:ReturnType<typeof parse>,section:string,name:string,value:string,type:string,unit?:string):Collection|undefined {
  const id=sectionGroup(section ?? ""),key=name.toLowerCase();
  if (id==="airgroup" && !/^usagepermission_|^allowpartialairstrikes$/i.test(name)) {
    if (!value || value.split("|").every(row=>{const fields=row.split(",");return fields.length>=2 && fields.length<=3;}))
      return {separator:"|",columns:3,variable:true,airGroup:true};
    return;
  }
  const points=/^(?:associated|blocks)(launchpoints|recoverypoints|elevators|taxipoints)$/.exec(key);
  if (points || key==="takeoffrequiresfreelaunchpoints") {
    const prefix=(points?.[1] ?? "launchpoints").slice(0,-1);
    let choices=doc.sections.map(s=>new RegExp("^"+prefix+"(\\d+)$","i").exec(s.name)?.[1]).filter(Boolean);
    choices=[...new Set(choices)].sort((a,b)=>Number(a)-Number(b));
    if (key==="associatedlaunchpoints") {
      const count=doc.sections.find(s=>/^flightdeck$/i.test(s.name))?.keys.find(k=>/^numberoflaunchpoints$/i.test(k.name));
      if (count) choices=choices.filter(n=>Number(n)<=Number(count.value)).map((_,i)=>String(i+1));
      choices.unshift("-1");
    }
    return {separator:",",columns:1,variable:true,choices};
  }
  const waypoints=flightDeckUnit(id,key,value);
  if (waypoints && /waypoints?$/.test(key)) return {separator:"|",columns:3,variable:key.endsWith("waypoints")};
  const values=value.split(",");
  if ((type?.startsWith("vector") && values.length===Number(type.slice(-1))) || (numericValue.test(value) && values.length>1 &&
      (/^speedandrange_/i.test(name) || unit?.split(",").length===values.length || /(?:position|rotation|offset|pivot|scale|color|arc)s?\d*$/i.test(name))))
    return {separator:",",columns:type?.startsWith("vector") ? Number(type.slice(-1)) : values.length,variable:false};
  if (type==="step" || /[{}"\r\n]/.test(value)) return;
  if (/^(role|views|nations|allowedsearchmodes|landingspeeds|supportedaircrafttypes)$/i.test(name))
    return {separator:",",columns:1,variable:true};
  if (type && type!=="text") return;
  const separator=value.includes("|") ? "|" : ",";
  const items=value.split(separator);
  // Prose and expressions retain their text field. The list tool can still be opened explicitly.
  if (items.length>1 && items.every(v=>/^[\w.+:/\\-]+$/.test(v.trim())))
    return {separator,columns:1,variable:true};
}
