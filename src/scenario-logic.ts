// The five connection types and unit status workflow are inspired by null's
// trigger graph. The INI expression stays authoritative, including nested NOTs.
import {launchQueue,routeId} from "./scenario-operations";
import {find,get,sides,unitPattern,type Scenario,type Change} from "./scenario";
import {triggerClauses,triggerExpression,type Clause} from "./trigger-logic";
import {removeCondition} from "./scenario-text";
import {sectionSource} from "./ini-section";

export const connections={
  Completed:"TriggerCompleted",Failed:"TriggerFailed",Enable:"Action_EnableTriggers",
  Reactivate:"Action_ReactivateTriggers",Disable:"Action_DisableTriggers"
};
export type LinkKind=keyof typeof connections;
export type Edge={from:string;to:string;kind:LinkKind;condition?:string};
export const triggers=(doc:Scenario)=>doc.sections.filter(s=>/^Trigger\d+$/i.test(s.name));
const list=(value:string)=>value?.split(",").map(v=>v.trim()).filter(Boolean)??[];
// Shared layout is opt-in. Ignore malformed coordinates and references to old triggers.
export function savedLayout(doc:Scenario){
  const positions:Record<number,{x:number;y:number}>={};
  for(const k of find(doc,"EditorLogicLayout")?.keys??[]){
    if(!/^Trigger\d+$/i.test(k.name)||!find(doc,k.name))continue;
    const coords=k.value.split(",").map(v=>v.trim());
    if(coords.length!==2||coords.some(v=>!v||!(+v>=0&&+v<=999999)))continue;
    const [x,y]=coords.map(Number);
    positions[Number(k.name.slice(7))]={x,y};
  }
  return positions;
}

export function edges(doc:Scenario) {
  const result:Edge[]=[];
  for(const s of triggers(doc))for(const k of s.keys) {
    const cond=/^Condition_(.+)_Triggers$/i.exec(k.name)?.[1];
    const type=cond?get(s,"Condition_"+cond+"_Type"):k.name;
    const kind=(Object.keys(connections) as LinkKind[]).find(x=>connections[x].toLowerCase()===type?.toLowerCase());
    if(!kind||!!cond!==/^(Completed|Failed)$/.test(kind))continue;
    for(const ref of list(k.value))result.push({from:cond?ref:s.name,to:cond?s.name:ref,kind,condition:cond});
  }
  return result;
}
export function timeline(doc:Scenario) {
  return doc.sections.flatMap(s=>{
    if(/^Trigger\d+$/i.test(s.name))return s.keys.flatMap(k=>{
      const condition=/^Condition_(.+)_Type$/i.exec(k.name)?.[1];
      if(!condition&&!/^Condition_Type$/i.test(k.name)||!/^(Time|OnMissionStart)$/i.test(k.value))return [];
      const seconds=/^time$/i.test(k.value)?Number(get(s,condition?"Condition_"+condition+"_Time":"Condition_Time")):0;
      const rule=get(s,"ConditionsCompleted")?.trim();
      return Number.isFinite(seconds)?[{s,seconds,gated:/true/i.test(get(s,"Disabled"))||!!condition&&rule!=="<"+condition+">"}]:[];
    });
    if(routeId.test(s.name))return launchQueue(s).map(seconds=>({s,seconds,gated:/true/i.test(get(s,"Disabled"))}));
    return [];
  }).sort((a,b)=>a.seconds-b.seconds);
}
export function linkEdit(doc:Scenario,edge:Edge,unlink=false):Change[]|{section:string;source:string} {
  const {from,to,kind}=edge,action=connections[kind];
  const target=find(doc,to),source=find(doc,from);
  if(!source||!target||source===target||![from,to].every(id=>/^Trigger\d+$/i.test(id)))throw Error("Choose two different triggers.");
  if(!unlink&&edges(doc).some(e=>e.from===from&&e.to===to&&e.kind===kind))throw Error("Already connected.");
  if(action.startsWith("Action_")) {
    const ids=list(get(source,action)).filter(id=>id!==to);
    if(!unlink)ids.push(to);
    return [{section:from,key:action,value:ids.join(",")||null}];
  }
  const old=get(target,"ConditionsCompleted")?.trim(),terms=old&&triggerClauses(old);
  if(old&&!terms)throw Error("Fix the When expression first.");
  if(unlink){
    const key="Condition_"+edge.condition+"_Triggers";
    const ids=list(get(target,key)).filter(id=>id!==from);
    if(ids.length)return [{section:to,key,value:ids.join(",")}];
    const count=(clauses:Clause[]):number=>clauses.reduce((n,c)=>n+(Array.isArray(c.target)?count(c.target):Number(c.target.toLowerCase()===edge.condition.toLowerCase())),0);
    if(terms&&count(terms)>1)throw Error("This condition is used multiple times. Edit When first.");
    return {section:to,source:removeCondition(sectionSource(doc,target),edge.condition)};
  }
  const base=(kind==="Failed"?"Failed":"After")+from;
  let id=base,i=2;
  while(target.keys.some(k=>k.name.toLowerCase().startsWith("condition_"+id.toLowerCase()+"_")))id=base+i++;
  const prior=terms?triggerExpression(terms):"";
  if(!prior&&target.keys.some(k=>/^Condition_/.test(k.name)))throw Error("Set When for the existing conditions first.");
  return [{section:to,key:"Condition_"+id+"_Type",value:action},{section:to,key:"Condition_"+id+"_Triggers",value:from},
    {section:to,key:"ConditionsCompleted",value:(prior?"("+prior+") AND ":"")+"<"+id+">"}];
}
export function triggerCount(doc:Scenario){
  const list=triggers(doc);
  if(Number(get(find(doc,"Mission"),"NumberOfTriggers")||0)!==list.length||
    !list.every((_,i)=>find(doc,"Trigger"+(i+1))))throw Error("Check trigger numbering first.");
  return list.length;
}

export function triggeredRoute(doc:Scenario,unit:string,waypoints:string,when:number|string):Change[]{
  if(!unitPattern.test(unit)||!find(doc,unit)||!waypoints)throw Error("Choose a unit and its first waypoint.");
  const count=triggerCount(doc),section="Trigger"+(count+1);
  const fields:Record<string,string>={Name:"Route for "+unit,ConditionsCompleted:"<Start>",Action_Units:unit,Action_UnitWaypoints:waypoints};
  if(typeof when==="number"){
    if(!Number.isInteger(when)||when<0||when>2147483647)throw Error("Use whole seconds from mission start.");
    fields.Condition_Start_Type="Time";
    fields.Condition_Start_Time=String(when);
  }else{
    if(!triggers(doc).some(t=>t.name===when))throw Error("Choose an existing trigger.");
    fields.Condition_Start_Type="TriggerCompleted";
    fields.Condition_Start_Triggers=when;
  }
  return [{section:"Mission",key:"NumberOfTriggers",value:String(count+1)},
    ...Object.entries(fields).map(([key,value])=>({section,key,value}))];
}

export function activation(doc:Scenario,units:string[],enabled:boolean,after:string):Change[] {
  if(after&&!triggers(doc).some(s=>s.name===after))throw Error("Choose an existing trigger.");
  if(!units.length||units.some(id=>!unitPattern.test(id)||!find(doc,id)))throw Error("Choose existing units.");
  const count=triggerCount(doc),section="Trigger"+(count+1);
  const values:Record<string,string>={Name:(enabled?"Enable ":"Disable ")+units.join(", "),
    Condition_Start_Type:after?"TriggerCompleted":"OnMissionStart",ConditionsCompleted:"<Start>",
    Action_SetEnabledStatus:String(enabled?"True":"False"),Action_Units:units.join(",")};
  if(after)values.Condition_Start_Triggers=after;
  return [{section:"Mission",key:"NumberOfTriggers",value:String(count+1)},...Object.entries(values).map(([key,value])=>({section,key,value}))];
}
export function messageReferences(doc:Scenario,key:string) {
  return triggers(doc).filter(s=>s.keys.some(k=>/^Action_.+_Message$/i.test(k.name)&&k.value.toLowerCase()===key.toLowerCase()));
}

// Translations share one row. Include custom trigger keys and unattached messages,
// but keep mission titles, intelligence entries and map labels in Translations.
export function scenarioMessages(doc:Scenario){
  const keys=new Map<string,string>(),languages=doc.sections.filter(s=>/^Language_\w+$/i.test(s.name));
  for(const s of triggers(doc))for(const k of s.keys)
    if(/^Action_.+_Message$/i.test(k.name)&&k.value)keys.set(k.value.toLowerCase(),k.value);
  const result=new Map<string,string>();
  for(const lang of languages)for(const entry of lang.keys){
    const id=entry.name.toLowerCase();
    if(result.has(id))continue;
    const formatted=/^(?:Title|Header|From|Body|PopupStyle|MessageRole)\s*=/i.test(entry.value)||/^[^|]*\|[^|]*\|/.test(entry.value);
    if(keys.has(id)||(!/^MapSymbol_/i.test(entry.name)&&(id.includes("message")||formatted)))result.set(id,entry.name);
  }
  for(const [id,name] of keys)if(!result.has(id))result.set(id,name);
  return {languages,keys:[...result.values()]};
}

// Split only known fields at line starts. Equals signs and multiline text
// inside a message body are ordinary text.
export function parseMessage(text:string){
  const fields=new Map<string,string>();
  const chunks=text.split(/^[ \t]*(header|title|body|buttontext|popupstyle|messagerole|from|to|info|subj|precedence|classification|template)[ \t]*=/gim);
  if(chunks.length>1&&!chunks[0].trim()){
    for(let i=1;i<chunks.length;i+=2)fields.set(chunks[i].toLowerCase(),chunks[i+1].replace(/\r?\n$/,""));
  }else if(text.includes("|")){
    const [title,body,button,style,role]=text.split("|");
    fields.set("title",title);fields.set("body",body);
    if(button!==undefined)fields.set("buttontext",button.split(",")[0]);
    if(style)fields.set("popupstyle",style.replace(/^PopupStyle=/i,""));
    if(role)fields.set("messagerole",role.replace(/^MessageRole=/i,""));
  }else fields.set("body",text);
  return fields;
}
export function attachMessage(doc:Scenario,trigger:string,action:string,key:string,language:string,value:string):Change[] {
  if(!/^[\w.-]+$/.test(key)||!value.trim()||get(find(doc,language),key)!==undefined)throw Error("Use a new message key and enter text.");
  const message={section:language,key,value};
  if(!trigger)return [message];
  if(!triggers(doc).some(s=>s.name===trigger)||!sides(doc).some(side=>action==="Action_"+side+"_Message"))throw Error("Choose an existing trigger and side.");
  if(get(find(doc,trigger),action))throw Error("This trigger already has a message on that side.");
  return [message,{section:trigger,key:action,value:key}];
}
