import type {ImportUsage} from "./import-usage";
declare function acquireVsCodeApi():{postMessage(message:unknown):void;getState():{filter:string}|undefined;setState(value:{filter:string}):void};
interface ImportRow {dir:string;name:string;type:string;analysis:boolean;workspace:boolean;locked?:boolean;primary?:boolean}
const api=acquireVsCodeApi();
const body=document.querySelector("tbody"), filter=document.querySelector<HTMLInputElement>("#filter");
const status=document.getElementById("status"),browse=document.querySelector<HTMLButtonElement>("#browse");
let items:ImportRow[]=[],home="";
let usage:Record<string,ImportUsage>,failed=false;
let available:Set<string>;
const expanded=new Set<string>();
filter.value=api.getState()?.filter ?? "";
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
    check.disabled=!!item.primary;
    check.setAttribute("aria-label","Use "+item.name+" for static analysis");
    check.onchange=()=>{check.disabled=true;api.postMessage({action:"analysis",dir:item.dir,enabled:check.checked});};
    tr.insertCell().append(check);
    const activity=tr.insertCell(),counts=usage?.[item.dir];
    if (item.analysis && counts) {
      const details=document.createElement("details"),summary=document.createElement("summary");
      summary.textContent=(["direct","indirect","ambiguous"] as const).filter(k=>counts[k]).map(k=>counts[k]+" "+k).join(", ");
      details.append(summary);details.open=expanded.has(item.dir);
      details.ontoggle=()=>{if(details.isConnected){if(details.open) expanded.add(item.dir);else expanded.delete(item.dir);}};
      for (const example of counts.examples) {
        const line=document.createElement("small");line.textContent=example;details.append(line);
      }
      activity.append(details);
    } else activity.textContent=empty(item) ? "No importable data" : item.primary ? "Current project" : !item.analysis ? "Excluded" : failed ? "Scan unavailable" : usage ? "No references" : "Checking…";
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
    if (focused?.dataset.dir===item.dir) tr.querySelector<HTMLElement>(focused.tagName)?.focus();
  }
  browse.disabled=!home;
  document.getElementById("total").textContent=items.length?(match ? shown.length+" of " : "")+items.length+(items.length===1?" import":" imports"):"";
  status.textContent=!home ? "Open a local project folder to adjust its imports." : shown.length ? "" :
    items.length ? "No matching imports." : "No imports found.";
}
browse.onclick=()=>api.postMessage({action:"browse"});
filter.oninput=()=>{api.setState({filter:filter.value});render();};
window.addEventListener("message",({data})=>{
  if (data.items) {items=data.items;home=data.home;available=undefined;usage=undefined;failed=false;}
  else if (data.available) available=new Set(data.available);
  else {usage=data.used;failed=!!data.usageFailed;}
  document.getElementById("home").textContent=home;
  render();
});
api.postMessage({action:"ready"});
