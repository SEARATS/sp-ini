import {parse} from "./ini";
import {find} from "./scenario";
import {triggers} from "./scenario-logic";

export type TriggerEdit={id:string;duplicate?:boolean};
const reference=/^(?:Action_(?:EnableTriggers|DisableTriggers|ReactivateTriggers|MissionTimerSourceTrigger)|Condition_.+_Triggers)$/i;

// Inspired by null's trigger operations. Only rewrite typed ID positions. Prose,
// message IDs, condition names and arbitrary mod values are never search/replaced.
export function triggerPlan(text:string,{id,duplicate}:TriggerEdit){
  const doc=parse(text),items=triggers(doc),s=find(doc,id),mission=find(doc,"Mission");
  const counter=mission?.keys.find(k=>/^NumberOfTriggers$/i.test(k.name));
  if(doc.modifiers.length||!items.includes(s)||!counter||counter.repeated||+counter.value!==items.length||
    items.some((_,i)=>!find(doc,"Trigger"+(i+1))))throw Error("Check trigger numbering and counts first.");
  const n=Number(id.slice(7)),next="Trigger"+(items.length+1);
  const lines=text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g),eol=text.match(/\r\n|\n|\r/)?.[0]||"\n";
  const updates:string[]=[];
  const replace=(row:string,start:number,old:string,value:string)=>row.slice(0,start)+value+row.slice(start+old.length);
  lines[counter.line]=replace(lines[counter.line],counter.valueStart,counter.value,String(items.length+(duplicate?1:-1)));
  if(duplicate){
    const copy=["["+next+"]"];
    for(const k of s.keys){
      const value=/^Name$/i.test(k.name)?k.value+" (copy)":reference.test(k.name)?
        k.value.split(",").map(x=>x.trim().toLowerCase()===id.toLowerCase()?next:x).join(","):k.value;
      copy.push(replace(doc.lines[k.line],k.valueStart,k.value,value));
    }
    return {result:lines.join("")+eol+copy.join(eol)+eol,updates,focus:next};
  }
  function move(name:string){
    if(!/^Trigger\d+$/i.test(name))return name;
    const index=Number(name.slice(7));
    if(index===n)return "";
    if(index>items.length)throw Error("Resolve the missing reference to "+name+" first.");
    return index>n?"Trigger"+(index-1):name;
  }
  for(const section of doc.sections){
    if(section===s){
      lines[s.line]="";
      for(const k of s.keys)lines[k.line]="";
      continue;
    }
    const renamed=move(section.name);
    if(renamed!==section.name){
      lines[section.line]=replace(lines[section.line],section.start,section.name,renamed);
      updates.push(section.name+" → "+renamed);
    }
    const layout=/^EditorLogicLayout$/i.test(section.name);
    if(/^Language_/i.test(section.name))continue;
    for(const k of section.keys){
      if(layout){
        const key=move(k.name);
        lines[k.line]=key?replace(lines[k.line],k.start,k.name,key):"";
        continue;
      }
      if(!/\bTrigger\d+\b/i.test(k.value)||/^(Name|Description|ConditionsCompleted)$|Message/i.test(k.name))continue;
      const loc=section.name+" · "+k.name;
      if(!reference.test(k.name)){
        if(k.value.split(",").some(t=>move(t.trim())!==t.trim()))throw Error("Review the reference in "+loc+" before deleting.");
        continue;
      }
      const ids=k.value.split(",").map(t=>t.trim());
      if(ids.some(t=>!/^Trigger\d+$/i.test(t)))throw Error("Review the references in "+loc+".");
      const changed=ids.map(move).filter(Boolean);
      if(!changed.length&&!/^Action_(Enable|Disable|Reactivate)Triggers$/i.test(k.name))
        throw Error("Disconnect or replace the last dependency in "+loc+" first.");
      if(ids.join(",")===changed.join(","))continue;
      if(k.repeated)throw Error("Check duplicate references in "+loc+".");
      updates.push(loc+" → "+(changed.join(", ")||"Remove"));
      lines[k.line]=changed.length?replace(lines[k.line],k.valueStart,k.value,changed.join(",")):"";
    }
  }
  return {result:lines.join(""),updates,focus:items.length===1?"Mission":"Trigger"+Math.min(n,items.length-1)};
}
