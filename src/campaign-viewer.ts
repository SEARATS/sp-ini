import "./campaign-viewer.css";
import {entryDialog} from "./campaign-entry-dialog";
import {layout,cardWidth,cardHeight} from "./campaign-layout";
import type {CampaignGraph,MissionNode,GraphAction} from "./campaign-graph";
import {campaignOptions} from "./campaign-fields";

type State={map:boolean;selected?:number;zoom:number;x:number;y:number};
declare function acquireVsCodeApi():{postMessage(msg:unknown):void;getState():State;setState(state:State):void};
const api=acquireVsCodeApi(),saved=api.getState();

function el<K extends keyof HTMLElementTagNameMap>(tag:K,cls="",text="") {
  const item=document.createElement(tag);
  item.className=cls;
  if (text) item.textContent=text;
  return item;
}
function button(label:string,icon:string,run:()=>void,compact=false) {
  const b=el("button");
  b.title=label;b.setAttribute("aria-label",label);
  if (icon) b.append(el("i","codicon codicon-"+icon));
  if (!compact) b.append(label);
  b.onclick=run;
  return b;
}
function svg<K extends keyof SVGElementTagNameMap>(tag:K,attrs:Record<string,string|number>={}) {
  const item=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for (const [name,value] of Object.entries(attrs)) item.setAttribute(name,String(value));
  return item;
}
const title=el("h1"),stats=el("span","stats"),search=el("input"),header=el("header");
const stage=el("main"),sheet=el("div","sheet"),world=el("div","world"),panel=el("aside");
const area=el("div","area"),tools=el("div","tools"),notice=el("div","notice"),mini=svg("svg",{class:"mini"});
const box=svg("rect",{class:"window"}),status=el("div","status"),canvas=el("div","canvas");
const scale=button("100%","",()=>zoomAt(1)),fit=button("Fit campaign","screen-full",()=>fitGraph(),true);
const dialog=entryDialog(msg=>api.postMessage(msg));
let folder="",showMap=saved?.map ?? false;
function create(parent?:number) {
  if (locked || !graph.canAppend) return;
  connecting=undefined;highlight();
  dialog.show(graph,folder,version,parent);
}
const add=button("New entry","add",()=>create());
const mapButton=button("Toggle minimap","map",()=>{showMap=!showMap;size();},true);
const source=button("Open campaign.ini","go-to-file",()=>send("source"),true);
search.type="search";search.placeholder="Find a mission or event";search.setAttribute("aria-label",search.placeholder);
header.append(el("i","codicon codicon-type-hierarchy"),title,stats,search,tools,add,source);
stage.tabIndex=0;stage.setAttribute("aria-label","Campaign graph");
notice.setAttribute("role","status");status.setAttribute("role","status");
tools.append(button("Zoom out","remove",()=>zoomAt(zoom/1.2),true),scale,
  button("Zoom in","add",()=>zoomAt(zoom*1.2),true),fit,mapButton);
sheet.append(world);stage.append(sheet);canvas.append(stage,mini,status);
area.append(canvas,panel);
document.body.append(header,notice,area);

let graph:CampaignGraph,version=0,locked=true,selected=saved?.selected,connecting:number;
let plan:ReturnType<typeof layout>,zoom=saved?.zoom ?? 1;
const cards=new Map<number,HTMLButtonElement>();
const byId=(id:number)=>graph.entries.find(n=>n.id===id);
const label=(id:number)=>"#"+id+"  "+(byId(id)?.name ?? "Missing entry");
const family=(n:MissionNode)=>n.type==="Mission" ? "mission" : "event";
function remember() {
  api.setState({map:showMap,selected,zoom,x:stage.scrollLeft,y:stage.scrollTop});
}
function send(type:string,id=selected,action?:GraphAction) {
  api.postMessage({type,id,action,version});
}
function edit(action:GraphAction) {
  if (!locked) send("edit",selected,action);
}
function overview() {
  if (!plan) return;
  box.setAttribute("x",String((stage.scrollLeft-sheet.offsetLeft)/zoom));
  box.setAttribute("y",String((stage.scrollTop-sheet.offsetTop)/zoom));
  box.setAttribute("width",String(stage.clientWidth/zoom));
  box.setAttribute("height",String(stage.clientHeight/zoom));
  remember();
}
function size() {
  sheet.style.width=plan.width*zoom+"px";sheet.style.height=plan.height*zoom+"px";
  world.style.transform="scale("+zoom+")";
  scale.textContent=Math.round(zoom*100)+"%";scale.title="Actual size";scale.setAttribute("aria-label","Actual size");
  mapButton.setAttribute("aria-pressed",String(showMap));
  mini.style.display=showMap ? "" : "none";
  overview();
}
function zoomAt(next:number,x=stage.clientWidth/2,y=stage.clientHeight/2) {
  if (!plan) return;
  const u=(stage.scrollLeft+x-sheet.offsetLeft)/zoom,v=(stage.scrollTop+y-sheet.offsetTop)/zoom;
  zoom=Math.max(.04,Math.min(2,next));size();
  stage.scrollTo(u*zoom-x+sheet.offsetLeft,v*zoom-y+sheet.offsetTop);overview();
}
function fitGraph() {
  if (plan) zoomAt(Math.min(1,(stage.clientWidth-28)/plan.width,(stage.clientHeight-52)/plan.height));
}
function jump(id:number) {
  const pt=plan.positions.get(id);
  if (!pt) return;
  if (zoom<.55) {zoom=.85;size();}
  stage.scrollTo((pt.x+cardWidth/2)*zoom+sheet.offsetLeft-stage.clientWidth/2,
    (pt.y+cardHeight/2)*zoom-stage.clientHeight/2);
  overview();
}
function highlight() {
  const related=new Set([selected]);
  for (const edge of plan.edges) if (edge.from===selected || edge.to===selected) {
    related.add(edge.from);related.add(edge.to);
  }
  for (const [id,b] of cards) {
    b.setAttribute("aria-pressed",String(id===selected));
    b.classList.toggle("muted",!!selected && !connecting && !related.has(id));
    b.classList.toggle("target",!!connecting && connecting!==id);
    b.classList.toggle("match",!!search.value && matches(id));
  }
  world.querySelectorAll<SVGPathElement>("path.link").forEach(p=>{
    const edge=plan.edges[Number(p.dataset.index)],lit=edge.from===selected || edge.to===selected;
    p.classList.toggle("lit",lit);
    if (lit) p.parentNode.appendChild(p);
    p.setAttribute("marker-end","url(#"+(edge.cycle ? "error" : lit ? "active" : "arrow")+")");
  });
  mini.querySelectorAll("rect.dot").forEach((r,i)=>r.classList.toggle("lit",graph.entries[i].id===selected));
  status.replaceChildren();
  if (connecting) status.append("Select a successor for #"+connecting,button("Cancel","close",()=>select(selected)));
}
function select(id?:number,center=false) {
  connecting=undefined;selected=id;
  inspect();highlight();
  if (center) jump(id);
  remember();
}
function group(name:string) {
  const details=el("details"),head=el("summary","",name),body=el("section");
  details.open=true;details.append(head,body);panel.append(details);
  return body;
}
function inspect() {
  panel.replaceChildren();
  const n=byId(selected);
  panel.classList.toggle("open",!!n);
  const head=el("div","bar");
  head.append(el("span","",n ? "[Mission"+n.id+"]" : "Campaign"));
  panel.append(head);
  if (!n) {
    const branch=group("Branch points"),joins=group("Joins");
    for (const item of graph.entries) {
      const children=graph.entries.filter(child=>child.required.includes(item.id));
      if (children.length>1) branch.append(nav(item.id));
      if (item.required.length>1) joins.append(nav(item.id));
    }
    for (const section of [branch,joins]) if (!section.childElementCount) section.append(el("p","","None"));
    const legend=group("Graph key");
    for (const [icon,text] of [["target","Mission"],["file-text","Story page"],["book","Newspaper"],
      ["arrow-down","Required parent"],["dash","Dashed line · JSON requirement"]]) {
      const row=el("div","key");row.append(el("i","codicon codicon-"+icon),text);legend.append(row);
    }
    return;
  }
  head.append(button("Go to section","go-to-file",()=>send("source"),true),button("Close","close",()=>select(),true));
  const props=el("section","properties");
  panel.append(props);
  props.append(el("h2","",n.name));
  if (n.file) {
    const file=button(n.file.split(/[\\/]/).pop(),"file-code",()=>send("file"));
    file.title=n.file;file.className="filename";props.append(file);
  }
  for (const problem of n.warnings) props.append(el("p","warning",problem));
  const check=el("input"),start=el("label","check");
  check.type="checkbox";check.checked=n.unlocked;check.disabled=locked;
  check.onchange=()=>edit({kind:"IsUnlocked",id:n.id,value:check.checked ? "True" : "False"});
  start.append(check,"Initially unlocked");props.append(start);
  if (n.type==="Mission") {
    const outcome=el("select"),caption=el("label","property","Minimum result");
    for (const name of new Set([...campaignOptions.campaignResult,n.result || "Incomplete"])) outcome.add(new Option(name,name));
    outcome.value=n.result || "Incomplete";outcome.disabled=locked;
    outcome.onchange=()=>edit({kind:"RequiredResult",id:n.id,value:outcome.value});
    caption.append(outcome);props.append(caption);
  }
  const before=group(n.required.length>1 ? "Prerequisites · all required" : "Prerequisites");
  if (!n.required.length) before.append(el("p","","None"));
  for (const id of n.required) {
    const row=el("div","row");row.append(nav(id));
    if (!n.parents.includes(id)) row.append(el("span","stats","JSON"));
    else if (!locked) row.append(button("Remove link from #"+id,"close",()=>edit({kind:"disconnect",id:n.id,parent:id}),true));
    before.append(row);
  }
  const after=group("Unlocks");
  const children=graph.entries.filter(c=>c.required.includes(n.id));
  if (!children.length) after.append(el("p","","None"));
  for (const child of children) after.append(nav(child.id));
  if (!locked) {
    const controls=el("div","actions");
    controls.append(button("Connect","git-branch",()=>{connecting=n.id;highlight();}));
    if (graph.canAppend) controls.append(button("Add after","add",()=>create(n.id)));
    after.append(controls);
  }
  if (n.conditions.length) group("Unlock conditions").append(...n.conditions.map(c=>el("code","",c)));
}
function nav(id:number) {
  const b=button(label(id),"",()=>select(id,true));
  b.replaceChildren(el("span","index",String(id)),el("span","",byId(id)?.name ?? "Missing entry"));
  b.disabled=!byId(id);b.className="nav";return b;
}

function draw() {
  const {positions,width,height,edges}=plan;
  const lines=svg("svg",{width,height}),defs=svg("defs");
  for (const id of ["arrow","active","error"]) {
    const m=svg("marker",{id,markerWidth:7,markerHeight:7,refX:5,refY:3,orient:"auto",markerUnits:"userSpaceOnUse"});
    m.append(svg("path",{d:"M0 0L6 3L0 6Z"}));defs.append(m);
  }
  lines.append(defs);world.replaceChildren(lines);cards.clear();
  mini.replaceChildren();mini.setAttribute("viewBox","0 0 "+width+" "+height);
  mini.style.aspectRatio=width+"/"+height;
  for (const [index,edge] of edges.entries()) {
    const p=svg("path",{class:"link"+(edge.cycle ? " cycle" : edge.conditional ? " conditional" : ""),d:edge.path});
    p.dataset.index=String(index);
    lines.append(p);mini.append(p.cloneNode());
    if (edge.cycle) byId(edge.to).warnings.push("Cycle through #"+edge.from);
  }
  for (const n of graph.entries) {
    const pt=positions.get(n.id);
    const node=el("div","node "+family(n)),b=el("button","card");
    node.style.left=pt.x+"px";node.style.top=pt.y+"px";
    node.style.width=cardWidth+"px";node.style.height=cardHeight+"px";
    const meta=el("div","meta");
    const kind=n.type==="Mission" ? "Mission" : n.type==="FreeEvent" ? "Story" : n.type==="NewspaperEvent" ? "News" : "Entry";
    const icon=n.type==="Mission" ? "target" : n.type==="NewspaperEvent" ? "book" : "file-text";
    meta.append(el("i","codicon codicon-"+icon),kind+" "+n.id);
    if (n.unlocked) meta.append(el("i","codicon codicon-unlock"));
    if (n.conditions.length) meta.append(el("i","codicon codicon-filter"));
    if (n.warnings.length) meta.append(el("i","warning codicon codicon-warning"));
    b.append(meta,el("span","name",n.name));
    b.title=[label(n.id),n.unlocked ? "Initially unlocked" : "",n.result,...n.conditions,...n.warnings].filter(Boolean).join("\n");
    b.onclick=()=>{
      if (connecting && n.id!==connecting) {
        const parent=connecting;connecting=undefined;selected=n.id;
        edit({kind:"connect",id:n.id,parent});
      } else select(n.id,zoom<.55);
    };
    node.append(b);
    if (graph.canAppend && !locked) {
      const plus=button("Add after "+label(n.id),"add",()=>create(n.id),true);
      plus.className="plus";node.append(plus);
    }
    world.append(node);cards.set(n.id,b);
    mini.append(svg("rect",{x:pt.x,y:pt.y,width:cardWidth,height:cardHeight,class:"dot "+family(n)}));
  }
  mini.append(box);
}

function matches(id:number) {
  const q=search.value.trim().toLowerCase();
  return /^#?\d+$/.test(q) ? id===Number(q.replace("#","")) : label(id).toLowerCase().includes(q);
}
search.oninput=()=>highlight();
search.onkeydown=e=>{
  if (e.key!=="Enter") return;
  const results=graph.entries.filter(n=>matches(n.id));
  if (results.length) select(results[(results.findIndex(n=>n.id===selected)+1)%results.length].id,true);
};
document.addEventListener("keydown",e=>{
  if (!dialog.open && e.key==="Escape") select(connecting ? selected : undefined);
});
stage.onscroll=overview;
stage.addEventListener("wheel",e=>{
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    const rect=stage.getBoundingClientRect();
    zoomAt(zoom*Math.exp(-e.deltaY*.002),e.clientX-rect.left,e.clientY-rect.top);
  }
},{passive:false});
stage.onpointerdown=e=>{
  if (e.button!==0 || (e.target as Element).closest("button")) return;
  const x=e.clientX,y=e.clientY,sx=stage.scrollLeft,sy=stage.scrollTop;
  stage.setPointerCapture(e.pointerId);
  stage.onpointermove=p=>stage.scrollTo(sx+x-p.clientX,sy+y-p.clientY);
  stage.onlostpointercapture=()=>{stage.onpointermove=null;};
};
mini.onpointerdown=e=>{
  const move=(event:PointerEvent)=>{
    const rect=mini.getBoundingClientRect();
    stage.scrollTo((event.clientX-rect.left)/rect.width*plan.width*zoom+sheet.offsetLeft-stage.clientWidth/2,
      (event.clientY-rect.top)/rect.height*plan.height*zoom-stage.clientHeight/2);
  };
  mini.setPointerCapture(e.pointerId);mini.onpointermove=move;move(e);
  mini.onlostpointercapture=()=>{mini.onpointermove=null;};
};
new ResizeObserver(()=>{if (plan) size();}).observe(stage);
window.addEventListener("message",e=>{
  const msg=e.data;
  dialog.receive(msg);
  if (!msg.data || msg.version<version) return;
  folder=msg.base;
  const first=!graph,prior=plan?.positions.get(selected);
  graph=msg.data;version=msg.version;locked=msg.locked;connecting=undefined;
  selected=msg.focus ?? (byId(selected) ? selected : undefined);
  plan=layout(graph.entries);
  title.textContent=graph.title;title.title=graph.title;
  stats.textContent=locked ? "Read-only" : graph.entries.length+" entries";
  add.hidden=locked;add.disabled=!graph.canAppend;
  add.title=graph.canAppend ? "New entry" : "Check NumberOfMissions and numbering first";
  notice.textContent=(dialog.open ? "" : msg.error) || graph.notice || (!graph.entries.length ? "No entries yet." : "");
  draw();inspect();highlight();
  if (first && !saved) zoom=Math.max(.84,Math.min(1,(stage.clientWidth-12)/plan.width));
  size();
  if (first && saved) stage.scrollTo(saved.x,saved.y);
  else if (first) stage.scrollLeft=(sheet.offsetWidth-stage.clientWidth)/2;
  else if (msg.focus) jump(msg.focus);
  else if (prior && selected) {
    const next=plan.positions.get(selected);
    stage.scrollBy((next.x-prior.x)*zoom,(next.y-prior.y)*zoom);
  }
  overview();
});
api.postMessage({type:"ready"});
