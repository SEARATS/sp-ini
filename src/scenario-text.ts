import {parse,type IniSection} from "./ini";
import {editIniSections,get,moved,placement,scenarioDraftChanges,shiftedSpawn,type Change,type Point} from "./scenario";
import {lastLine,readSection,sectionSource} from "./ini-section";

export type PositionDraft={lat:string;lon:string;height:string};

export function formChanges(s:IniSection,drafts:ReadonlyMap<string,string>,origin?:Point,pos?:PositionDraft) {
  const changes=scenarioDraftChanges(s,drafts);
  if(pos) {
    if(!pos.lat.trim()||!pos.lon.trim())throw Error("Enter latitude and longitude.");
    changes.push(moved(s,origin,{lat:Number(pos.lat),lon:Number(pos.lon)},pos.height.trim()));
  }
  return changes;
}

// Form edits and map drags move the spawn center once. Direct INI edits
// already specify the final coordinates and need no adjustment.
export function includeSpawnMove(changes:Change[],s:IniSection,origin:Point) {
  const move=changes.find(c=>c.rename==="GeoPosition"&&c.section===s.name);
  if(!move||changes.some(c=>/^RandomSpawnCenter$/i.test(c.key)))return;
  const raw=get(s,"RandomSpawnCenter");
  if(!raw)return;
  const [lat,lon]=move.value.split(",").map(Number);
  changes.push({section:s.name,key:"RandomSpawnCenter",value:shiftedSpawn(raw,placement(s,origin).point,{lat,lon})});
}

export function withSectionEdits(source:string,drafts:ReadonlyMap<string,string>,origin?:Point,pos?:PositionDraft,keepSpawn=true) {
  if(!drafts.size&&!pos)return source;
  const doc=parse(source),s=doc.sections[0];
  const changes=formChanges(s,drafts,origin,pos);
  if(pos&&keepSpawn)includeSpawnMove(changes,s,origin);
  const next=editIniSections(source,doc,changes);
  return source.endsWith("\n")?next:next.replace(/\n$/,"");
}

export function replaceSection(text:string,name:string,source:string) {
  const doc=parse(text),matches=doc.sections.filter(s=>s.name.toLowerCase()===name.toLowerCase());
  if(doc.modifiers.length||matches.length!==1||!doc.sections.some(s=>/^Mission$/i.test(s.name)))
    throw Error("Cannot edit this section safely. Open the scenario in source.");
  const s=matches[0];
  readSection(s.name,source,sectionSource(doc,s));
  const lines=text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g);
  const end=lastLine(s),separator=lines[end].match(/(\r\n|\n|\r)$/)?.[0]??"";
  const eol=text.match(/\r\n|\n|\r/)?.[0]??"\n";
  lines.splice(s.line,end-s.line+1,source.replace(/\r\n|\n|\r/g,eol)+separator);
  return lines.join("");
}
