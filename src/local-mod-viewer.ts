import "./local-mod-viewer.css";
import {modNameError,projectPaths} from "./mod-name";

declare function acquireVsCodeApi(): {postMessage(message:unknown):void};
const api=acquireVsCodeApi();
const el=(id:string)=>document.getElementById(id);
const search=el("search") as HTMLInputElement;
const title=el("name") as HTMLInputElement;
const folder=el("folder") as HTMLSelectElement;
const preset=el("preset") as HTMLSelectElement;
const create=el("create") as HTMLButtonElement;
let mods:{dir:string;name:string}[]=[],busy=false;

function request(type:string,index?:number,name?:string) {
  if (busy) return;
  el("error").textContent="";
  busy=true;
  document.querySelector("main").setAttribute("aria-busy","true");
  validate();
  api.postMessage({type,index,name,preset:preset.value,git:type==="create" && (el("git") as HTMLInputElement).checked});
}

function icon(name:string) {
  const node=document.createElement("i");
  node.className="codicon codicon-"+name;
  return node;
}
function render() {
  const query=search.value.trim().toLowerCase();
  const results=el("results");
  results.replaceChildren();
  mods.forEach(({name,dir},index)=>{
    if (!(name+" "+dir).toLowerCase().includes(query)) return;
    const row=document.createElement("button");
    row.className="row";
    row.title=dir;
    const text=document.createElement("span"),label=document.createElement("strong"),path=document.createElement("small");
    label.textContent=name;
    path.textContent=dir;
    text.append(label,path);
    row.append(icon("folder"),text,icon("chevron-right"));
    row.onclick=()=>request("open",index);
    results.append(row);
  });
  el("notice").textContent=results.childElementCount ? "" : query ? "No matching mods." : "No local mods found.";
}
function validate() {
  const error=modNameError(title.value);
  el("validation").textContent=title.value && error || "";
  el("contents").textContent=preset.value==="campaign"
    ? "Two linked missions with plotted courses, neutral traffic and timed triggers."
    : preset.value==="scenario"
    ? "A three-minute navigation exercise with a frigate, a merchant ship and two triggers."
    : "Only the mod name and description.";
  const name=error ? "<mod name>" : title.value;
  const destination=el("destination");
  destination.textContent=folder.value ? folder.value.replace(/[\\/]+$/,"")+"\\"+name : "Choose the folder where you want to create your mod.";
  if(folder.value)for(const file of projectPaths(name,preset.value)){
    const row=document.createElement("span");
    row.append(icon("file-code"),file);
    destination.append(row);
  }
  create.disabled=busy || !!error || !folder.value;
}
function setPage(creating:boolean) {
  el("library").hidden=creating;
  el("creation").hidden=!creating;
  el("error").textContent="";
  (creating ? title : search).focus();
  validate();
}
el("manual").onclick=()=>api.postMessage({type:"manual"});
el("new").onclick=()=>setPage(true);
el("cancel").onclick=el("back").onclick=()=>setPage(false);
el("browse").onclick=()=>request("browse");
el("location").onclick=()=>request("location");
el("refresh").onclick=()=>request("refresh");
search.oninput=render;
title.oninput=preset.onchange=folder.onchange=()=>{el("error").textContent="";validate();};
document.querySelector("form").onsubmit=event=>{
  event.preventDefault();
  if (!create.disabled) request("create",folder.selectedIndex,title.value);
};
window.addEventListener("keydown",e=>{
  if (e.key==="Escape" && !el("creation").hidden && !busy) setPage(false);
});
window.addEventListener("message",({data})=>{
  if (data.type==="page") setPage(data.creating);
  if (data.type==="list" || data.type==="location") {
    const folders:string[]=data.gameFolders ?? data.folders;
    folder.replaceChildren(...folders.map(path=>new Option(path,path)));
    folder.selectedIndex=data.index ?? 0;
    if (data.type==="list") {mods=data.mods;render();}
  }
  if (data.type==="error") {
    el("notice").textContent="";
    el("error").textContent=data.message;
  }
  if (data.type==="ready") {
    busy=false;
    document.querySelector("main").removeAttribute("aria-busy");
    validate();
  }
});
request("start");
