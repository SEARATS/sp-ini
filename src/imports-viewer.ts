import type {ImportUsage} from "./import-usage";
declare function acquireVsCodeApi():{postMessage(message:unknown):void;getState():{filter:string}|undefined;setState(value:{filter:string}):void};
interface ImportRow {dir:string;name:string;type:string;analysis:boolean;workspace:boolean;locked?:boolean;primary?:boolean;explicit?:boolean}
const api=acquireVsCodeApi();
const body=document.querySelector("tbody"), filter=document.querySelector<HTMLInputElement>("#filter");
const status=document.getElementById("status"),browse=document.querySelector<HTMLButtonElement>("#browse");
let items:ImportRow[]=[],home="";
let usage:Record<string,ImportUsage>,failed=false;
let available:Set<string>,generation:number;
const expanded=new Set<string>();
filter.value=api.getState()?.filter ?? "";
const mode=document.querySelector<HTMLInputElement>("#only-project");
const sourceNames={projectRoot:"Project root",data:"StreamingAssets",resources:"Resources",mirror:"Unity mirror",
  localMods:"Local mod folders",installedMods:"Installed mods",userMods:"User mods",workshop:"Steam Workshop",game:"Base game"};
const pathNames={directory:"Search directory",resourcesSubdirectory:"Resources subdirectory",dataSubdirectory:"Data subdirectory",
  gameDirectory:"Game installation",localModDirectories:"Local mod folders",workshopDirectories:"Workshop folders"};
function button(label:string,title:string,run:()=>void) {
  const el=document.createElement("button");el.textContent=label;el.title=title;el.setAttribute("aria-label",title);el.onclick=run;
  return el;
}
function settingsRow(parent:HTMLElement,label:string) {
  const row=document.createElement("div"),name=document.createElement("span");
  name.textContent=label;row.className="settings-row";row.append(name);parent.append(row);
  return row;
}
function renderSettings(data:{sources?:{id:string;enabled:boolean}[];subpaths?:Record<string,string>;locations?:Record<string,string|string[]>}) {
  const sources=document.getElementById("source-list");sources.replaceChildren();
  for (const [i,{id,enabled}] of (data.sources ?? []).entries()) {
    const row=document.createElement("li"),label=document.createElement("label"),check=document.createElement("input");
    row.className="settings-row";sources.append(row);
    check.type="checkbox";check.checked=enabled;
    check.disabled=mode.checked && !["projectRoot","resources","data","mirror"].includes(id);
    check.onchange=()=>api.postMessage({action:"source",key:id,enabled:check.checked});
    label.append(check," "+sourceNames[id]);row.append(label);
    for (const step of [-1,1]) {
      const move=button(step<0?"↑":"↓","Move "+sourceNames[id]+(step<0?" up":" down"),()=>api.postMessage({action:"moveSource",key:id,step}));
      move.disabled=i+step<0 || i+step>=data.sources.length;row.append(move);
    }
  }
  const paths=document.getElementById("subpaths");paths.replaceChildren();
  for (const [key,value] of Object.entries(data.subpaths ?? {}))
    settingsRow(paths,pathNames[key]).append(button(value || "Set folder…","Change "+pathNames[key],()=>api.postMessage({action:"subpath",key})));
  const locations=document.getElementById("locations");locations.replaceChildren();
  for (const [key,value] of Object.entries(data.locations ?? {})) {
    const row=settingsRow(locations,pathNames[key]),single=typeof value==="string";
    row.append(button(single?"Choose…":"Add…","Choose "+pathNames[key],()=>api.postMessage({action:"pickFolder",key})));
    const dirs=single ? (value?[value]:[]) : value;
    if (single && !dirs.length) row.insertBefore(document.createTextNode("Detect automatically"),row.lastChild);
    for (const dir of dirs) {
      const line=settingsRow(locations,dir);line.classList.add("folder-path");
      line.append(button("×","Remove "+dir,()=>api.postMessage({action:"clearFolder",key,dir})));
    }
  }
}
mode.onchange=()=>{mode.disabled=true;api.postMessage({action:"mode",enabled:mode.checked});};
function render() {
  const focused=document.activeElement as HTMLElement;
  const match=filter.value.trim().toLowerCase();
  const shown=items.filter(item=>[item.name,item.dir,item.type].some(value=>value.toLowerCase().includes(match)));
  const empty=(item:ImportRow)=>available && !available.has(item.dir) && !usage?.[item.dir];
  const rank=(item:ImportRow)=>empty(item) ? 2 : usage?.[item.dir]?.direct || usage?.[item.dir]?.indirect ? 0 : 1;
  shown.sort((a,b)=>rank(a)-rank(b));
  body.replaceChildren();
  for (const item of shown) {
    const tr=body.insertRow(),name=tr.insertCell(),detail=document.createElement("small");
    const title=document.createElement("strong");title.textContent=item.name;
    name.append(title,detail);detail.textContent=detail.title=item.dir;
    tr.classList.toggle("empty",!!empty(item));
    const type=tr.insertCell(),icon=document.createElement("i");
    type.className="type";icon.className="codicon codicon-"+({Game:"database",Workshop:"cloud-download",Local:"folder",Misc:"file-directory"}[item.type] ?? "folder");
    icon.setAttribute("aria-hidden","true");type.append(icon,item.type);
    const check=document.createElement("input");
    check.type="checkbox";check.checked=item.analysis;check.dataset.dir=item.dir;
    check.disabled=!!item.primary || mode.checked;
    check.setAttribute("aria-label","Use "+item.name+" for static analysis");
    check.onchange=()=>{check.disabled=true;api.postMessage({action:"analysis",dir:item.dir,enabled:check.checked});};
    tr.insertCell().append(check);
    const activity=tr.insertCell(),counts=usage?.[item.dir];
    if (!mode.checked && item.analysis && counts) {
      const details=document.createElement("details"),summary=document.createElement("summary");
      summary.textContent=(["direct","indirect","ambiguous"] as const).filter(k=>counts[k]).map(k=>counts[k]+" "+k).join(", ");
      details.append(summary);details.open=expanded.has(item.dir);
      details.ontoggle=()=>{if(details.isConnected){if(details.open) expanded.add(item.dir);else expanded.delete(item.dir);}};
      counts.examples.forEach(({kind,steps,value},example)=>{
        const trail=document.createElement("div"),end=document.createElement("span");
        trail.className="trail";
        steps.forEach(({label,line},step)=>{
          const source=label+":"+(line+1);
          const open=button((step?"↳ ":"")+source,"Open "+source,()=>{
            api.postMessage({action:"openReference",dir:item.dir,example,step,generation});
          });
          trail.append(open);
        });
        end.textContent="↳ "+value+(kind==="ambiguous"?" (ambiguous)":"");
        trail.append(end);details.append(trail);
      });
      activity.append(details);
    } else activity.textContent=mode.checked && !item.primary ? "Paused" : empty(item) ? "No importable data" : item.primary ? "Current project" : !item.analysis ? "Excluded" : failed ? "Scan unavailable" : usage ? "No references" : "Checking…";
    const access=tr.insertCell();
    if (item.locked===undefined) access.textContent="Editable";
    else {
      const select=document.createElement("select");
      select.setAttribute("aria-label","Access for "+item.name);
      select.add(new Option("Read-only","locked"));select.add(new Option("Editable","editable"));
      select.value=item.locked?"locked":"editable";select.dataset.dir=item.dir;
      select.onchange=()=>{select.disabled=true;api.postMessage({action:"access",dir:item.dir,enabled:select.value==="editable"});};
      access.append(select);
    }
    const workspace=tr.insertCell();
    workspace.className="workspace";
    if (item.workspace) workspace.textContent="Already in workspace";
    else {
      const add=document.createElement("button");
      add.textContent="Add to workspace";add.dataset.dir=item.dir;
      add.setAttribute("aria-label","Add "+item.name+" to workspace");
      add.onclick=()=>{add.disabled=true;api.postMessage({action:"workspace",dir:item.dir});};
      workspace.append(add);
    }
    if (item.explicit) workspace.append(button("×","Remove explicit import "+item.name,()=>api.postMessage({action:"forget",dir:item.dir})));
    if (focused?.dataset.dir===item.dir) tr.querySelector<HTMLElement>(focused.tagName)?.focus();
  }
  browse.disabled=!home;
  document.getElementById("total").textContent=items.length?(match ? shown.length+" of " : "")+items.length+(items.length===1?" import":" imports"):"";
  status.textContent=!home ? "Open a local project folder to adjust its imports." : shown.length ? "" :
    items.length ? "No matching imports." : "No imports found.";
}
for (const action of ["codeMods","missingRules"]) document.getElementById(action).onclick=()=>api.postMessage({action});
browse.onclick=()=>api.postMessage({action:"browse"});
filter.oninput=()=>{api.setState({filter:filter.value});render();};
window.addEventListener("message",({data})=>{
  if (data.items) {
    items=data.items;home=data.home;available=undefined;usage=undefined;failed=false;
    mode.checked=!!data.onlyProject;mode.disabled=!home;
    document.getElementById("mode-note").textContent=mode.checked?"External imports are paused.":"";
    renderSettings(data);
  }
  else if (data.available) available=new Set(data.available);
  else {generation=data.generation;usage=data.used;failed=!!data.usageFailed;}
  document.getElementById("home").textContent=home;
  render();
});
api.postMessage({action:"ready"});
