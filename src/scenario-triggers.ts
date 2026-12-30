import {parse} from "./ini";
import {find} from "./scenario";
import {triggers} from "./scenario-logic";
import type {Scenario} from "./scenario";

// Tree order never controls game execution. A timed group stores only what
// the game doesn't know. Read units, targets, weapons and salvo from the INI.
export type TriggerGroup={name:string;ids:string[];arrival?:number};
export type TriggerTree=(string|TriggerGroup)[];
const marker="; @sp-ini:triggers-v1 ";
const record=(tree:TriggerTree)=>marker+JSON.stringify(tree);
export function triggerTree(doc:Scenario):TriggerTree{
  const remaining=new Set(triggers(doc).map(s=>s.name));
  const lines=doc.lines.filter(l=>l.trimStart().startsWith(marker));
  if(!lines.length)return [...remaining];
  const result:TriggerTree=[];
  try{
    const data=JSON.parse(lines[0].trimStart().slice(marker.length));
    if(lines.length!==1||!Array.isArray(data))throw Error();
    for(const row of data){
      if(typeof row==="string"){
        if(remaining.delete(row))result.push(row);
      }else{
        if(typeof row.name!=="string"||!row.name.trim()||!Array.isArray(row.ids)||
          row.arrival!==undefined&&(!Number.isSafeInteger(row.arrival)||row.arrival<0))throw Error();
        const ids=row.ids.filter((id:string)=>remaining.delete(id));
        if(ids.length||row.arrival===undefined)result.push({name:row.name,ids,arrival:row.arrival});
      }
    }
  }catch{throw Error("Check the SP.ini trigger groups comment in source before editing groups.");}
  return [...result,...remaining];
}

export function saveTriggerTree(text:string,tree:TriggerTree){
  const doc=parse(text),mission=find(doc,"Mission");
  if(!mission||doc.modifiers.length)throw Error("Choose a complete scenario.");
  const lines=text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g),eol=text.match(/\r\n|\r|\n/)?.[0]||"\n";
  const index=doc.lines.findIndex(l=>l.trimStart().startsWith(marker));
  const entry=record(tree)+eol;
  if(index<0)lines[mission.line]=lines[mission.line].trimEnd()+eol+entry;
  else lines[index]=entry;
  const result=lines.join("");
  triggerTree(parse(result));
  return result;
}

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
  const index=doc.lines.findIndex(l=>l.trimStart().startsWith(marker));
  if(index>=0){
    const tree=triggerTree(doc).map(item=>typeof item==="string"?move(item):
      {...item,ids:item.ids.map(move).filter(Boolean)}).filter(item=>typeof item==="string"?item:item.arrival===undefined||item.ids.length);
    lines[index]=record(tree)+eol;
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
