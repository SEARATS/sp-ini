import {levels,modes,ruleName,type PageData,type Scope} from "./analysis-settings-model";
interface State {scope?:Scope;profile?:string;kind?:string;filter?:string}
declare function acquireVsCodeApi():{postMessage(m:unknown):void;getState():State|undefined;setState(s:State):void};
const api=acquireVsCodeApi(),state=api.getState() ?? {};
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const scope=el<HTMLSelectElement>("scope"),profile=el<HTMLSelectElement>("profile"),kind=el<HTMLSelectElement>("kind");
const filter=el<HTMLInputElement>("filter"),table=document.querySelector("tbody"),newName=el<HTMLInputElement>("new-name");
const codeMods=document.body.dataset.page==="codeMods";
const label=(text:string)=>text[0].toUpperCase()+text.slice(1).replaceAll("_"," ");
let data:PageData,detected:Set<string>|null|undefined;
const save=()=>api.setState({scope:scope.value as Scope,profile:profile?.value,kind:kind?.value,filter:filter.value});
const group=()=>data?.groups?.find(g=>g.key==="missingEntries."+profile.value+"."+kind.value);
const send=(action:string,key:string,name:string,value?:string)=>api.postMessage({action,key,name,value,scope:scope.value});
filter.value=state.filter ?? "";
if (kind) kind.value=state.kind==="sections"?"sections":"properties";

function row(name:string,id:string,value:string,choices:string[],owned:boolean,detail?:string) {
  const r=table.insertRow(),cell=r.insertCell();
  cell.textContent=name;
  if (detail) {
    const sub=document.createElement("small");sub.textContent=detail;cell.append(sub);
    r.insertCell().textContent=detected===null?"Unavailable":!detected?"Checking…":detected.has(id)?"Detected":"Not detected";
  }
  const select=document.createElement("select");
  select.setAttribute("aria-label",(codeMods?"INI support for ":"Severity for ")+name);
  for (const choice of choices) select.add(new Option(label(choice),choice));
  select.value=value;
  select.onchange=()=>send("set",id,name,select.value);
  r.insertCell().append(select);
  const resetCell=r.insertCell();
  if (owned) {
    const reset=document.createElement("button");reset.textContent="Reset";
    reset.setAttribute("aria-label","Reset "+name+" in "+label(scope.value)+" settings");
    reset.onclick=()=>send("reset",id,name);
    resetCell.append(reset);
  }
}

function render() {
  if (!data) return;
  const previous=document.activeElement?.getAttribute("aria-label");
  table.replaceChildren();
  const query=filter.value.trim().toLowerCase();
  if (codeMods) {
    for (const m of data.mods) if ((m.name+" "+m.dll).toLowerCase().includes(query))
      row(m.name,m.id,m.mode,modes,m.owned,m.dll);
  } else {
    const rules=group();
    el("name").textContent=kind.value==="properties"?"Section / Property":"Section";
    newName.placeholder=kind.value==="properties"?"Section/Property":"Section";
    for (const [name,level] of Object.entries(rules?.values ?? {}).sort(([a],[b])=>a.localeCompare(b)))
      if (name.toLowerCase().includes(query)) row(name,rules.key,level,levels,rules.owned.includes(name.toLowerCase()));
  }
  el("empty").textContent=table.rows.length?"":query?"No matches.":"No rules in this profile.";
  if (previous && document.activeElement===document.body)
    Array.from(table.querySelectorAll<HTMLElement>("[aria-label]")).find(e=>e.getAttribute("aria-label")===previous)?.focus();
}
scope.onchange=()=>{save();api.postMessage({action:"scope",scope:scope.value});};
filter.oninput=()=>{save();render();};
if (profile) {
  kind.onchange=profile.onchange=()=>{newName.value="";newName.setCustomValidity("");save();render();};
  newName.oninput=()=>newName.setCustomValidity("");
  el<HTMLFormElement>("add").onsubmit=e=>{
    e.preventDefault();
    const rules=group();
    if (!rules) return;
    const name=ruleName(rules.key,newName.value);
    if (!name)
      newName.setCustomValidity("Enter "+newName.placeholder+".");
    else if (Object.keys(rules.values).some(k=>k.toLowerCase()===name.toLowerCase()))
      newName.setCustomValidity("This rule already exists.");
    if (!newName.reportValidity()) return;
    send("set",rules.key,name,"warning");newName.value="";filter.value=name;save();render();
  };
}
window.addEventListener("message",({data:message})=>{
  if ("detected" in message) detected=message.detected===null?null:new Set(message.detected);
  if (message.data) {
    data=message.data;
    scope.querySelector<HTMLOptionElement>('[value="workspace"]').disabled=!data.workspace;
    scope.value=data.scope;
    if (profile && !profile.length) {
      const profiles=new Set(data.groups.map(g=>g.key.split(".").slice(1,3).join(".")));
      for (const id of profiles) {
        const [family,type]=id.split(".");
        profile.add(new Option(label(family)+" / "+(type==="untyped"?"No UnitType":type==="vtol"?"VTOL":label(type)),id));
      }
      profile.value=profiles.has(state.profile)?state.profile:"aircraft.aircraft";
    }
  }
  render();
});
api.postMessage({action:"ready",scope:state.scope});
