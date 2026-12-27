import {parse,type IniSection} from "./ini";
import {conditionField} from "./scenario-fields";
import {triggerClauses,triggerExpression,type Clause} from "./trigger-logic";
import {checkConditionName,editIniSections,get,moved,placement,scenarioDraftChanges,shiftedSpawn,type Change,type Point} from "./scenario";
import {lastLine,readSection,sectionSource} from "./ini-section";

// Only rename keys belonging to this definition and actual condition references.
// Use the longest matching definition so "Exit" cannot consume "Exit_East".
export function renameCondition(source:string,previous:string,name:string) {
  const doc=parse(source),s=doc.sections[0];
  const matches=(id:string)=>id.toLowerCase()===previous.toLowerCase();
  if(!s||!/^Trigger\d+$/i.test(s.name)||doc.sections.length!==1||get(s,"Condition_"+previous+"_Type")===undefined)
    throw Error("Choose a named trigger condition.");
  checkConditionName(s,name,previous);
  for(const k of s.keys) {
    const part=conditionField(s,k.name),line=doc.lines[k.line];
    if(part&&matches(part.name)) {
      const key="Condition_"+name+"_"+part.field;
      if(!matches(name)&&get(s,key)!==undefined)throw Error("A field named "+key+" already exists.");
      doc.lines[k.line]=line.slice(0,k.start+10)+name+line.slice(k.start+10+previous.length);
    } else {
      let value=k.value;
      if(/^ConditionsCompleted$/i.test(k.name))value=value.replace(/<([^<>]+)>/g,(all,id)=>matches(id.trim())?"<"+name+">":all);
      if(/^Action_UnitsFromCondition$/i.test(k.name)&&matches(value))value=name;
      if(value!==k.value)doc.lines[k.line]=line.slice(0,k.valueStart)+value+line.slice(k.valueStart+k.value.length);
    }
  }
  return doc.lines.join("\n");
}

export function removeCondition(source:string,name:string) {
  const doc=parse(source),s=doc.sections[0];
  if(!s||!/^Trigger\d+$/i.test(s.name)||doc.sections.length!==1||get(s,"Condition_"+name+"_Type")===undefined)
    throw Error("Choose a named trigger condition.");
  const matches=(id:string)=>id?.trim().toLowerCase()===name.toLowerCase();
  const changes:Change[]=[];
  function remove(key:string) { changes.push({section:s.name,key,value:null}); }
  if(matches(get(s,"Action_UnitsFromCondition"))) {
    if(!/^false$/i.test(get(s,"Action_UnitsMatchingCondition")))
      throw Error("Choose another area for affected units before removing "+name+".");
    remove("Action_UnitsFromCondition");
  }
  for(const k of s.keys)if(matches(conditionField(s,k.name)?.name))remove(k.name);
  const expression=get(s,"ConditionsCompleted");
  if(expression) {
    const terms=triggerClauses(expression);
    if(!terms)throw Error("This trigger uses a custom When expression. Remove the condition in Text mode.");
    let changed=false;
    const keep=(term:Clause):boolean=>{
      if(typeof term.target==="string") {
        if(!matches(term.target))return true;
        changed=true;return false;
      }
      term.target=term.target.filter(keep);
      return term.target.length>0;
    };
    const remaining=terms.filter(keep);
    if(changed)changes.push({section:s.name,key:"ConditionsCompleted",value:triggerExpression(remaining)||null});
  }
  return editIniSections(source,doc,changes).replace(/\n$/,"");
}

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

export function replaceSection(text:string,name:string,source:string,layer=false) {
  const doc=parse(text),matches=doc.sections.filter(s=>s.name.toLowerCase()===name.toLowerCase());
  if(matches.length!==1||!layer&&(doc.modifiers.length||!doc.sections.some(s=>/^Mission$/i.test(s.name))))
    throw Error("Cannot edit this section safely. Open the scenario in source.");
  const s=matches[0];
  readSection(s.name,source,sectionSource(doc,s));
  const lines=text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g);
  const end=lastLine(s),separator=lines[end].match(/(\r\n|\n|\r)$/)?.[0]??"";
  const eol=text.match(/\r\n|\n|\r/)?.[0]??"\n";
  lines.splice(s.line,end-s.line+1,source.replace(/\r\n|\n|\r/g,eol)+separator);
  return lines.join("");
}
