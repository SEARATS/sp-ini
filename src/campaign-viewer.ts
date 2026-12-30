import "./campaign-viewer.css";
import {textSwitch} from "./section-mode";
import "./variable-condition-view.css";
import {setVariableNames} from "./variable-condition-view";
import {waveView,type WaveSelection} from "./campaign-wave-view";
import {unitView} from "./campaign-unit-view";
import {unitInfoView} from "./campaign-unit-info";
import {commanderView} from "./campaign-commander-view";
import {settingsView} from "./campaign-settings-view";
import {oobView} from "./campaign-oob-view";
import type {UnitTab} from "./campaign-units";
import {variableView} from "./campaign-variable-view";
import {editorHover} from "./editor-hover";
import {entryHover,entryCard} from "./campaign-preview";
import type {EventPreview} from "./campaign-events";
import type {CampaignTrace} from "./campaign-execution";
import type {MissionPreview} from "./scenario-details";
import {entryDialog} from "./campaign-entry-dialog";
import {layout,cardWidth,cardHeight} from "./campaign-layout";
import type {CampaignGraph,MissionNode,GraphAction} from "./campaign-graph";
import {campaignLanguages,campaignOptions} from "./campaign-fields";

type UnitsPage=UnitTab|"info"|"waves";
type View="graph"|"variables"|"settings"|"commander"|"oob"|UnitsPage;
type State={waveSelection?:WaveSelection;view?:View;textMode?:boolean;lastUnit?:UnitsPage;byMission?:Partial<Record<UnitTab,boolean>>;map:boolean;details?:string[];selected?:number;zoom:number;x:number;y:number};
declare function acquireVsCodeApi():{postMessage(msg:unknown):void;getState():State;setState(state:State):void};
const api=acquireVsCodeApi(),saved=api.getState(),hover=editorHover();
let previews:Record<string,MissionPreview>={},loading=true;
let pages:Record<number,EventPreview>={};
const previewHeight=86;
const hasPreview=(n:MissionNode)=>n.type==="Mission"?!!n.file:n.type==="FreeEvent"||n.type==="NewspaperEvent";
function preview(item:HTMLElement,n:MissionNode) {
  item.dataset.preview=String(n.id);
  entryCard(item,n,previews[n.file],pages[n.id],loading);
  return item;
}
function bindEntry(target:HTMLElement,n:MissionNode) {
  hover.bind(target,()=>entryHover(n,previews[n.file],pages[n.id],loading));
}
function fillPreviews() {
  for(const item of document.querySelectorAll<HTMLElement>("[data-preview]")) {
    const n=byId(Number(item.dataset.preview));
    if(n)preview(item,n);
  }
  hover.refresh();
}

function el<K extends keyof HTMLElementTagNameMap>(tag:K,cls="",text="") {
  const item=document.createElement(tag);
  item.className=cls;
  if (text) item.textContent=text;
  return item;
}
function button(label:string,icon:string,run?:()=>void,compact=false) {
  const b=el("button");
  b.title=label;b.setAttribute("aria-label",label);
  if (icon) b.append(el("i","codicon codicon-"+icon));
  if (!compact) b.append(label);
  if (run) b.onclick=run;
  return b;
}
function svg<K extends keyof SVGElementTagNameMap>(tag:K,attrs:Record<string,string|number>={}) {
  const item=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for (const [name,value] of Object.entries(attrs)) item.setAttribute(name,String(value));
  return item;
}
const title=el("h1"),readOnly=el("span","stats","Read-only"),search=el("input"),header=el("header");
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
function modify(n:MissionNode) {
  if(sectionDrafts.has(n.id)) {
    select(n.id,true);notice.textContent="Apply or discard your sidebar changes first.";return;
  }
  if (!campaignOptions.campaignEntry.includes(n.type))return send("source",n.id);
  connecting=undefined;highlight();
  dialog.show(graph,folder,version,undefined,n,settings.mission(n.id),locked);
}
const fields:[string,string,string,(node:MissionNode)=>string][]=[
  ["result","Minimum result","trophy",n=>n.type!=="Mission" ? "" :
    !n.result || n.result==="Incomplete" ? "No minimum" : "Min. "+n.result.replace(/([a-z])([A-Z])/g,"$1 $2")],
  ["deployment","Deployment","settings-gear",n=>n.force?[n.force.zones?"Generated":n.force.generation,n.force.disposition].filter(Boolean).join(" · "):""],
  ["threats","Threat profiles","shield",n=>n.force?.threats],
  ["description","Description","symbol-text",n=>n.description],
  ["file","File name","file-code",n=>n.file.split(/[\\/]/).pop()],
  ["parents","Prerequisites","git-merge",n=>n.required.map(id=>"#"+id).join(", ")],
  ["conditions","Unlock conditions","filter",n=>n.conditions.join(" · ")],
  ["intro","Mission intro","book",n=>n.intro.replaceAll("\\n"," ")],
  ["specialNote","Mission note","megaphone",n=>n.specialNote],
  ["note","Author notes","comment",n=>n.note]
];
let visible=new Set(["result","intro","note","specialNote","scenario"]);
const menu=el("details","node-details");
menu.append(el("summary","","Node details"));
for (const [key,name] of [["scenario","Scenario map"],["events","Event preview"],...fields.map(([key,name])=>[key,name])]) {
  const row=el("label","check"),check=el("input");
  check.type="checkbox";check.value=key;
  check.onchange=()=>{
    if (check.checked) visible.add(key);else visible.delete(key);
    api.postMessage({type:"details",keys:checkValues()});
    const anchor=selected ?? graph.entries.find(n=>plan.positions.get(n.id).y*zoom>=stage.scrollTop)?.id;
    const prior=plan.positions.get(anchor);
    draw();highlight();size();
    if (prior) stage.scrollBy(0,(plan.positions.get(anchor).y-prior.y)*zoom);
    overview();
  };
  row.append(check,name);menu.append(row);
}
const add=button("New entry","add",()=>create());
add.className="primary graph-add";
const mapButton=button("Toggle minimap","map",()=>{showMap=!showMap;size();},true);
const source=button("Open campaign.ini","go-to-file",()=>send("source"),true);
search.type="search";search.placeholder="Find a mission or event";search.setAttribute("aria-label",search.placeholder);
let variableRevision=0,view:View="graph";
const unitActions:Parameters<typeof unitView>[0]={
  open:(index,unit)=>api.postMessage({type:unit?"problemSource":"variableSource",index,revision:variableRevision,version}),
  jump:id=>{changeView("graph");select(id,true);},
  variable:name=>{changeView("variables");variables.focus(name);},
  edit:(change,revision,tab)=>api.postMessage({type:"unitEdit",tab,change,revision,version}),
  regroup:remember
};
const categories:UnitTab[]=["ships","aircraft","ground"];
const unitViews=new Map(categories.map(key=>[key,unitView(unitActions,key,saved?.byMission?.[key])]));
let lastUnit:UnitsPage=saved?.lastUnit??"ships";
const variables=variableView(
  row=>api.postMessage({type:"variableSource",index:row.index,revision:variableRevision,version}),
  id=>{changeView("graph");select(id,true);},
  (change,revision)=>api.postMessage({type:"variableEdit",change,revision,version})
);
type Finding={
  id:number;message:string;code:string;severity:number;
  targets:{index:number;line:number;file:string;label:string}[];
};
const findings=new Map<number,Finding[]>(),problems=el("details"),problemCount=el("span","var-count");
const showProblems=button("Problems","issues",()=>{
  select();
  panel.classList.add("open");
  problems.open=true;
  panel.scrollTop=0;
  problems.querySelector("summary")?.focus();
});
showProblems.append(problemCount);
showProblems.hidden=true;

function badge(id:number,meta:Element) {
  meta.querySelector(".problem-count")?.remove();
  const items=findings.get(id);
  if(!items)return;
  const severity=Math.min(...items.map(i=>i.severity));
  const span=el("span","problem-count severity-"+severity);
  span.append(el("span","codicon codicon-"+(severity===1?"error":severity===2?"warning":"info")),String(items.length));
  span.title=[...new Set(items.map(i=>i.message))].join("\n");
  span.setAttribute("aria-label",items.length+" problems");
  meta.append(span);
}

function listProblems() {
  const items=selected?findings.get(selected):[...findings.values()].flat();
  problems.replaceChildren();
  problems.hidden=!items?.length;
  if(problems.hidden)return;
  problems.append(el("summary","","Problems ("+items.length+")"));
  if(!selected) {
    for(const id of findings.keys()) {
      const row=nav(id);
      badge(id,row);
      problems.append(row);
    }
    return;
  }
  const groups=new Map<string,Finding[]>();
  for(const item of items) {
    if(!groups.has(item.message))groups.set(item.message,[]);
    groups.get(item.message).push(item);
  }
  for(const [message,group] of groups) {
    const row=el("section","problem");
    const text=el("p","severity-"+group[0].severity,message);
    text.title=group[0].code;
    row.append(text);
    for(const {targets} of group)for(const t of targets) {
      const title=t.file+":"+(t.line+1);
      const link=button(t.label?t.label+" · "+title:group.length>1?"Line "+(t.line+1):title,"",()=>
        api.postMessage({type:"problemSource",index:t.index,revision:variableRevision,version}));
      link.className="filename";link.title=title;
      row.append(link);
    }
    problems.append(row);
  }
}
function updateProblems(items:Finding[]) {
  findings.clear();
  for(const item of items) {
    if(!findings.has(item.id))findings.set(item.id,[]);
    findings.get(item.id).push(item);
  }
  showProblems.hidden=!items.length;
  problemCount.textContent=String(items.length);
  for(const [id,b] of cards)badge(id,b.querySelector(".meta"));
  listProblems();
}

const tabs=el("div","campaign-tabs"),graphTab=button("Graph","type-hierarchy",()=>changeView("graph"));
const varsTab=button("Variables","symbol-variable",()=>changeView("variables"));
const graphCount=el("span","var-count"),variableCount=el("span","var-count");
const unitsTab=button("Units","symbol-namespace",()=>changeView(lastUnit));
const settingsTab=button("Settings","gear",()=>changeView("settings"));
const settingsNav=el("div","campaign-tabs unit-tabs");
const generalTab=button("Campaign","",()=>changeView("settings")),commanderTab=button("Commander","",()=>changeView("commander"));
commanderTab.title="Commander settings, ranks and ribbons";
settingsNav.append(generalTab,commanderTab);
const commander=commanderView(message=>api.postMessage({...message,type:"commander",version}));
const settings=settingsView(edit,()=>changeView("info"),()=>changeView("oob"),modify);
const orderTab=button("Roster","list-tree",()=>changeView("oob"));
orderTab.title="Campaign roster";
const order=oobView(message=>api.postMessage({...message,version}));
const subnav=el("div","campaign-tabs unit-tabs");
subnav.setAttribute("aria-label","Unit category");
const subbuttons=categories.map(key=>{
  const b=button(key[0].toUpperCase()+key.slice(1),"",()=>changeView(key));
  const count=el("span","var-count");b.append(count);subnav.append(b);
  return {key,b,count};
});
const info=unitInfoView(),infoTab=button("Info","info",()=>changeView("info"));
const waves=waveView(msg=>api.postMessage({...msg,version}),edit,id=>{changeView("graph");select(id,true);},()=>changeView("settings"),saved?.waveSelection,remember);
const waveTab=button("Reinforcements","",()=>changeView("waves"));
subnav.append(waveTab,infoTab);
readOnly.hidden=true;
graphTab.append(graphCount);varsTab.append(variableCount);
tabs.append(graphTab,varsTab,unitsTab,settingsTab,orderTab);
header.append(title,readOnly,tabs,search,tools,variables.addButton,source);
function changeView(next:View,mission?:number) {
  hover.hide();
  view=next;
  const isUnit=next!=="graph"&&next!=="variables"&&next!=="settings"&&next!=="commander"&&next!=="oob";
  order.root.hidden=view!=="oob";orderTab.setAttribute("aria-pressed",String(view==="oob"));
  settings.root.hidden=view!=="settings";
  commander.root.hidden=view!=="commander";
  settingsNav.hidden=view!=="settings"&&view!=="commander";
  settingsTab.setAttribute("aria-pressed",String(!settingsNav.hidden));
  generalTab.setAttribute("aria-pressed",String(view==="settings"));
  commanderTab.setAttribute("aria-pressed",String(view==="commander"));
  if(isUnit)lastUnit=next;
  waves.root.hidden=view!=="waves";
  waveTab.setAttribute("aria-pressed",String(view==="waves"));
  info.root.hidden=view!=="info";
  infoTab.setAttribute("aria-pressed",String(view==="info"));
  variables.root.hidden=view!=="variables";subnav.hidden=!isUnit;
  for(const {key,b} of subbuttons) {
    unitViews.get(key).root.hidden=view!==key;
    b.setAttribute("aria-pressed",String(view===key));
  }
  area.hidden=search.hidden=tools.hidden=view!=="graph";
  add.hidden=view!=="graph"||locked;
  variables.addButton.hidden=view!=="variables";
  header.classList.toggle("variables-active",view!=="graph");
  header.classList.toggle("ships-active",isUnit);
  graphTab.setAttribute("aria-pressed",String(view==="graph"));
  varsTab.setAttribute("aria-pressed",String(view==="variables"));
  unitsTab.setAttribute("aria-pressed",String(isUnit));
  if(view==="graph")size();
  else if(view==="variables")variables.reveal();
  else if(view==="settings")settings.update(graph,locked);
  else if(view==="commander")commander.open();
  else if(view==="oob")order.open();
  else if(view==="waves")waves.open(mission);
  else if(view==="info")info.highlight();
  else unitViews.get(view).reveal();
  remember();
}
stage.tabIndex=0;stage.setAttribute("aria-label","Campaign graph");
notice.setAttribute("role","status");status.setAttribute("role","status");
tools.append(showProblems,button("Zoom out","remove",()=>zoomAt(zoom/1.2),true),scale,
  button("Zoom in","add",()=>zoomAt(zoom*1.2),true),fit,mapButton);
sheet.append(world);stage.append(sheet);canvas.append(stage,mini,status,add);
area.append(canvas,panel);
variables.root.hidden=subnav.hidden=true;
for(const tab of unitViews.values())tab.root.hidden=true;
settingsNav.hidden=true;
document.body.append(header,subnav,settingsNav,notice,area,variables.root,...Array.from(unitViews.values(),tab=>tab.root),waves.root,info.root,settings.root,settings.dialog,commander.root,order.root);

let graph:CampaignGraph,version=0,locked=true,selected=saved?.selected,connecting:number;
let plan:ReturnType<typeof layout>,zoom=saved?.zoom ?? 1;
const cards=new Map<number,HTMLButtonElement>();
const byId=(id:number)=>graph.entries.find(n=>n.id===id);
const label=(id:number)=>"#"+id+"  "+(byId(id)?.name ?? "Missing entry");
const family=(n:MissionNode)=>n.type==="Mission" ? "mission" : "event";
// Older settings have no key for previews. Only explicit opt-outs hide them.
function checkValues() {
  const keys=[...visible];
  if(!visible.has("scenario"))keys.push("hideScenario");
  if(!visible.has("intro"))keys.push("hideIntro");
  if(!visible.has("events"))keys.push("hideEvents");
  return keys;
}
function remember() {
  api.setState({waveSelection:waves.selection(),view,textMode,lastUnit,byMission:Object.fromEntries(categories.map(k=>[k,unitViews.get(k).byMission])),map:showMap,details:checkValues(),selected,zoom,x:stage.scrollLeft,y:stage.scrollTop});
}
function send(type:string,id=selected,action?:GraphAction) {
  api.postMessage({type,id,action,version});
}
function edit(action:GraphAction) {
  if (!locked) send("edit",selected,action);
}
function overview() {
  if (!plan || view!=="graph") return;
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
    (pt.y+pt.height/2)*zoom-stage.clientHeight/2);
  overview();
}
let trace:CampaignTrace,pathTarget:number;
const pathBox=el("details","campaign-path");
function showPath() {
  const target=pathTarget??selected,steps=trace?.paths[target];
  pathBox.hidden=!trace?.states||!target;
  if(pathBox.hidden)return;
  const body=el("div","path-steps");
  const title=el("summary","","Example path to #"+target);
  pathBox.replaceChildren(title,body);
  pathBox.open=pathTarget!==undefined;
  pathBox.ontoggle=()=>{
    if(!pathBox.isConnected||pathBox.hidden)return;
    pathTarget=pathBox.open?target:undefined;
    if(!pathBox.open&&target!==selected)showPath();
    highlight();
  };
  if(!steps) {
    body.append(el("p","",trace.limited?"Search limit reached before finding a path.":"No path found from the modeled starting state."));
    return;
  }
  title.append(el("span","var-count",String(steps.length)));
  body.append(el("p","",steps.length?"One modeled sequence. Select a step to inspect it.":"Available at the start of this model."));
  for(const step of [...steps,{id:target,failed:false}]) {
    const row=nav(step.id);
    const outcome=step.id===target?"Available":step.failed?"Failed":"Completed";
    row.title=outcome+" · "+label(step.id);
    row.setAttribute("aria-label",row.title);
    row.setAttribute("aria-current",String(selected===step.id));
    row.prepend(el("i","codicon codicon-"+(step.id===target?"unlock":step.failed?"error":"check")));
    if(step.failed)row.append(el("span","failure","Failed"));
    row.onclick=()=>select(step.id,true,target);
    body.append(row);
  }
  if(trace.limited)body.append(el("p","","Search ended early. Other paths may exist."));
  if(pathBox.open)requestAnimationFrame(()=>{
    const current=body.querySelector<HTMLElement>('[aria-current="true"]');
    if(current)body.scrollTop=current.offsetTop-body.offsetTop-body.clientHeight/2;
  });
}

function highlight() {
  const path=trace?.paths[pathTarget],tracing=!!path&&!connecting;
  const related=tracing?new Set([pathTarget,...path.map(step=>step.id)]):new Set([selected]);
  if(!tracing)for (const edge of plan.edges) if (edge.from===selected || edge.to===selected) {
    related.add(edge.from);related.add(edge.to);
  }
  for (const [id,b] of cards) {
    b.setAttribute("aria-pressed",String(id===selected));
    b.classList.toggle("muted",!!selected && !connecting && !related.has(id));
    b.classList.toggle("off-path",tracing&&!related.has(id));
    b.classList.toggle("target",!!connecting && connecting!==id);
    b.classList.toggle("match",!!search.value && matches(id));
  }
  world.querySelectorAll<SVGPathElement>("path.link").forEach(p=>{
    const edge=plan.edges[Number(p.dataset.index)];
    const lit=tracing?related.has(edge.from)&&related.has(edge.to):edge.from===selected || edge.to===selected;
    p.classList.toggle("lit",lit);
    if (lit) p.parentNode.appendChild(p);
    p.setAttribute("marker-end","url(#"+(edge.cycle ? "error" : lit ? "active" : "arrow")+")");
  });
  mini.querySelectorAll("rect.dot").forEach((r,i)=>r.classList.toggle("lit",graph.entries[i].id===selected));
  status.replaceChildren();
  if (connecting) status.append("Select a successor for #"+connecting,button("Cancel","close",()=>select(selected)));
}
function select(id?:number,center=false,target?:number) {
  connecting=undefined;selected=id;pathTarget=target;
  inspect();highlight();
  if (center) jump(id);
  remember();
}
function group(name:string) {
  const details=el("details"),head=el("summary","",name),body=el("section");
  details.open=true;details.append(head,body);panel.append(details);
  return body;
}
// Keep drafts separate when the user changes the campaign language mid-edit.
type Notes={note:string;intro:string;specialNote:string};
const drafts=new Map<string,{id:number;language:string;original:Notes;values:Notes}>();
const draftKey=(id:number)=>id+":"+graph.language;
const multiline=(value:string)=>value.replaceAll("\\n","\n");
function noteEditor(n:MissionNode) {
  if (locked || !campaignOptions.campaignEntry.includes(n.type)) {
    if(n.intro)group("Mission intro · "+n.introLanguage.toUpperCase()).append(el("p","notes",multiline(n.intro)));
    if(n.specialNote)group("Mission note").append(el("p","notes",multiline(n.specialNote)));
    if(n.note)group("Author notes").append(el("p","notes",n.note));
    return;
  }
  const language=graph.language,id=draftKey(n.id);
  const body=group(n.type==="Mission"?"Mission text · "+campaignLanguages[language]:"Notes"),inputs=el("div","note-fields");
  const original={intro:n.local.intro,specialNote:n.local.specialNote,note:n.note};
  const draft=drafts.get(id)?.values??{...original};
  const changes=()=>Object.fromEntries(Object.entries(draft).filter(([k,v])=>v!==original[k]));
  const controls=el("div","row");
  function submit() {
    if(drafts.has(id))edit({kind:"update",id:n.id,language,changes:changes()});
  }
  const apply=button("Apply changes","",submit);
  apply.className="primary";apply.title="Apply changes (Ctrl+Enter)";
  controls.append(apply,button("Discard","",()=>{drafts.delete(id);inspect();}));
  function sync() {
    controls.hidden=!Object.keys(changes()).length;
    if(controls.hidden)drafts.delete(id);
    else drafts.set(id,{id:n.id,language,original,values:draft});
  }
  function editor(key:keyof Notes,caption:string,hint:string) {
    const label=el("label","",caption),area=el("textarea");
    area.rows=key==="intro"?6:3;
    area.value=key==="note"?draft[key]:multiline(draft[key]);
    area.placeholder=hint;area.ariaLabel=caption;
    area.oninput=()=>{
      draft[key]=key==="note"?area.value:area.value.replaceAll("\n","\\n");
      sync();
    };
    area.onkeydown=e=>{
      if ((e.ctrlKey || e.metaKey) && e.key==="Enter") {e.preventDefault();submit();}
      if (e.key==="Escape") {e.stopPropagation();area.blur();}
    };
    label.append(area);
    if(key==="intro") {
      const fallback=n.intro&&!original.intro?" · "+(campaignLanguages[n.introLanguage]||n.introLanguage)+" fallback":"";
      label.append(el("small","","MissionIntro_"+language+fallback));
    }
    inputs.append(label);
  }
  if(n.type==="Mission") {
    editor("intro","Mission intro",multiline(n.intro)||"Introduction shown before the mission");
    editor("specialNote","Mission note",multiline(n.specialNote)||"Shown to players");
  }
  editor("note","Author notes","Hidden in game");
  inputs.append(controls);body.append(inputs);sync();
}

// Keep a draft with its entry while browsing the graph. Never overwrite an
// external edit to the same section, including an undo in the text editor.
const sectionDrafts=new Map<number,{original:string;source:string}>();
let textMode=saved?.textMode??false;
function inspectSource(n:MissionNode,head:HTMLElement) {
  const {label,toggle}=textSwitch();
  const draft=sectionDrafts.get(n.id);
  const stale=draft&&draft.original!==n.source;
  toggle.checked=textMode||!!draft;
  toggle.onchange=()=>{
    if(drafts.has(draftKey(n.id))||sectionDrafts.has(n.id)) {
      toggle.checked=!toggle.checked;
      notice.textContent="Apply or discard your changes before switching the sidebar.";
      return;
    }
    textMode=toggle.checked;notice.textContent="";remember();inspect();
    panel.querySelector<HTMLElement>(textMode?".section-source":".section-mode input")?.focus();
  };
  head.append(label);
  if(!toggle.checked)return false;
  const raw=el("textarea","section-source"),actions=el("div","row");
  raw.ariaLabel="Mission"+n.id+" INI";raw.spellcheck=false;raw.readOnly=locked||stale;
  raw.value=draft?.source??n.source;
  const apply=button("Apply changes","check",()=>{
    if(!raw.readOnly&&sectionDrafts.has(n.id))edit({kind:"update",id:n.id,language:graph.language,changes:{},source:raw.value});
  });
  apply.className="primary";apply.disabled=raw.readOnly;
  actions.append(apply,button("Discard","discard",()=>{sectionDrafts.delete(n.id);notice.textContent="";inspect();}));
  actions.hidden=!draft;
  raw.oninput=()=>{
    if(raw.value===n.source)sectionDrafts.delete(n.id);
    else sectionDrafts.set(n.id,{original:n.source,source:raw.value});
    actions.hidden=!sectionDrafts.has(n.id);notice.textContent="";
  };
  raw.onkeydown=e=>{
    if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();apply.click();}
  };
  if(stale)panel.append(el("p","warning","The source changed. Copy your draft or discard it to reload."));
  const body=el("div","section-text");
  body.append(actions,raw);
  panel.append(body);
  panel.classList.add("reading");
  return true;
}

function inspect() {
  panel.classList.remove("reading");
  panel.replaceChildren();
  const n=byId(selected);
  panel.classList.toggle("open",!!n);
  const head=el("div","bar");
  head.append(el("span","",n ? "[Mission"+n.id+"]" : "Campaign"));
  panel.append(head,problems);
  problems.open=true;
  listProblems();
  if (!n) {
    panel.append(menu);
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
  const reading=inspectSource(n,head);
  if(!reading) {
    if(n.force)head.append(button(locked?"View mission":"Edit mission",locked?"eye":"edit",()=>modify(n),true));
    else if(!locked&&campaignOptions.campaignEntry.includes(n.type))head.append(button("Edit entry","edit",()=>modify(n),true));
  }
  head.append(button("Go to section","go-to-file",()=>send("source"),true),button("Close","close",()=>select(),true));
  if(reading)return;
  showPath();panel.append(pathBox);
  const props=el("section","properties");
  panel.append(props);
  props.append(el("h2","",n.name));
  if(hasPreview(n)) {
    const mission=n.type==="Mission";
    const card=n.file?button(mission?"Open scenario editor":"Open story page","",()=>send("file",n.id)):el("div");
    card.className=mission?"open-map":"event-preview";
    props.append(preview(card,n));
  }
  if (n.description) props.append(el("p","description",n.description));
  if (n.file) {
    const file=button(n.file.split(/[\\/]/).pop(),"file-code",()=>send("file"));
    file.className="filename";bindEntry(file,n);props.append(file);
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
    const mode=el("select"),disposition=el("select");
    const row=(label:string,select:HTMLSelectElement,values:string[],value:string)=>{
      const field=el("label","property",label);
      for(const v of new Set([...values,value]))select.add(new Option(v||"Default",v));
      select.value=value;select.disabled=locked;
      field.append(select);props.append(field);
    };
    row("Generation",mode,campaignOptions.campaignGeneration,n.force.zones?"Generated":n.force.generation);
    mode.title="Choosing Authored or Replaced turns off deployment zones and preserves their definitions.";
    mode.onchange=()=>edit({kind:"setting",key:"TaskForceModeMissionGenerationType",mission:n.id,value:mode.value});
    row("Disposition",disposition,["",...campaignOptions.campaignDisposition],n.force.disposition);
    disposition.onchange=()=>edit({kind:"configure",section:n.force.section,values:{TaskForceModeDefaultDisposition:disposition.value}});
  }
  const refs=button("Variables in this entry","symbol-variable",()=>{changeView("variables");variables.filter(n.id);});
  refs.className="var-entry";props.append(refs);
  if(n.type==="Mission") {
    const units=button("Units in this mission","symbol-namespace",()=>{
      for(const tab of unitViews.values())tab.filter(n.id);
      changeView(lastUnit==="info"||lastUnit==="waves"?"ships":lastUnit);
    });
    const reinforcements=button("Reinforcements","package",()=>changeView("waves",n.id));
    units.className=reinforcements.className="var-entry";props.append(units,reinforcements);
  }
  noteEditor(n);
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
  panel.append(menu);
}
function nav(id:number) {
  const b=button(label(id),"",()=>select(id,true));
  b.replaceChildren(el("span","index",String(id)),el("span","",byId(id)?.name ?? "Missing entry"));
  b.disabled=!byId(id);b.className="nav";if(byId(id))bindEntry(b,byId(id));return b;
}

function draw() {
  hover.hide();
  const showPreview=(n:MissionNode)=>hasPreview(n)&&visible.has(n.type==="Mission"?"scenario":"events");
  const details=new Map<number,HTMLElement[]>();
  for (const n of graph.entries) {
    const rows:HTMLElement[]=[];
    for (const [key,label,icon,read] of fields) {
      if (!visible.has(key)) continue;
      const value=read(n);
      if (!value) continue;
      const row=el("span","detail");
      row.setAttribute("aria-label",label+" · "+value);
      row.append(el("i","codicon codicon-"+icon),el("span","",value));
      rows.push(row);
    }
    details.set(n.id,rows);
  }
  plan=layout(graph.entries,n=>cardHeight+details.get(n.id).length*19+(showPreview(n)?previewHeight:0));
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
    const warning="Cycle through #"+edge.from;
    if (edge.cycle && !byId(edge.to).warnings.includes(warning)) byId(edge.to).warnings.push(warning);
  }
  for (const n of graph.entries) {
    const pt=positions.get(n.id);
    const node=el("div","node "+family(n)),b=el("button","card");
    node.style.left=pt.x+"px";node.style.top=pt.y+"px";
    node.style.width=cardWidth+"px";node.style.height=pt.height+"px";
    const meta=el("div","meta");
    const kind=n.type==="Mission" ? "Mission" : n.type==="FreeEvent" ? "Story" : n.type==="NewspaperEvent" ? "News" : "Entry";
    const icon=n.type==="Mission" ? "target" : n.type==="NewspaperEvent" ? "book" : "file-text";
    meta.append(el("i","codicon codicon-"+icon),kind+" "+n.id);
    if (n.unlocked) meta.append(el("i","codicon codicon-unlock"));
    if (n.conditions.length) meta.append(el("i","codicon codicon-filter"));
    if (n.warnings.length) meta.append(el("i","warning codicon codicon-warning"));
    badge(n.id,meta);
    b.append(meta,el("span","name",n.name),...details.get(n.id));
    if(showPreview(n))b.append(preview(el("span","thumbnail"),n));
    bindEntry(b,n);
    b.onclick=()=>{
      if (connecting && n.id!==connecting) {
        const parent=connecting;connecting=undefined;selected=n.id;
        edit({kind:"connect",id:n.id,parent});
      } else select(n.id,zoom<.55);
    };
    b.ondblclick=()=>modify(n);
    node.append(b);
    const gear=button((locked?"View settings for ":"Edit settings for ")+label(n.id),"settings-gear",()=>{
      select(n.id);modify(n);
    },true);
    gear.className="node-settings";node.append(gear);
    if (graph.canAppend && !locked) {
      const plus=button("Add after "+label(n.id),"add",()=>create(n.id),true);
      plus.className="plus";node.append(plus);
    }
    world.append(node);cards.set(n.id,b);
    mini.append(svg("rect",{x:pt.x,y:pt.y,width:cardWidth,height:pt.height,class:"dot "+family(n)}));
  }
  mini.append(box);
}

function matches(id:number) {
  const q=search.value.trim().toLowerCase();
  if (/^#?\d+$/.test(q)) return id===Number(q.replace("#",""));
  const n=byId(id);
  return [n.name,n.file,n.intro,n.note,n.specialNote,n.description].some(s=>s.toLowerCase().includes(q));
}
search.oninput=()=>highlight();
search.onkeydown=e=>{
  if (e.key!=="Enter") return;
  const results=graph.entries.filter(n=>matches(n.id));
  if (results.length) select(results[(results.findIndex(n=>n.id===selected)+1)%results.length].id,true);
};
document.addEventListener("keydown",e=>{
  if(view!=="graph") {
    if((e.ctrlKey||e.metaKey)&&e.key==="f"&&!document.querySelector("dialog[open]")) {
      const input=view==="commander"?commander.search:view==="oob"?order.search:view==="settings"?settings.search:view==="variables"?variables.search:view==="info"?info.search:view==="waves"?waves.search:unitViews.get(view).search;
      e.preventDefault();input.focus();input.select();
    }
    return;
  }
  if (!dialog.open && !settings.dialog.open && e.key==="Escape") select(connecting ? selected : undefined);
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
  if(msg.type==="waveChanged")return waves.refresh();
  if(msg.type==="wave"){if(msg.version===version)waves.receive(msg);return;}
  if(msg.type==="commander")return commander.receive(msg);
  if(msg.type==="oob") {
    if(msg.units){dialog.catalog({units:msg.units});waves.catalog(msg.units);}
    return order.receive(msg);
  }
  if(msg.type==="unitResult"){unitViews.get(msg.tab)?.result(msg);return;}
  if(msg.type==="variableResult"){variables.result(msg);return;}
  if(msg.type==="variables"&&msg.version===version) {
    variableRevision=msg.revision;
    updateProblems(msg.problems??[]);
    info.update(msg.fleet);
    dialog.catalog({roster:msg.fleet?.playerRoster??[]});
    for(const {key,count} of subbuttons) {
      count.textContent=String(msg.fleet?.missions.reduce((sum,m)=>sum+m[key].length,0)??0);
      unitViews.get(key).update(msg.fleet,msg.report,graph.entries,msg.revision,locked);
    }
    setVariableNames(msg.report.rows.map(row=>row.name));
    variableCount.textContent=String(variables.update(msg.report,graph.entries,msg.revision,locked,msg.groups));
    return;
  }
  if(msg.type==="previews") {
    if(msg.version===version) {
      previews=msg.previews;pages=msg.pages??{};dialog.stationery(msg.stationery??[]);loading=false;fillPreviews();
      trace=msg.trace;
      if(!trace?.paths[pathTarget])pathTarget=undefined;
      showPath();highlight();
    }
    return;
  }
  dialog.receive(msg);
  if (!msg.data || msg.version<version) return;
  folder=msg.base;
  const first=!graph,prior=msg.focus && msg.focus!==selected ? undefined : plan?.positions.get(selected);
  for(const [id,draft] of sectionDrafts) {
    const next=msg.data.entries.find(n=>n.id===id);
    if(!next||next.source===draft.source||msg.focus===id&&!msg.error&&next.source===draft.source.trimEnd())sectionDrafts.delete(id);
  }
  for(const [key,{id,language,original}] of drafts) {
    const next=msg.data.entries.find(n=>n.id===id);
    // A save in another language also changes the section's source.
    if(!next||next.note!==original.note||language===msg.data.language&&
      (next.local.intro!==original.intro||next.local.specialNote!==original.specialNote))drafts.delete(key);
  }
  pages={};trace=undefined;pathTarget=undefined;
  updateProblems([]);
  graph=msg.data;loading=true;version=msg.version;locked=msg.locked;connecting=undefined;
  waves.update(graph,msg.waves,locked);
  settings.config(msg.config,msg.error);
  dialog.catalog({groups:msg.config??[]});
  if(view==="settings")settings.update(graph,locked);
  if(view==="commander")commander.open();
  selected=msg.focus ?? (byId(selected) ? selected : undefined);
  if (first) {
    visible=new Set(saved?.details ?? msg.details ?? visible);
    if(!visible.delete("hideScenario"))visible.add("scenario");
    if(!visible.delete("hideIntro"))visible.add("intro");
    if(!visible.delete("hideEvents"))visible.add("events");
    for (const check of menu.querySelectorAll("input")) check.checked=visible.has(check.value);
  }
  title.textContent=graph.title;title.title=graph.title;
  readOnly.hidden=!locked;
  graphCount.textContent=String(graph.entries.length);
  add.hidden=locked||view!=="graph";add.disabled=!graph.canAppend;
  add.title=graph.canAppend ? "New entry" : "Check NumberOfMissions and numbering first";
  notice.textContent=(dialog.open ? "" : msg.error) || graph.notice || (!graph.entries.length ? "No entries yet." : "");
  draw();inspect();highlight();
  if (first && !saved) zoom=Math.max(.84,Math.min(1,(stage.clientWidth-12)/plan.width));
  size();
  if (first && saved) stage.scrollTo(saved.x,saved.y);
  else if (first) stage.scrollLeft=(sheet.offsetWidth-stage.clientWidth)/2;
  else if (msg.focus && !prior) jump(msg.focus);
  else if (prior && selected) {
    const next=plan.positions.get(selected);
    stage.scrollBy((next.x-prior.x)*zoom,(next.y-prior.y)*zoom);
  }
  overview();
  if(first)changeView(saved?.view??"graph");
});
api.postMessage({type:"ready"});
