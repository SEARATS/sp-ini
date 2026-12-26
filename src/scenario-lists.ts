import type {IniSection} from "./ini";
import {unitPattern,type Scenario} from "./scenario";
import {variableKey} from "./variable-checks";
import type {Option} from "./scenario-properties";

// Match the route editor even for empty keys, newly added actions and
// different INI casing. Patrol zones use a separate offset format.
export function routeFields(s:IniSection) {
  const keys=new Map<string,string>();
  if(unitPattern.test(s.name)||/^CivilianRoute/i.test(s.name))keys.set("waypoints","Waypoints");
  if(!/^PatrolZone/i.test(s.name))for(const {name} of s.keys) {
    if(/^(action_unit)?waypoints$/i.test(name))keys.set(name.toLowerCase(),name);
  }
  return keys;
}

export function listField(section:string,key:string) {
  if(/^language_/i.test(section))return;
  if(/^Mission$/i.test(section)&&/^.+_Formation\d+$/i.test(key))return {mode:"formation",separator:","} as const;
  if(variableKey.test(key)&&!/^CampaignVariables$/i.test(section))return {mode:"conditions",separator:"|"} as const;
  if(/^(areaPoints|Action_SetRelation)$/i.test(key))return {mode:"rows",separator:"|"} as const;
  if(/^(AllowedUnits|SpawnInterval|DynamicGenerationAllowedNations)$|_UnitsRoles$/i.test(key))return {mode:"rows",separator:","} as const;
  if(/^DynamicGeneration(AllowedTypes|SpawnZone)$/i.test(key))return {mode:"choices",separator:"|"} as const;
  if(/_(units|triggers|enabletriggers|disabletriggers|reactivatetriggers|objectivescompleted|objectivesfailed|objectivescancel|unittypes)$|^(attachedunits|attachedairbases|visiblein|allowedunittypes|weather|spawndifficulty)$/i.test(key))
    return {mode:"choices",separator:","} as const;
}
type ListField=NonNullable<ReturnType<typeof listField>>;

export function formationUnits(doc:Scenario,side:string) {
  return doc.sections.filter(s=>unitPattern.exec(s.name)?.[1].toLowerCase()===side.toLowerCase());
}
export function formationInfo(raw:string) {
  const fields=raw.split("|");
  const mode=fields.length>2&&/^(Local|FollowLeader)$/i.test(fields[1])?fields[1]:"";
  const start=mode?2:1;
  return {mode,name:fields[start]??"",shape:fields[start+1]??""};
}

// Formation members precede a variable-length set of metadata. Keep it
// verbatim, including unknown mod fields, when editing the membership.
export function splitList(value:string,field:ListField) {
  const end=field.mode==="formation"?value.indexOf("|"):-1;
  const head=end<0?value:value.slice(0,end),tail=value.slice(head.length);
  return {entries:head?head.split(field.separator):[],join:(entries:string[])=>entries.join(field.separator)+tail};
}

type Change=(value:string)=>void;
type Draw=(body:HTMLElement,value:string,update:Change)=>void|boolean;

// Mount just one view. Switching representation never writes or normalizes
// the value. Each subsequent view starts with the latest pending edit.
export function listEditor(parent:HTMLElement,header:HTMLElement,key:string,value:string,locked:boolean,
    change:Change,apply:()=>void,draw:Draw) {
  const toggle=document.createElement("button"),body=document.createElement("div");
  body.className="list-body";
  toggle.type="button";toggle.className="list-toggle";header.append(toggle);parent.append(body);
  let text=false;
  const update=(next:string)=>{value=next;change(next);};
  function render() {
    body.replaceChildren();
    if(!text&&draw(body,value,update)===false) {
      text=true;
      body.append(Object.assign(document.createElement("small"),{textContent:"Custom syntax. Edit the original text below."}));
    }
    toggle.textContent=text?"View list":"View text";
    toggle.title=toggle.textContent+" · "+key;
    if(!text)return;
    const raw=document.createElement("textarea");
    raw.className="list-source";raw.value=value;raw.ariaLabel=key;
    raw.readOnly=locked;raw.spellcheck=false;
    raw.oninput=()=>update(raw.value);
    raw.onkeydown=e=>{if(!locked&&e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();apply();}};
    body.append(raw);
    if(document.activeElement===toggle)raw.focus({preventScroll:true});
  }
  toggle.onclick=e=>{
    e.preventDefault();
    if(parent instanceof HTMLDetailsElement)parent.open=true;
    text=!text;render();
  };
  render();
}

let serial=0;
export function orderedList(parent:HTMLElement,key:string,field:ListField,options:Option[],value:string,change:Change,locked:boolean) {
  const {entries,join}=splitList(value,field);
  const list=document.createElement("details"),summary=document.createElement("summary"),rows=document.createElement("div");
  list.className="ref-picker";rows.className="scroll list-rows";
  list.append(summary,rows);parent.append(list);
  const suggestions=document.createElement("datalist");
  suggestions.id="items"+(++serial);
  if(!locked&&options.length) {
    for(const item of options)suggestions.append(new Option(item.label,item.value));
    list.append(suggestions);
  }
  function refresh() {
    summary.textContent=entries.length===1?"1 item":entries.length+" items";
  }
  function action(parent:HTMLElement,title:string,icon:string,run:()=>void) {
    const button=document.createElement("button");
    button.type="button";button.title=title;button.ariaLabel=title;
    const glyph=document.createElement("span");glyph.className="codicon codicon-"+icon;
    button.append(glyph);
    button.onclick=()=>{run();change(join(entries));render();};
    parent.append(button);
    return button;
  }
  function render() {
    refresh();rows.replaceChildren();
    entries.forEach((entry,i)=>{
      const row=document.createElement("div"),edit=document.createElement("input");
      row.className="row";edit.value=entry;edit.readOnly=locked;
      edit.ariaLabel=key+" item "+(i+1);edit.spellcheck=false;
      if(suggestions.isConnected)edit.setAttribute("list",suggestions.id);
      const index=document.createElement("small");
      index.textContent=String(i+1);
      row.append(index,edit);rows.append(row);
      edit.oninput=()=>{entries[i]=edit.value;change(join(entries));refresh();};
      if(locked)return;
      const swap=(to:number)=>{[entries[i],entries[to]]=[entries[to],entries[i]];};
      action(row,"Move up","chevron-up",()=>swap(i-1)).disabled=i===0;
      action(row,"Move down","chevron-down",()=>swap(i+1)).disabled=i===entries.length-1;
      action(row,"Remove item","close",()=>entries.splice(i,1));
    });
  }
  if(!locked) {
    const add=action(list,"Add item","add",()=>entries.push(""));
    add.append(" Add item");
    add.addEventListener("click",()=>rows.lastElementChild.querySelector("input").focus());
  }
  render();
}
