import "./campaign-viewer.css";
import {layout,cardWidth,cardHeight} from "./campaign-layout";
import type {CampaignGraph,MissionNode,GraphAction} from "./campaign-graph";
import {campaignOptions} from "./campaign-fields";

type State={selected?:number;zoom:number;x:number;y:number};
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
const add=button("Add entry","add",()=>edit({kind:"append",file:""}));
const source=button("Open campaign.ini","go-to-file",()=>send("source"),true);
search.type="search";search.placeholder="Find a mission or event";search.setAttribute("aria-label",search.placeholder);
header.append(el("i","codicon codicon-type-hierarchy"),title,stats,search,add,source);
stage.tabIndex=0;stage.setAttribute("aria-label","Campaign graph");
notice.setAttribute("role","status");status.setAttribute("role","status");
tools.append(button("Zoom out","remove",()=>zoomAt(zoom/1.2),true),scale,
  button("Zoom in","add",()=>zoomAt(zoom*1.2),true),fit);
sheet.append(world);stage.append(sheet);canvas.append(stage,mini,tools,status);
area.append(canvas,panel);
document.body.append(header,notice,area);

let graph:CampaignGraph,version=0,locked=true,selected=saved?.selected,connecting:number;
let plan:ReturnType<typeof layout>,zoom=saved?.zoom ?? 1;
const cards=new Map<number,HTMLButtonElement>();
const byId=(id:number)=>graph.entries.find(n=>n.id===id);
const label=(id:number)=>"#"+id+"  "+(byId(id)?.name ?? "Missing entry");
const family=(n:MissionNode)=>n.type==="Mission" ? "mission" : "event";
function remember() {
  api.setState({selected,zoom,x:stage.scrollLeft,y:stage.scrollTop});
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
  mini.style.display=sheet.offsetHeight>stage.clientHeight || sheet.offsetWidth>stage.clientWidth ? "" : "none";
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
  world.querySelectorAll("path.link").forEach((p,i)=>{
    const edge=plan.edges[i],lit=edge.from===selected || edge.to===selected;
    p.classList.toggle("lit",lit);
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
function inspect() {
  panel.replaceChildren();
  const n=byId(selected);
  panel.classList.toggle("open",!!n);
  if (!n) {
    panel.append(el("h2","","Campaign"),el("p","",graph.entries.filter(n=>n.type==="Mission").length+" missions · "+
      graph.entries.filter(n=>n.type!=="Mission").length+" events"),el("h3","","Branch points"));
    const forks=graph.entries.filter(n=>graph.entries.filter(child=>child.required.includes(n.id)).length>1);
    if (!forks.length) panel.append(el("p","","No forks in this sequence."));
    for (const fork of forks) panel.append(nav(fork.id));
    panel.append(el("h3","","How to read the graph"),el("p","","Arrows lead from prerequisites to the entries they unlock. Joins require all listed parents. Dashed lines show additional JSON requirements."),
      el("p","","Select an entry for its conditions and links. Drag the canvas to pan. Ctrl + scroll to zoom."));
    return;
  }
  const head=el("div","row");
  head.append(el("strong",family(n),n.type+"  #"+n.id),button("Close","close",()=>select(),true));
  panel.append(head,el("h2","",n.name));
  const actions=el("div","actions");
  actions.append(button("Source","go-to-file",()=>send("source")));
  if (n.file) actions.append(button(n.type==="Mission" ? "Open mission" : "Open page","link-external",()=>send("file")));
  panel.append(actions);
  if (n.file) panel.append(el("p","path",n.file));
  for (const problem of n.warnings) panel.append(el("p","warning",problem));
  const check=el("input"),start=el("label","check");
  check.type="checkbox";check.checked=n.unlocked;check.disabled=locked;
  check.onchange=()=>edit({kind:"IsUnlocked",id:n.id,value:check.checked ? "True" : "False"});
  start.append(check,"Initially unlocked");panel.append(start);
  if (n.type==="Mission") {
    const outcome=el("select"),caption=el("label","","Minimum result");
    for (const name of new Set([...campaignOptions.campaignResult,n.result || "Incomplete"])) outcome.add(new Option(name,name));
    outcome.value=n.result || "Incomplete";outcome.disabled=locked;
    outcome.onchange=()=>edit({kind:"RequiredResult",id:n.id,value:outcome.value});
    caption.append(outcome);panel.append(caption);
  }
  panel.append(el("h3","","Requires all"));
  if (!n.required.length) panel.append(el("p","","No prerequisites"));
  for (const id of n.required) {
    const row=el("div","row");row.append(nav(id));
    if (!n.parents.includes(id)) row.append(el("span","stats","JSON"));
    else if (!locked) row.append(button("Remove link from #"+id,"close",()=>edit({kind:"disconnect",id:n.id,parent:id}),true));
    panel.append(row);
  }
  panel.append(el("h3","","Unlocks"));
  const children=graph.entries.filter(c=>c.required.includes(n.id));
  if (!children.length) panel.append(el("p","","No successors"));
  for (const child of children) panel.append(nav(child.id));
  if (!locked) {
    const controls=el("div","actions");
    controls.append(button("Connect","git-branch",()=>{connecting=n.id;highlight();}));
    if (graph.canAppend) controls.append(button("Add after","add",()=>edit({kind:"append",id:n.id,file:""})));
    panel.append(controls);
  }
  if (n.conditions.length) panel.append(el("h3","","Unlock conditions"),...n.conditions.map(c=>el("code","",c)));
}
function nav(id:number) {
  const b=button(label(id),"",()=>select(id,true));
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
  for (const edge of edges) {
    const p=svg("path",{class:"link"+(edge.cycle ? " cycle" : edge.conditional ? " conditional" : ""),d:edge.path});
    lines.append(p);mini.append(p.cloneNode());
    if (edge.cycle) byId(edge.to).warnings.push("Cycle through #"+edge.from);
  }
  for (const n of graph.entries) {
    const pt=positions.get(n.id);
    const b=el("button","card "+family(n)),meta=el("div","meta");
    b.style.left=pt.x+"px";b.style.top=pt.y+"px";
    b.style.width=cardWidth+"px";b.style.height=cardHeight+"px";
    const kind=n.type==="Mission" ? "Mission" : n.type==="FreeEvent" ? "Story" : n.type==="NewspaperEvent" ? "News" : "Entry";
    meta.append(el("i","codicon codicon-"+(n.type==="Mission" ? "target" : "file-text")),kind+"  "+String(n.id).padStart(2,"0"));
    if (n.unlocked) meta.append(el("span","badge","Unlocked"));
    if (n.warnings.length) meta.append(el("i","warning codicon codicon-warning"));
    const gate=n.conditions.find(c=>!c.startsWith("Variables from "));
    const summary=gate || (n.parents.length>1 ? "Requires all "+n.parents.map(id=>"#"+id).join(", ") :
      n.result || n.file.split(/[\\/]/).pop() || n.type);
    b.append(meta,el("strong","",n.name),el("small","",summary));
    b.title=[label(n.id),...n.conditions,...n.warnings].join("\n");
    b.onclick=()=>{
      if (connecting && n.id!==connecting) {
        const parent=connecting;connecting=undefined;selected=n.id;
        edit({kind:"connect",id:n.id,parent});
      } else select(n.id,zoom<.55);
    };
    world.append(b);cards.set(n.id,b);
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
  if (e.key==="Escape") select(connecting ? selected : undefined);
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
  if (!msg.data || msg.version<version) return;
  const first=!graph,prior=plan?.positions.get(selected);
  graph=msg.data;version=msg.version;locked=msg.locked;connecting=undefined;
  selected=msg.focus ?? (byId(selected) ? selected : undefined);
  plan=layout(graph.entries);
  title.textContent=graph.title;title.title=graph.title;
  stats.textContent=locked ? "Read-only" : graph.entries.length+" entries";
  add.hidden=locked;add.disabled=!graph.canAppend;
  add.title=graph.canAppend ? "Add an unlocked starting entry" : "Check NumberOfMissions and numbering first";
  notice.textContent=msg.error || graph.notice || (!graph.entries.length ? "No entries yet. Start with a linear campaign in the INI." : "");
  draw();inspect();highlight();
  if (first && !saved) zoom=Math.max(.78,Math.min(1,(stage.clientWidth-32)/plan.width));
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
