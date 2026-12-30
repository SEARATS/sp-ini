import "./event-viewer.css";
import {attr,parsePage,renderPage} from "./event-render";
import {bodyKey,pageElements,imageKey,campaignResource,type PageChange} from "./event-xml";

declare function acquireVsCodeApi():{postMessage(msg:unknown):void};
const api=acquireVsCodeApi();
document.body.innerHTML=`<header>
  <i class="codicon codicon-file-media"></i><strong></strong><span id="state"></span>
  <div class="tools">
    <button id="out" title="Zoom out"><i class="codicon codicon-remove"></i></button>
    <button id="scale" title="Actual size">100%</button>
    <button id="in" title="Zoom in"><i class="codicon codicon-add"></i></button>
    <button id="fit" title="Fit page"><i class="codicon codicon-screen-full"></i>Fit</button>
  </div>
  <button id="source" title="Show selected element in XML"><i class="codicon codicon-go-to-file"></i>XML</button>
  <button id="discard" hidden>Discard</button><button id="apply" hidden>Apply changes</button>
</header>
<div role="alert" hidden></div>
<main><section><div id="sheet"></div></section>
<aside>
  <details id="variables" open hidden>
    <summary>Preview variables</summary>
    <div id="samples"></div>
  </details>
  <div class="bar">Page elements<span id="count"></span></div>
  <input id="search" type="search" placeholder="Filter text, names or images" aria-label="Filter elements">
  <div id="layers"></div>
  <div class="bar">Properties<span id="kind"></span></div>
  <div id="properties"></div>
</aside></main>
<footer><span id="size"></span><span id="status"></span></footer>`;
const get=(s:string)=>document.querySelector<HTMLElement>(s);
const stage=get("section"),sheet=get("#sheet"),layers=get("#layers"),props=get("#properties");
const filter=get("#search") as HTMLInputElement,alert=get("[role=alert]");
const apply=get("#apply") as HTMLButtonElement,discard=get("#discard") as HTMLButtonElement;
let version=0,locked=true,selected:number,zoom=0,scale=1,busy=false;
let page:ReturnType<typeof renderPage>,items:ReturnType<typeof pageElements>,nodes:Element[]=[];
const images=new Map<string,string>();
const variables=new Map<string,boolean>();
const edits=new Map<string,PageChange>(),indices=new Map<Element,number>();
type Message={name:string;version:number;locked:boolean;xml:string;images:string[][];error:string;applied:boolean};
let latest:Message,conflict=false;
const post=(type:string,extra={})=>api.postMessage({type,version,...extra});
const label=(e:Element)=>attr(e,"x:Name") || attr(e,"Name") || attr(e,"Text") ||
  page?.textSetters.get(e)?.getAttribute("Value") || attr(e,"Content") || imageKey(attr(e,"Source") || attr(e,"ImageSource")) || e.localName;
function warn(message:string) {
  alert.textContent=message;alert.hidden=!message;
}
function controls() {
  discard.hidden=apply.hidden=!edits.size;
  discard.disabled=busy;apply.disabled=busy || conflict || locked;
  get("#state").textContent=locked ? "Read-only" : edits.size ? edits.size+" pending" : "";
  for (const input of props.querySelectorAll<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>("textarea,input,select")) input.disabled=locked || busy || conflict;
}
function resize() {
  if (!page) return;
  scale=zoom || Math.max(.03,Math.min((stage.clientWidth-48)/page.width,(stage.clientHeight-48)/page.height,1));
  sheet.style.width=page.width*scale+"px";sheet.style.height=page.height*scale+"px";
  page.paper.style.transform="scale("+scale+")";
  get("#scale").textContent=Math.round(scale*100)+"%";
}
function setZoom(z:number) {
  zoom=z ? Math.max(.05,Math.min(3,z)) : 0;
  resize();
  if (zoom && selected!==undefined) highlight(true);
}
new ResizeObserver(resize).observe(stage);
get("#out").onclick=()=>setZoom(scale/1.25);
get("#in").onclick=()=>setZoom(scale*1.25);
get("#fit").onclick=()=>setZoom(0);
get("#scale").onclick=()=>setZoom(1);
get("#source").onclick=()=>post("source",{index:conflict ? undefined : indices.get(page?.textSetters.get(nodes[selected]))??selected});
apply.onclick=()=>{
  if (!edits.size || apply.disabled) return;
  busy=true;controls();post("apply",{changes:[...edits.values()]});
};
discard.onclick=()=>load(latest);
document.addEventListener("keydown",e=>{
  if (e.key==="Enter" && (e.ctrlKey || e.metaKey)) {e.preventDefault();apply.click();}
});
function highlight(center=false) {
  for (const el of document.querySelectorAll(".selected")) el.classList.remove("selected");
  if (selected===undefined) return;
  const selector='[data-index="'+selected+'"]';
  const block=sheet.querySelector(selector),row=layers.querySelector(selector);
  block?.classList.add("selected");row?.classList.add("selected");
  if (center && block) block.scrollIntoView({block:"nearest",inline:"nearest"});
  row?.scrollIntoView({block:"nearest"});
}
function samples() {
  const samplesList=get("#samples");
  samplesList.replaceChildren();
  get("#variables").hidden=!page.variableNames.size;
  for(const name of page.variableNames) {
    const caption=document.createElement("label"),choice=document.createElement("select");
    caption.textContent=name;
    for(const [text,value] of [["Unset",""],["True","true"],["False","false"]])choice.add(new Option(text,value));
    choice.value=String(variables.get(name)??"");
    choice.onchange=()=>{
      if(choice.value)variables.set(name,choice.value==="true");else variables.delete(name);
      paint();list();select(selected);
    };
    caption.append(choice);samplesList.append(caption);
  }
}
function paint() {
  page=renderPage(nodes[0],indices,images,variables);
  sheet.replaceChildren(page.paper);
  page.fit();resize();highlight();
  get("#size").textContent=page.width+" × "+page.height;
  const status=get("#status");
  const problems=[...page.missing].map(key=>"Missing image · "+key).concat([...page.unsupported].map(tag=>"Unsupported · "+tag));
  status.textContent=problems.length ? problems.join("    ") : page.variableNames.size ?
    "Preview only · Campaign variables are not saved" : "Layout preview · In-game bindings and triggers are inactive";
  status.title=problems.join("\n");
}
function list() {
  layers.replaceChildren();
  const q=filter.value.trim().toLowerCase();
  const rendered=new Set(Array.from(sheet.querySelectorAll<HTMLElement>("[data-index]"),el=>Number(el.dataset.index)));
  for (const [i,e] of nodes.entries()) {
    if (!rendered.has(i) && e.localName!=="ImageBrush") continue;
    if (!["TextBlock","Run","Image","ImageBrush","Button","Bold","Italic","Span"].includes(e.localName)) continue;
    const value=label(e);
    const activeText=page.textSetters.get(e)?.getAttribute("Value")??"";
    if (![value,activeText,attr(e,"Text"),attr(e,"Source"),e.localName,e.textContent].some(s=>s.toLowerCase().includes(q))) continue;
    const row=document.createElement("button"),icon=document.createElement("i"),title=document.createElement("span");
    row.dataset.index=String(i);
    icon.className="codicon codicon-"+(e.localName.startsWith("Image") ? "file-media" : e.localName==="Button" ? "link" : "symbol-string");
    title.textContent=value===e.localName && e.textContent.trim() ? e.textContent.trim() : value;
    row.title=activeText || attr(e,"Text") || value;
    row.append(icon,title);row.onclick=()=>select(i,true);layers.append(row);
  }
  get("#count").textContent=String(layers.childElementCount);
}
filter.oninput=()=>{list();highlight();};
sheet.onclick=event=>{
  const el=(event.target as Element).closest<HTMLElement>("[data-index]");
  if (el) select(+el.dataset.index);
};
function select(i:number,center=false) {
  selected=i;
  highlight(center);
  props.replaceChildren();props.scrollTop=0;
  const e=nodes[i];
  get("#kind").textContent=e?.localName ?? "";
  if (!e) {props.textContent="Select an element on the page or in the list.";return;}
  const link=attr(e,"CommandParameter");
  if (campaignResource(link) && /\.x(?:a)?ml$/i.test(link)) {
    const open=document.createElement("button");
    open.textContent="Open linked page";open.title=link;open.onclick=()=>post("link",{path:attr(e,"CommandParameter")});
    props.append(open);
  }
  const keys=[...items[i].fields.keys()].filter(k=>!/^xmlns(?::|$)/.test(k));
  const priority=(k:string)=>["Text","Content",bodyKey,"Source","ImageSource"].includes(k) ? 0 : 1;
  const setter=page.textSetters.get(e);
  const fields=keys.sort((a,b)=>priority(a)-priority(b)).map(key=>({owner:e,key}));
  if(setter)fields.unshift({owner:setter,key:"Value"});
  for (const {owner,key} of fields) {
    const text=owner===setter||priority(key)===0 && !key.endsWith("Source");
    const input=document.createElement(text ? "textarea" : "input");
    const caption=document.createElement("label");
    caption.textContent=owner===setter?"Text for this outcome":key===bodyKey ? "Text" : key;
    const index=indices.get(owner),id=index+":"+key,read=()=>key===bodyKey ? owner.textContent : attr(owner,key);
    input.value=read();
    if (input instanceof HTMLTextAreaElement) input.rows=Math.max(3,Math.min(12,Math.ceil(input.value.length/34)));
    input.oninput=()=>{
      const value=input.value;
      if (key===bodyKey) owner.textContent=value;else owner.setAttribute(key,value);
      const original=originals.get(id);
      if (original===value) edits.delete(id);else edits.set(id,{index,key,value});
      controls();paint();
    };
    input.onchange=()=>{list();highlight();};
    caption.append(input);
    if ((key==="Source" || key==="ImageSource") && images.size) {
      const pick=document.createElement("select");
      pick.setAttribute("aria-label","Choose campaign image");
      pick.add(new Option("Choose campaign image…",""));
      for (const [name] of latest.images.slice().sort(([a],[b])=>a.localeCompare(b))) pick.add(new Option(name,name));
      pick.onchange=()=>{
        if (!pick.value) return;
        input.value="{Binding Assets["+pick.value+"]}";
        input.dispatchEvent(new Event("input"));input.dispatchEvent(new Event("change"));
      };
      caption.append(pick);
    }
    props.append(caption);
  }
  if (!fields.length) props.textContent="No editable attributes. Open XML to add properties.";
  controls();
}
const originals=new Map<string,string>();

function load(msg:Message) {
  locked=msg.locked;version=msg.version;busy=conflict=false;
  edits.clear();indices.clear();originals.clear();images.clear();
  get("strong").textContent=msg.name;warn("");
  for (const [key,url] of msg.images) images.set(key.toLowerCase(),url);
  try {
    items=pageElements(msg.xml);
    nodes=Array.from(parsePage(msg.xml).ownerDocument.getElementsByTagName("*"));
    if (items.length!==nodes.length) throw Error("The XML structure could not be mapped to the source.");
    for (const [i,e] of nodes.entries()) {
      if (e.tagName!==items[i].tag) throw Error("The XML structure changed.");
      indices.set(e,i);
      for (const key of items[i].fields.keys()) originals.set(i+":"+key,key===bodyKey ? e.textContent : attr(e,key));
    }
    paint();samples();list();
    select(nodes[selected] ? selected : undefined);
  } catch (e) {
    page=undefined;selected=undefined;nodes=[];get("#variables").hidden=true;
    for (const id of ["#kind","#count","#size","#status"]) get(id).textContent="";
    layers.replaceChildren();sheet.replaceChildren();props.replaceChildren();
    warn(e.message+" Open XML to edit the source.");
  }
  controls();
}
window.addEventListener("message",e=>{
  const msg:Message=e.data;
  if (typeof msg.xml!=="string") return;
  if (msg.version<version || msg.version<latest?.version) return;
  latest=msg;busy=false;
  if (edits.size && !msg.applied) {
    images.clear();
    for (const [key,url] of msg.images) images.set(key.toLowerCase(),url);
    if (nodes.length) paint();
    locked=msg.locked;
    conflict=msg.version!==version;
    warn(conflict ? "The XML changed outside this view. Discard pending edits to reload." : msg.error);
    controls();return;
  }
  load(msg);
  if (msg.error) warn(msg.error);
});
post("ready");
