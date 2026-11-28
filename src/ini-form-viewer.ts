import type {FormAction,FormSection,FormSuggestion} from "./ini-form";

declare function acquireVsCodeApi():{postMessage(message:unknown):void;getState():{line:number;filter:string}|undefined;setState(state:{line:number;filter:string}):void};
const vscode=acquireVsCodeApi(),saved=vscode.getState();
const get=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const dialog=document.querySelector("dialog"),form=document.querySelector("form");
const search=get<HTMLInputElement>("search"),name=get<HTMLInputElement>("name"),value=get<HTMLInputElement>("value");
const apply=get<HTMLButtonElement>("apply"),cancel=get<HTMLButtonElement>("cancel");
const addSection=get<HTMLButtonElement>("add-section"),addProperty=get<HTMLButtonElement>("add-property");
const rename=get<HTMLButtonElement>("rename"),remove=get<HTMLButtonElement>("remove");
let sections:FormSection[]=[],selected=saved?.line,version=0,locked=true,editVersion=0,action:FormAction,pending=false;
search.value=saved?.filter ?? "";
let request=0,items:FormSuggestion[]=[];
const suggestions=get("suggestions");
function filterSuggestions() {
  const query=name.value.trim().toLowerCase();
  const matches=items.filter(item=>item.name.toLowerCase().includes(query));
  suggestions.replaceChildren(...matches.slice(0,100).map(item=>{
    const button=document.createElement("button");
    button.type="button";button.textContent=item.name;
    button.onclick=()=>{
      name.value=item.name;
      suggestions.hidden=true;
      if (action.kind==="addProperty") {
        value.placeholder=item.example ? "Example: "+item.example : "";
        value.focus();
      } else apply.focus();
    };
    return button;
  }));
  suggestions.hidden=!matches.length;
}
name.oninput=()=>{value.placeholder="";filterSuggestions();};

function begin(next:FormAction,title:string,warning="") {
  if (locked) return;
  action=next;editVersion=version;
  get("dialog-title").textContent=title;
  get("confirm").textContent=warning;
  get("confirm").hidden=!warning;
  get("error").hidden=true;
  name.disabled=!("name" in next);value.disabled=!("value" in next);
  get("name-field").hidden=name.disabled;get("value-field").hidden=value.disabled;
  name.value="name" in next ? next.name : "";
  value.value="value" in next ? next.value : "";
  value.placeholder="";items=[];suggestions.hidden=true;
  request++;
  if (next.kind==="addSection" || next.kind==="addProperty") {
    suggestions.hidden=false;suggestions.textContent="Loading suggestions…";
    vscode.postMessage({type:"suggest",request,line:next.kind==="addProperty" ? next.line : undefined});
  }
  apply.textContent=warning ? "Remove" : "Apply";
  dialog.showModal();
  if (warning) cancel.focus();
  else {
    const input=next.kind==="editProperty" ? value : name;
    input.focus();input.select();
  }
}

function sectionList() {
  const nav=document.querySelector("nav"),filter=search.value.toLowerCase();
  const matches=sections.filter(s=>s.name.toLowerCase().includes(filter));
  nav.replaceChildren(...matches.map(s=>{
    const button=document.createElement("button");
    button.textContent=s.name;
    button.title=s.line<0 ? s.name : s.name+" · line "+(s.line+1);
    button.setAttribute("aria-current",String(s.line===selected));
    button.onclick=()=>{selected=s.line;render();};
    return button;
  }));
  if (!matches.length) nav.textContent="No matching sections.";
  vscode.setState({line:selected,filter:search.value});
}

function render() {
  const s=sections.find(s=>s.line===selected) ?? sections[0];
  if (!s) return;
  selected=s.line;sectionList();
  get("heading").textContent=s.name;get("access").hidden=!locked;
  addSection.disabled=locked;addProperty.disabled=locked;
  rename.hidden=remove.hidden=s.line===-1;
  rename.disabled=remove.disabled=locked;
  get("empty").hidden=!!s.properties.length;get("properties").hidden=!s.properties.length;
  const tbody=document.querySelector("tbody");
  tbody.replaceChildren();
  for (const p of s.properties) {
    const row=tbody.insertRow();
    row.insertCell().textContent=p.name;row.insertCell().textContent=p.value;
    const cell=row.insertCell();
    if (locked) continue;
    const edit=document.createElement("button"),del=document.createElement("button");
    edit.textContent="Edit";del.textContent="Remove";
    edit.setAttribute("aria-label","Edit "+p.name);del.setAttribute("aria-label","Remove "+p.name);
    edit.onclick=()=>begin({kind:"editProperty",...p},"Edit property");
    del.onclick=()=>begin({kind:"removeProperty",line:p.line},"Remove property","Remove "+p.name+" from "+s.name+"?");
    cell.append(edit," ",del);
  }
  rename.onclick=()=>begin({kind:"renameSection",line:s.line,name:s.name},"Rename section");
  remove.onclick=()=>begin({kind:"removeSection",line:s.line},"Remove section","Remove ["+s.name+"] and its "+s.properties.length+" properties?");
}

addSection.onclick=()=>begin({kind:"addSection",line:-1,name:""},"Add section");
addProperty.onclick=()=>begin({kind:"addProperty",line:selected,name:"",value:""},"Add property");
search.oninput=sectionList;
cancel.onclick=()=>dialog.close();
dialog.oncancel=e=>{if (pending) e.preventDefault();};
form.onsubmit=e=>{
  e.preventDefault();
  if (pending || locked) return;
  if ("name" in action) action.name=name.value;
  if ("value" in action) action.value=value.value;
  pending=apply.disabled=cancel.disabled=true;
  vscode.postMessage({type:"apply",action,version:editVersion});
};
window.addEventListener("message",({data})=>{
  if (data.request!==undefined) {
    if (data.request===request && dialog.open) {
      items=data.items;filterSuggestions();
      if (data.unavailable) {suggestions.hidden=false;suggestions.textContent="Suggestions unavailable. Enter a name above.";}
    }
    return;
  }
  if (data.error || data.applied) pending=apply.disabled=cancel.disabled=false;
  if (data.error) {
    get("error").textContent=data.error;get("error").hidden=false;
    return;
  }
  if (!data.sections || data.version<version) return;
  const previous=sections.find(s=>s.line===selected);
  version=data.version;sections=data.sections;locked=data.locked;
  if (data.applied) {
    dialog.close();
    if (data.selected!==undefined) {selected=data.selected;search.value="";}
  } else if (dialog.open && !pending && version!==editVersion) {
    get("error").textContent="The document changed. Cancel and reopen this field before applying.";
    get("error").hidden=false;apply.disabled=true;
  }
  if (data.selected===undefined && previous && !sections.some(s=>s.line===selected && s.name===previous.name))
    selected=sections.find(s=>s.name===previous.name)?.line ?? selected;
  render();
});
dialog.onclose=()=>{apply.disabled=false;};
vscode.postMessage({type:"ready"});
