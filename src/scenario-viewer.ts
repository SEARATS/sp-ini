import "./scenario-viewer.css";
import {scenarioDefault,environmentDefaults,missionDefaults,missionCount,editScenario,reorderWaypoint} from "./scenario";
import {attackControls} from "./scenario-attack-view";
import {writeAttack,readAttack,attackField,attackTarget,type AttackEdit,type AttackPlan} from "./scenario-attacks";
import {scenarioDocument,mapItem,mapError} from "./scenario-content";
import "./direction-dial.css";
import {countFixes,courseTargets,faceCourse,routeId} from "./scenario-operations";
import {sideEditor} from "./scenario-sides";
import {triggerOutline} from "./scenario-trigger-tree";
import {triggerTree,type TriggerTree} from "./scenario-triggers";
import {triggerControls,launchPanel} from "./scenario-operations-view";
import type {Equipment} from "./scenario-equipment";
import {generated,trafficBatches} from "./scenario-traffic";
import {savedLayout,scenarioMessages,triggeredRoute,triggers} from "./scenario-logic";
import {workbench,addModes,type AddMode,type View} from "./scenario-workbench";
import {addSearch,pick,numeric,number as readNumber,type Tool} from "./scenario-toolkit";
import {waypointOrders} from "./scenario-equipment-view";
import {routeEstimate} from "./scenario-playback";
import {clock} from "./scenario-playback-view";

import {formationChoices,moveUnits,type Fleet} from "./scenario-placement";
import {offsetPoints,playable,suggestedArea} from "./scenario-drawing";
import {projectedArea} from "./scenario-drawing-view";
import {Relief} from "./scenario-relief";
import {editableLayer,pointOfInterest,poiKinds,poiKindsFor,type PoiKind} from "./scenario-poi";
import {mapLayers,poiMark,poiProperties,poiTip,movedPoi} from "./scenario-poi-view";
import {textSwitch} from "./section-mode";
import "./variable-condition-view.css";
import {actionConditions,setVariableNames,variableControls} from "./variable-condition-view";
import {actionGroup,actionGroups,affectedUnits} from "./trigger-units";
import {readSection,sectionSource} from "./ini-section";
import {formChanges,includeSpawnMove,removeCondition,renameCondition,withSectionEdits,type PositionDraft} from "./scenario-text";
import {truthPanel} from "./trigger-truth";
import {conditionNames,assignmentRows,expressionRows,joins,actionLabels} from "./trigger-view";
import {variableActions,variableAction,variableKey,comparisonName,scenarioVariables,oppositeKey} from "./variable-checks";
import type {OobChoice} from "./campaign-oob";
import {spacePicker} from "./transform-space";
import {formationInfo,formationUnits,listField,routeFields,splitList} from "./scenario-lists";
import {contextMenu} from "./scenario-menu";
import {mapColor,missionProperties,conditionTypes,conditionField,conditionValue,pretty,requiredScenarioField} from "./scenario-fields";
import {picker,propertyControl,properties,directionKey} from "./scenario-properties";
import {unitList,defaultAppearance,type UnitEntry} from "./scenario-unit-list";
import {deploymentFocus} from "./scenario-focus";
import {symbolKind,iconKey,affiliation,symbolColor,drawArrow,duplicateAnchor,placementIcon} from "./scenario-symbols";
import {scenarioBounds,type Bounds} from "./scenario-bounds";
import {UnitPreviews} from "./scenario-unit-viewer";
import {editorHover,detailView} from "./editor-hover";
import {fieldHelp,scenarioLabel,sectionDetail,waypointDetail,type UnitInfo} from "./scenario-details";
import {sectionGroup,type IniSection} from "./ini";
import {Chart,marks,type Mark} from "./scenario-map";
import {chartRuler} from "./scenario-ruler";
import {scenarioUnit,copyUnit,pasteUnit,addCondition,nextConditionName,conditionDefaults,find,get,format,geo,mapCenter,unitPattern,placement,moved,conversions,oldKey,createItem,kinds,sides,route,editRoute,type Change,type Point,type Scenario} from "./scenario";
type ViewState={graphPositions?:Record<number,{x:number;y:number}>;selected:string;textMode?:boolean;addMode?:typeof addModes[number]["label"];center:Point;zoom:number;layers:boolean[];filter:string;query:string;collapsed:string[]};
declare function acquireVsCodeApi():{postMessage:(msg:unknown)=>void;getState?():ViewState;setState?(state:ViewState):void};
const api=acquireVsCodeApi(),saved=api.getState?.();
const el=<T extends keyof HTMLElementTagNameMap>(tag:T,parent:HTMLElement,text="",className="")=>{
  const node=document.createElement(tag);node.className=className;node.textContent=text;parent.append(node);return node;
};
function button(parent:HTMLElement,title:string,action:()=>void,icon="",show=true) {
  const b=el("button",parent);b.type="button";b.title=title;b.setAttribute("aria-label",title);
  if(icon) el("span",b,"","codicon codicon-"+icon);
  if(show)b.append(title);
  b.onclick=()=>{try{action();}catch(e){notice.textContent=e.message;}};
  return b;
}
function input(parent:HTMLElement,value="",placeholder="",choices:string[]=[]) {
  const i=el("input",parent);i.value=value;i.placeholder=placeholder;i.ariaLabel=placeholder;
  if(choices.length) {
    const list=el("datalist",parent);list.id="options"+(++serial);i.setAttribute("list",list.id);
    for(const option of choices) el("option",list).value=option;
  }
  return i;
}
function select(parent:HTMLElement,choices:string[],title:string) {
  const list=el("select",parent);list.ariaLabel=title;list.title=title;
  for(const name of choices) el("option",list,name).value=name;
  return list;
}
let bounds:Bounds,ghost:Bounds,editing=false;
let doc:Scenario,origin:Point,version:number,locked=false,selected="Mission",serial=0,items:Mark[]=[],visible:Mark[]=[];
const previews=new UnitPreviews(message=>api.postMessage(message));
window.addEventListener("pagehide",()=>previews.dispose());
const hover=editorHover(()=>previews.hide("hover"));
let names:Map<string,UnitInfo>|undefined;
const infoFor=(s:IniSection)=>names?.get(scenarioUnit(s)?.shotUnit.toLowerCase());
const labelFor=(s:IniSection)=>layer?s.name:!names&&unitPattern.test(s.name) ? scenarioUnit(s)?.shotUnit||s.name : scenarioLabel(doc,s,infoFor(s));
const visualFor=(slot:"hover"|"inspector"|"catalog",s:IniSection,entry?:UnitEntry,appearance?:string)=>{
  const pose=s&&placement(s,origin),lockedPosition=/^true$/i.test(get(s,"LockPosition"));
  const active=slot==="inspector"&&editing;
  const visual=previews.show(slot,s,version,{
    name:s?.name,point:pose?.point,heading:slot==="inspector"&&s?previewHeading(s):Number(get(s,"Heading"))||0,
    bounds:pose?bounds:undefined,showBounds:active&&layers[4].checked,
    nearby:active&&layers[2].checked?items.filter(m=>m.unit).map(m=>({name:m.section.name,label:m.label,point:m})):[],
    editable:()=>active&&s.name===selected&&!locked&&!lockedPosition&&!pending&&!unapplied(),
    move:p=>send([moved(s,origin,p)]),
    turn:heading=>send([{section:s.name,key:"Heading",value:String(heading)}]),
    select:name=>choose(name,true),
    tool:active?sceneTool:"view",space:axes.space,canTransform:!locked&&!lockedPosition,water:!active||water.checked,
    context:(e,p,name)=>name?unitMenu(e,find(doc,name)):groundMenu(e,p),
    hover:(e,p)=>elevationTip(e,p),leave:()=>{cursor=undefined;hover.hide();}
  },active,entry?.info?.blur??infoFor(s)?.blur,entry?{shotUnit:entry.info?.name||entry.id,appearance}:undefined);
  if(visual)visual.ariaLabel=(entry?.title||labelFor(s))+" preview";
  return visual;
};
function detailsFor(s:IniSection) {
  const p=layer&&pointOfInterest(s,layer.kind,doc.lines);
  return p?poiTip(p,layer.filename):detailView(sectionDetail(doc,s,infoFor(s)),visualFor("hover",s)??symbolPreview(s));
}

function symbolPreview(s:IniSection) {
  const kind=symbolKind(s);
  if(kind!=="uniticon"&&kind!=="threatarrow")return;
  const card=document.createElement("div");
  card.className="symbol-preview";
  const icon=el("canvas",card);
  icon.width=96;icon.height=96;
  const caption=el("span",card);
  const paint=()=>{
    const mission=find(doc,"Mission");
    const edited={...s,keys:s.keys.map(k=>({...k,value:s.name===selected&&card.closest('aside')?drafts.get(k.name)??k.value:k.value}))};
    const side=affiliation(edited,get(mission,"PlayerTaskforce"),get(mission,"EnemyTaskforce"));
    const c=icon.getContext("2d"),ink=symbolColor(edited,side);
    c.clearRect(0,0,96,96);c.save();c.translate(48,48);
    if(symbolKind(edited)==="threatarrow") {
      c.scale(2.3,2.3);drawArrow(c,get(edited,"Bearing"),ink);
      caption.textContent="Threat arrow · "+(get(edited,"Bearing")||"0")+"°";
    } else if(symbolKind(edited)==="uniticon") {
      map.icons.draw(c,iconKey(edited,side),ink,78);
      caption.textContent=[get(edited,"Side")||side,get(edited,"Domain")||"Surface"].join(" · ");
    } else caption.textContent=get(edited,"Kind");
    c.restore();
  };
  card.addEventListener("paint-icon",paint);paint();
  return card;
}
let catalog:{units:UnitInfo[];fields:Record<string,string[]>;presets?:Fleet[]}={units:[],fields:{}};
let pending=false,addPoint:((p:Point)=>void)|undefined;
const header=el("header",document.body);
button(header,"Toggle outline",()=>{main.classList.toggle("no-list");},"layout-sidebar-left",false);
const headingBar=el("div",header,"","scenario-heading");
const title=el("strong",headingBar);
const additions=el("div",headingBar,"","scenario-add");
additions.role="group";additions.ariaLabel="Add to scenario";
let addMode=addModes.find(m=>m.label===saved?.addMode)??addModes[0];
function openAdd(next:AddMode){
  if(!doc||pending||locked||unapplied())return;
  if(layer)return layerItem();
  if(!bench.showTab(next.tool))return openTool(next.tool,next.tool==="Traffic"?map.center:undefined);
  addMode=next;updateAddButtons();remember();
}
const toolbarModes=[...addModes,{label:"Trigger"}] as const;
const addButtons=toolbarModes.map(mode=>{
  const b=button(additions,"Add "+mode.label.toLowerCase(),()=>{
    if(mode.label==="Trigger")openTool("Add unit",undefined,undefined,{kind:"Trigger"});
    else openAdd(mode);
  },"add",false);
  b.className="primary";
  b.append(mode.label);
  return b;
});
const chooseAdd=button(additions,"Choose what to add",()=>{
  const rect=additions.getBoundingClientRect();
  menu.show(new MouseEvent("contextmenu",{clientX:rect.left,clientY:rect.bottom}),"Add to scenario",
    toolbarModes.map((mode,i)=>({title:mode.label,shortcut:mode===addMode?"✓":"",run:()=>addButtons[i].click()})));
},"chevron-down",false);
chooseAdd.className="primary add-picker";
chooseAdd.setAttribute("aria-haspopup","menu");
function updateAddButtons(){
  chooseAdd.hidden=!!layer;
  chooseAdd.disabled=locked;
  addButtons.forEach((b,i)=>{
    b.hidden=!!layer&&i!==0;
    b.disabled=locked;
    b.classList.toggle("current",layer?i===0:toolbarModes[i]===addMode);
  });
  if(layer){
    addButtons[0].lastChild.textContent="Location";
    addButtons[0].ariaLabel=addButtons[0].title="Add location";
  }
}
const planner=button(header,"Attack planner",()=>openTool("Attack planner"),"target");
planner.title="Plan an attack with selected units or pick attackers on the map";
const logic=button(header,"Logic",()=>openTool("Trigger graph"),"git-merge");
const playback=button(header,"Playback",()=>openTool("Playback"),"history");
playback.title="Preview orders on the chart without editing the mission";
const convert=button(header,"Convert",()=>send(conversions(doc).changes),"replace-all");
const badge=button(header,"Review",()=>{
  search.value="";group.value="Needs review";
  const first=review.values().next().value;
  if(first)choose(first,true);
},"warning");
let review=new Set<string>(), reasons=new Map<string,string>();
let keepSpawn=true;
button(header,"Source",()=>api.postMessage({type:"source",section:selected}),"go-to-file");
const save=button(header,"Save",()=>{if(!unapplied())api.postMessage({type:"save"});},"save",false);
const play=button(header,"Test in Sea Power",()=>{if(!unapplied())api.postMessage({type:"play"});},"play",false);
button(header,"Toggle inspector",()=>{main.classList.toggle("no-inspector");},"layout-sidebar-right",false);
const notice=el("div",document.body,"","notice");notice.role="alert";
const main=el("main",document.body),nav=el("nav",main),filter=el("div",nav,"","filter");
const search=input(filter,"","Find units or properties");search.type="search";search.oninput=outline;
const group=select(filter,["All sections","Units","Legacy positions","Needs review","Triggers","Map","Operations","Mission","Messages"],"Filter sections");
group.onchange=outline;
const tree=el("div",nav,"","scroll");
const center=el("section",main),bar=el("div",center,"","bar");
const enter=button(bar,"3D Edit",()=>{
  if(unapplied()||pending)return;
  const unit=items.find(m=>m.unit&&m.section.name===selected&&get(m.section,"Type"))??items.find(m=>m.unit&&get(m.section,"Type"));
  if(unit){editing=true;choose(unit.section.name,true);}
},"cube");
const back=button(bar,"Chart",()=>{if(unapplied())return;editing=false;coords.textContent="";inspect(true);draw();},"map");
const reset=button(bar,"Center unit",centerUnit,"target");
reset.title="Center unit (F)";
let sceneTool:"view"|"translate"|"rotate"="translate";
const tools=el("div",bar,"","scene-tools");
const toolButtons=(["view","translate","rotate"] as const).map((tool,i)=>button(tools,["Orbit","Move","Rotate"][i],()=>{
  sceneTool=tool;updateTools();visualFor("inspector",find(doc,selected));
},["eye","move","sync"][i]));
const axes=spacePicker(tools,()=>{
  visualFor("inspector",find(doc,selected));
  toolButtons[sceneTool==="rotate"?2:1].focus({preventScroll:true});
});
const waterLabel=el("label",bar),water=el("input",waterLabel);water.type="checkbox";water.checked=true;waterLabel.append("Water");
water.onchange=()=>visualFor("inspector",find(doc,selected));
const fitUnits=button(bar,"Fit units",()=>{if(bench.playback)return bench.playback.fit();map.fit(items.filter(m=>m.unit),origin);draw();},"screen-full");
const fitAll=button(bar,"Fit all",()=>{map.fit(items,origin);draw();},"screen-full");
const fitBounds=button(bar,"Fit bounds",()=>{
  if(!bounds){
    if(ghost){layers[4].checked=true;map.fit(ghost.outline,origin);}
    return openTool("Play area");
  }
  layers[4].checked=true;map.fit(bounds.outline,origin);draw();
},"screen-full");
const layers=["Routes","Areas","Labels","Symbols","Bounds"].map(name=>{
  const label=el("label",bar),check=el("input",label);check.type="checkbox";check.checked=true;check.onchange=()=>{if(editing)visualFor("inspector",find(doc,selected));draw();};label.append(name);return check;
});
const viewport=el("div",center,"","viewport");
const marquee=el("div",viewport,"","selection-box");
marquee.hidden=true;
const routeLabel=el("label",bar),triggerRoutes=el("input",routeLabel);
triggerRoutes.type="checkbox";triggerRoutes.checked=saved?.layers[6]??true;
routeLabel.append("Trigger routes");triggerRoutes.onchange=draw;
routeLabel.title="Show waypoint routes assigned by triggers in amber. The selected trigger always shows its route.";
const canvas=el("canvas",viewport);canvas.ariaLabel="Scenario map. Select a unit in the list to edit its location.";canvas.tabIndex=0;
const map=new Chart(canvas);
const unitCursor=el("canvas",viewport,"","unit-cursor");
unitCursor.hidden=true;unitCursor.ariaHidden="true";
const courseLine=el("div",viewport,"","unit-course"),courseLabel=el("span",viewport,"","unit-heading-readout");
courseLine.hidden=courseLabel.hidden=true;
let cursorIcon:ReturnType<typeof placementIcon>;
function paintUnitCursor(p:Point,heading=0){
  if(!cursorIcon||!p||unitCursor.hidden)return;
  const size=Math.round(48*devicePixelRatio);
  if(unitCursor.width!==size)unitCursor.width=unitCursor.height=size;
  const c=unitCursor.getContext("2d");
  c.setTransform(size/48,0,0,size/48,size/2,size/2);
  c.clearRect(-24,-24,48,48);
  map.icons.marker(c,cursorIcon.key,cursorIcon.ink,21,map.bearing(p,heading));
}
let pendingPlacement:Tool;
const cornerButtons=Array.from({length:4},(_,i)=>{
  const b=button(viewport,"Edit play area corner "+(i+1),()=>openTool("Play area"),undefined,false);
  b.className="bounds-corner";b.hidden=true;
  b.title="Play area · Click to edit or drag to resize and rotate. Shift keeps the rotation.";
  b.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary)return;
    e.preventDefault();
    openTool("Play area");
    if(bench.current==="Play area")bench.grab(e,i);
  };
  return b;
});
const measurement=chartRuler(map,canvas,paintMap);
let layer:{filename:string;kind:PoiKind},terrain:string;
const overlays=mapLayers(viewport,msg=>api.postMessage(msg),draw,plan=>{
  try {send(plan());} catch(e) {notice.textContent=e.message;}
},()=>{mapButton.setAttribute("aria-expanded","false");openTool("Play area");});
const mapButton=button(bar,"Map layers",()=>{
  overlays.panel.hidden=!overlays.panel.hidden;
  mapButton.setAttribute("aria-expanded",String(!overlays.panel.hidden));
},"layers");
canvas.addEventListener("pointerdown",()=>{overlays.panel.hidden=true;mapButton.setAttribute("aria-expanded","false");});
const showPoi=el("label",bar),poiToggle=el("input",showPoi);
poiToggle.type="checkbox";poiToggle.checked=saved?.layers[5]??true;
showPoi.append("POIs");poiToggle.onchange=draw;
showPoi.title="Show or hide map overlays in the editor. Use Map layers to change mission files.";
function openPoint(m:Mark) {
  api.postMessage({type:"openLayer",uri:m.layer,name:m.poi.name});
}
function layerItem(location?:Point) {
  panel.replaceChildren();main.classList.remove("no-inspector");
  el("h3",panel,"New location");
  const box=el("div",panel,"","scroll form poi-new");
  const name=input(box,"","Location ID");
  const kind=select(box,[...poiKinds,"Port,Airport"],"Show as");kind.value=layer.kind;
  const nation=input(box,"","Nation");
  const row=el("div",box,"","row");
  button(row,location?"Add here":"Place on map",()=>{
    const section=name.value.trim();
    if(!section||find(doc,section)||/^[=*-]|[\[\];#\r\n]|\/\//.test(section))throw Error("Enter a unique location ID.");
    const changes:Change[]=[];
    if(nation.value.trim())changes.push({section,key:"Nation",value:nation.value.trim()});
    if(kind.value!==layer.kind||layer.kind==="City")changes.push({section,key:"ShowAs",value:kind.value});
    const place=(p:Point)=>send([{section,key:"Location",value:geo(p)},...changes],section);
    if(location)place(location);
    else mode(place,"Click the location for "+section);
  },"add").className="primary";
  button(row,"Cancel",()=>{mode();inspect();});
  name.focus();
}

const footer=el("footer",center),coords=el("span",footer);
button(footer,"Zoom out",()=>zoom(.7),"remove",false);
button(footer,"Zoom in",()=>zoom(1/.7),"add",false);
const panel=el("aside",main);
// Cancel the gesture before the workbench handles Escape to close the tool.
window.addEventListener("keydown",e=>{
  if(e.key==="Escape"&&drag?.placing!==undefined){endAim();e.stopImmediatePropagation();}
},true);
const bench=workbench(main,canvas,draw,paintMap,openAdd,unitForm);
let shipping:import("./scenario-shipping").Shipping;
let graphPositions=saved?.graphPositions??{},layoutSource:string;
const selection=new Set<string>();
let documentText="",reopenTraffic=false;
type OutlineGroup={id:string;name:string;tool:"Traffic"|"Stations"};
const groupByUnit=new Map<string,OutlineGroup>();
function indexUnitGroups(){
  groupByUnit.clear();
  if(layer)return;
  for(const fleet of formationChoices(doc)){
    const folder:OutlineGroup={id:"formation:"+fleet.key.name,name:fleet.label,tool:"Stations"};
    for(const id of fleet.ids)groupByUnit.set(id.toLowerCase(),folder);
  }
  // Keep generated members together with their editable traffic recipe.
  for(const batch of trafficBatches(doc).values()){
    const folder:OutlineGroup={id:batch.id,name:batch.recipe?.name||batch.id,tool:"Traffic"};
    for(const m of batch.members.values())groupByUnit.set(m.section.toLowerCase(),folder);
  }
}
function openTool(target:View|{message:string}|{plan:AttackPlan},where?:Point,roster?:Fleet,newItem?:Tool["newItem"],preview?:{start:number;edits:AttackEdit}){
  if(!doc||pending||unapplied()||layer||!bench.canLeave())return;
  const name=typeof target==="string"?target:"plan" in target?"Attack planner":"Messages";
  if(!names&&(name==="Place group"||name==="Traffic"||name==="Equipment & ranges")){
    notice.textContent="The unit catalog is still loading. Try again shortly.";return;
  }
  if(editing)back.click();
  mode();hover.hide();main.classList.remove("no-inspector");
  const tab=addModes.find(m=>m.tool===name);
  if(tab){addMode=tab;updateAddButtons();remember();}
  const optionsVersion=version,options=toolOptions(where);
  if(preview)options.doc=scenarioDocument(Array.isArray(preview.edits)?editScenario(documentText,preview.edits):writeAttack(documentText,preview.edits.attack).result);
  if(typeof target!=="string"){
    if("plan" in target)options.attackPlan=target.plan;
    else options.messageKey=target.message;
  }
  // Explicit placement starts new traffic, even with a saved member selected.
  if(name==="Traffic"&&where)options.selected="";
  bench.open(name,{...options,roster,newItem},()=>api.postMessage({type:"remove",section:selected,version:optionsVersion}),documentText,preview?.start,where);
}
function toolOptions(where?:Point):Parameters<typeof bench.open>[1] {
  const initial=version;
  return {orderEquipment,previewAttack:(start,edits)=>openTool("Playback",undefined,undefined,undefined,{start,edits}),
    newTrigger:()=>openTool("Add unit",undefined,undefined,{kind:"Trigger"}),
    shipping,graphPositions,doc,locked,selected,ids:selection.size?[...selection]:unitPattern.test(selected)?[selected]:[],
    elevation:async p=>(await previews.terrain.get(p))?.sample(p,true),
    heights:points=>previews.terrain.heights(points),
    map,point:where||map.center,catalog:names??new Map(),presets:catalog.presets,label:labelFor,
    request:msg=>api.postMessage({...msg,version:initial}),select:choose,
    commit:(changes,focus=selected)=>{
      if(initial!==version||pending||locked||unapplied())throw Error("Review the current document and retry.");
      if(Array.isArray(changes)&&!changes.length)return;
      if("attack" in changes)focus=writeAttack(documentText,changes.attack).focus;
      reopenTraffic="traffic" in changes&&!!changes.traffic.recipe;
      pending=true;api.postMessage({type:"edit",changes,focus,version:initial});
    }};
}
const poseLabel=el("span",bar,"","scene-name");
function updateTools() {
  enter.hidden=fitUnits.hidden=editing||!!layer;
  fitAll.hidden=editing;mapButton.hidden=showPoi.hidden=measurement.bar.hidden=editing;
  if(editing) {
    overlays.panel.hidden=true;
    measurement.clear();
  }
  enter.disabled=!items.some(m=>m.unit&&get(m.section,"Type"));
  back.hidden=reset.hidden=poseLabel.hidden=tools.hidden=waterLabel.hidden=!editing;
  toolButtons.forEach((b,i)=>{
    b.setAttribute("aria-pressed",String(["view","translate","rotate"][i]===sceneTool));
    b.disabled=i>0&&(locked||/^true$/i.test(get(find(doc,selected),"LockPosition")));
  });
  axes.update(sceneTool==="view"||toolButtons[1].disabled);
  fitBounds.hidden=editing||!!layer||(!bounds&&locked);
  fitBounds.lastChild.textContent=fitBounds.title=fitBounds.ariaLabel=bounds?"Fit bounds":"Set bounds";
  routeLabel.hidden=editing||!!layer||!items.some(m=>/^Action_UnitWaypoints$/i.test(m.key));
  layers.forEach((input,i)=>input.parentElement.hidden=layer?i!==2:i===4?!bounds&&(!ghost||editing):editing&&i!==2);
  canvas.classList.toggle("covered",editing);
  if(editing)poseLabel.textContent=labelFor(find(doc,selected));
}
const hint=el("div",document.body,"","hint");
function mode(action?:(p:Point)=>void,message="") {
  if(action&&editing){editing=false;inspect(true);}
  addPoint=action;canvas.classList.toggle("picking",!!action||bench.placingUnit);
  hint.replaceChildren();el("span",hint,action ? message+"   ·   Esc to cancel" : locked?"Read only   ·   Edit a local copy to make changes":layer?"Drag a location to move it   ·   Right-click to add": "Drag to move   ·   Shift-drag to select units   ·   Scroll to zoom");
  if(editing&&!action) {
    const fixed=locked||/^true$/i.test(get(find(doc,selected),"LockPosition"));
    hint.firstChild.textContent=(fixed?"Position locked":"Move or rotate with handles · F to center")+" · Drag background to orbit · Right-drag to pan";
    el("span",hint,"Sea Power terrain");
  } else el("span",hint,overlays.name || "Natural Earth coastline");
}
const drafts=new Map<string,string>(),relationDrafts=new Map<string,string>();
function previewHeading(s:IniSection){
  const key=s.keys.find(k=>/^heading$/i.test(k.name));
  const value=Number(drafts.get(key?.name??"Heading")??key?.value);
  return Number.isFinite(value)?value:0;
}
let positionDraft:PositionDraft|undefined;
let conflict:{text:string;locked:boolean;version:number}|undefined;
let textMode=saved?.textMode??false,sectionDraft:string|undefined;
const hasDraft=()=>drafts.size>0||relationDrafts.size>0||!!positionDraft||sectionDraft!==undefined;

function sectionMode(heading:HTMLElement,box:HTMLElement,section:IniSection) {
  const original=sectionSource(doc,section);
  heading.classList.add("inspector-heading");
  const {label,toggle}=textSwitch();
  heading.append(label);toggle.checked=textMode;
  toggle.onchange=()=>{
    try {
      if(pending)throw Error("Wait for the current edit to finish.");
      if(locked&&conflict)throw Error("Discard the conflicting draft first.");
      if(relationDrafts.size)throw Error("Apply or discard the relation changes before switching to text mode.");
      if(toggle.checked) {
        if(!validForm()){toggle.checked=false;return;}
        const source=withSectionEdits(sectionDraft??original,drafts,origin,positionDraft,keepSpawn);
        sectionDraft=source===original?undefined:source;
        drafts.clear();positionDraft=undefined;
      } else if(sectionDraft!==undefined)readSection(section.name,sectionDraft,original);
      textMode=toggle.checked;remember();paintMap();outline();
      if(!conflict)notice.textContent="";
      inspect(true);
      panel.querySelector<HTMLElement>(textMode?".section-source":".section-mode input")?.focus({preventScroll:true});
    } catch(e) {
      toggle.checked=textMode;
      notice.textContent=e.message;
    }
  };
  if(!textMode)return;
  box.classList.add("section-text");
  const raw=el("textarea",box,"","section-source");
  const duplicate=doc.sections.some(s=>s!==section&&s.name.toLowerCase()===section.name.toLowerCase());
  raw.ariaLabel=section.name+" INI";raw.spellcheck=false;raw.readOnly=locked||duplicate;
  if(duplicate)el("small",box,"Duplicate section name. Edit this section in source.","check-warning");
  raw.value=sectionDraft??original;
  raw.oninput=()=>{
    sectionDraft=raw.value===original?undefined:raw.value;
    if(!conflict)notice.textContent="";
    showPending();
  };
  raw.onkeydown=e=>{
    if(!raw.readOnly&&e.key==="Enter"&&(e.ctrlKey||e.metaKey)) {
      e.preventDefault();
      panel.querySelector<HTMLButtonElement>(".pending .primary").click();
    }
  };
}
function unapplied() {
  if(!hasDraft())return false;
  main.classList.remove("no-inspector");
  notice.textContent="Apply or discard the pending changes in the inspector first.";
  return true;
}
function showPending() {
  const row=panel.querySelector<HTMLElement>(".pending");
  row.hidden=!hasDraft();
  if(row.hidden) notice.textContent="";
}
function validForm() {
  const invalid=panel.querySelector<HTMLInputElement>(":is(input,select):invalid:not(.extra *, .trigger-add *, .unit-stations *)");
  return !invalid||invalid.reportValidity();
}
function commit() {
  if(!validForm())return;
  if(sectionDraft!==undefined) {
    if(locked||pending||conflict)return;
    const source=withSectionEdits(sectionDraft,drafts,origin,positionDraft,keepSpawn);
    readSection(selected,source,sectionSource(doc,find(doc,selected)));
    pending=true;mode();
    api.postMessage({type:"edit",changes:{section:selected,source},focus:selected,version});
    return;
  }
  const changes=formChanges(find(doc,selected),drafts,origin,positionDraft);
  for(const [key,value] of relationDrafts)changes.push({section:"Relations",key,value:value||null});
  send(changes,selected,true);
}
function send(changes:AttackEdit|{triggerTree:TriggerTree}|{autoLayers:boolean},focus=selected,applying=false) {
  if(!applying&&unapplied())return;
  if(locked||conflict||pending)return;
  if(Array.isArray(changes)) {
    if(!changes.length)return;
    const move=keepSpawn&&changes.find(c=>c.rename==="GeoPosition");
    if(move)includeSpawnMove(changes,find(doc,move.section),origin);
  }
  pending=true;mode();api.postMessage({type:"edit",changes,focus,version});
}
function revealSelected(focus=false){
  const active=tree.querySelector<HTMLButtonElement>("button.active");
  if(!active)return;
  for(let folder=active.closest("details");folder;folder=folder.parentElement.closest("details"))folder.open=true;
  active.scrollIntoView({block:"nearest"});
  if(focus)active.focus({preventScroll:true});
}
function choose(name:string,pan=false) {
  if(unapplied()||!bench.canLeave())return;
  bench.close();
  if(!selection.has(name))selection.clear();
  selected=name;mode();main.classList.remove("no-inspector");outline();inspect();
  revealSelected(pan);
  const target=items.find(m=>m.section.name===name);
  if(target && pan) {
    map.center={lat:target.lat,lon:target.lon};
    if(editing)previews.stage?.view("Perspective");
  }
  draw();
}
const units=()=>doc.sections.filter(s=>unitPattern.test(s.name));
const legacy=(s:IniSection)=>s.keys.some(k=>oldKey.test(k.name));
const unitRows=new Map<IniSection,HTMLElement>();
function updateUnitRow(s:IniSection,span:HTMLElement) {
  const label=labelFor(s);
  span.textContent=label;
  span.parentElement.ariaLabel=label+" · "+s.name;
}
function unitHeading(s:IniSection,heading:HTMLElement) {
  heading.className="unit-heading";
  heading.textContent=labelFor(s);
  if(heading.textContent!==s.name)el("small",heading,s.name);
}
const searchable=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
function outline() {
  hover.hide();
  const scroll=tree.scrollTop;tree.replaceChildren();unitRows.clear();
  const q=searchable(search.value.trim());
  function branch(name:string,count:number){
    const folder=el("details",tree);folder.open=!!search.value||!!group.selectedIndex||!collapsed.has(name);
    folder.ontoggle=()=>{
      if(folder.isConnected&&!search.value&&!group.selectedIndex) {
        folder.open?collapsed.delete(name):collapsed.add(name);
        remember();
      }
    };
    const summary=el("summary",folder,name);el("small",summary,String(count));
    return {folder,summary};
  }
  let order:TriggerTree;
  const triggerNames=new Map<string,string>();
  if(!layer)try{
    order=triggerTree(doc);
    for(const item of order)if(typeof item!=="string")for(const id of item.ids)triggerNames.set(id,item.name);
  }catch(e){notice.textContent=e.message;}
  const groups=new Map<string,IniSection[]>();
  const mergeRelations=!layer&&!textMode&&find(doc,"Sides");
  for(const s of doc.sections) {
    if(!layer&&/^(MapContent|MapSave)$/i.test(s.name)||mergeRelations&&/^relations$/i.test(s.name))continue;
    const unit=!layer&&unitPattern.exec(s.name);
    const translation=!layer&&/^Language_/i.test(s.name);
    const category=layer?poiKindsFor(s,layer.kind).join(" + "):translation?"Messages":unit?"Units":/^Trigger\d+$/i.test(s.name)?"Triggers":
      /^(CivilianRoute|PatrolZone)|_WeaponSystem/i.test(s.name)?"Operations":
      items.some(m=>m.section===s)||/^(MapSymbols|GameplayAnchors|Zones)$/i.test(s.name)?"Map":"Mission";
    if(layer&&group.selectedIndex>0&&!category.includes(group.value))continue;
    if(!layer&&(group.value==="Needs review" ? !review.has(s.name) : group.value==="Legacy positions" ? !unit||!legacy(s) : group.selectedIndex && group.value!==category)) continue;
    if(q && ![s.name,translation&&"translations messages",s===mergeRelations&&"relations",labelFor(s),triggerNames.get(s.name),groupByUnit.get(s.name.toLowerCase())?.name,layer&&pointOfInterest(s,layer.kind,doc.lines)?.title,unit&&infoFor(s)?.title,...s.keys.flatMap(k=>[k.name,k.value])].some(t=>t&&searchable(t).includes(q)))continue;
    const label=layer?category:group.value==="Needs review"?reasons.get(s.name):unit?.[1]??(translation?"Translations":/_WeaponSystem/i.test(s.name)?"Weapons":category);
    if(!groups.has(label))groups.set(label,[]);
    groups.get(label).push(s);
  }
  let messages:HTMLDetailsElement;
  if(!layer&&(!group.selectedIndex||group.value==="Messages")){
    const {keys,languages}=scenarioMessages(doc);
    const all=!q||"messages".includes(q);
    const matches=all?keys:keys.filter(key=>searchable(key).includes(q)||languages.some(lang=>searchable(get(lang,key)||"").includes(q)));
    if(all||matches.length||groups.has("Translations")){
      const {folder,summary}=branch("Messages",matches.length);
      messages=folder;
      folder.className="message-entry";
      if(!locked)summary.prepend(button(summary,"New message",()=>openTool("New message"),"add",false));
      for(const key of matches){
        const entry=button(folder,key,()=>openTool({message:key}));
        entry.dataset.message=key;
        if(key===bench.messageKey)entry.setAttribute("aria-current","true");
      }
      if(!matches.length&&!groups.has("Translations"))el("small",folder,"No messages yet");
    }
  }
  const forces=layer?[]:sides(doc);
  const neutral=(get(find(doc,"Mission"),"NeutralTaskforce")||"Neutral").toLowerCase();
  if(!layer&&!locked&&!q){
    const ensure=(name:string)=>{if(!groups.has(name))groups.set(name,[]);};
    if(!group.selectedIndex||group.value==="Units")forces.forEach(ensure);
    if(!group.selectedIndex||group.value==="Triggers")ensure("Triggers");
  }
  const matchesEmpty=(item:{name:string})=>searchable(item.name).includes(q);
  if((!group.selectedIndex||group.value==="Triggers")&&!groups.has("Triggers")&&
    order?.some(item=>typeof item!=="string"&&!item.ids.length&&matchesEmpty(item)))groups.set("Triggers",[]);
  for(const [name,sections] of groups) {
    const {folder,summary}=branch(name,sections.length);
    if(!layer&&name==="Mission"){
      tree.prepend(folder);
      if(!messages)folder.classList.add("mission-entry");
    }else if(messages&&name==="Translations"){
      folder.className="unit-group";
      messages.append(folder);
    }
    if(!locked&&!layer&&name.toLowerCase()===neutral&&forces.includes(name)){
      summary.prepend(button(summary,"Add traffic to "+name,()=>openTool("Traffic",map.center),"add",false));
    }else if(!locked&&!layer&&(name==="Triggers"||forces.includes(name))){
      const trigger=name==="Triggers";
      const newItem=trigger?{kind:"Trigger"}:{kind:"Vessel",side:name};
      summary.prepend(button(summary,trigger?"New trigger":"Add unit to "+name,
        ()=>openTool("Add unit",undefined,undefined,newItem),"add",false));
    }
    if(name==="Triggers"&&order){
      triggerOutline(folder,order,new Set(sections.map(s=>s.name)),{
        locked,search:!!q,matchesEmpty,collapsed,remember,menu,label:id=>labelFor(find(doc,id)),
        save:triggerTree=>send({triggerTree}),
        edit:group=>{
          try{openTool({plan:readAttack(doc,group)});}catch(e){notice.textContent=e.message;}
        },
        render:(parent,id)=>{
          const s=find(doc,id),caption=labelFor(s)||id;
          const b=button(parent,caption,()=>choose(id,true));
          b.dataset.section=id;
          b.ariaLabel=caption===id?id:caption+" · "+id;
          hover.bind(b,()=>detailsFor(s));
          b.classList.toggle("active",selected===id);
          if(review.has(id))el("span",b,"","codicon codicon-warning");
          return b;
        }
      });
      continue;
    }
    const folders=new Map<string,{box:HTMLDetailsElement;count:HTMLElement;size:number}>();
    for(const s of sections) {
      const unit=!layer&&unitPattern.exec(s.name);
      const p=layer&&pointOfInterest(s,layer.kind,doc.lines);
      const label=p&&p.title!==s.name?s.name+" · "+p.title:/^Language_/i.test(s.name)?s.name:labelFor(s);
      const weapon=/^(.+?)(Vessel|Submarine|Aircraft|Helicopter|LandUnit)(\d+)_WeaponSystem(\d+)$/i.exec(s.name);
      const caption=weapon ? weapon[1].replace(/^Taskforce/i,"TF")+" "+weapon[2][0]+weapon[3]+" · Weapon "+weapon[4] : label||s.name;
      const grouping=unit&&groupByUnit.get(s.name.toLowerCase());
      let parent=folder;
      if(grouping){
        const {id,name:label,tool}=grouping;
        if(!folders.has(id)){
          const box=el("details",folder,"",tool==="Traffic"?"unit-group traffic-group":"unit-group formation-group");
          box.open=!!q||!collapsed.has(id);
          box.ontoggle=()=>{
            if(!box.isConnected||q)return;
            box.open?collapsed.delete(id):collapsed.add(id);
            remember();
          };
          const header=el("summary",box);
          const edit=button(header,"Edit "+label,()=>{
            if(pending||unapplied())return;
            selection.clear();choose(s.name);openTool(tool);
          },"edit",false);
          edit.addEventListener("click",e=>e.preventDefault());
          folders.set(id,{box,count:el("small",header),size:0});
          el("span",header,label).title=label;
        }
        const nested=folders.get(id);
        nested.size++;
        parent=nested.box;
      }
      const b=button(parent,caption,()=>unit&&bench.chooseUnit?bench.chooseUnit(s.name):unit&&bench.playback?bench.playback.choose(s.name,true):choose(s.name,true),"",!unit);
      b.dataset.section=s.name;
      b.setAttribute("aria-label",caption===s.name?s.name:caption+" · "+s.name);
      hover.bind(b,()=>detailsFor(s));
      b.classList.toggle("active",selected===s.name);
      if(unit) {
        b.oncontextmenu=e=>unitMenu(e,s);
        el("small",b,unit[2].slice(0,1)+unit[3]);
        unitRows.set(s,el("span",b,label));
      }
      if(review.has(s.name))el("span",b,"","codicon codicon-warning");
      else if(legacy(s))el("span",b,"","codicon codicon-history");
    }
    for(const {count,size} of folders.values())count.textContent=String(size);
  }
  if(!tree.childElementCount)el("p",tree,"No matches");
  tree.scrollTop=scroll;remember();
}
const collapsed=new Set<string>(saved?.collapsed??["Translations","Weapons"]);
let rememberTimer:number;
function remember() {
  window.clearTimeout(rememberTimer);
  rememberTimer=window.setTimeout(()=>{
    if(doc)api.setState?.({graphPositions,selected,textMode,addMode:addMode.label,center:map.center,zoom:map.zoom,layers:[...layers.map(l=>l.checked),poiToggle.checked,triggerRoutes.checked],filter:group.value,query:search.value,collapsed:[...collapsed]});
  },120);
}
function draw() {
  if(!doc) return;
  if(!bench.placingUnit)unitCursor.hidden=true;
  cursor=undefined;hover.hide();
  if(bench.playback)hint.firstChild.textContent="Order preview · Click a unit to track · Drag to pan · Esc to exit";
  else if(hint.firstChild?.textContent.startsWith("Order preview"))mode();
  remember();
  visible=items.filter(m=>/^Action_UnitWaypoints$/i.test(m.key)?triggerRoutes.checked||m.section.name===selected:
    m.poi||m.unit||(m.index!==undefined?layers[0]:symbolKind(m.section)?layers[3]:layers[1]).checked);
  if(poiToggle.checked)visible.push(...overlays.marks);
  paintMap();
}
let frame=0,settle=0;
function paintMap() {
  if(editing) {
    const mark=items.find(m=>m.unit&&m.section.name===selected);
    if(mark)coords.textContent=geo(mark)+"  ·  "+previewHeading(mark.section)+"°";
    return;
  }
  if(frame)return;
  frame=requestAnimationFrame(()=>{
    frame=0;
    if(editing)return;
    const area=bounds??ghost;
    map.suggestedBounds=!!ghost;
    map.bounds=layers[4].checked&&bench.current!=="Play area"?area?.outline:undefined;
    const showCorners=map.bounds&&!locked&&!layer&&!bench.active&&!addPoint;
    cornerButtons.forEach((button,i)=>{
      const p=showCorners&&map.project(area.corners[i]);
      button.classList.toggle("suggested",!!ghost);
      button.hidden=!p||p.hidden;
      if(!button.hidden)button.style.transform="translate("+Math.round(p.x)+"px,"+Math.round(p.y)+"px)";
    });
    const mission=find(doc,"Mission");
    const hidden=bench.hiddenUnits;
    const simulation=bench.playback;
    let scene=simulation?simulation.scene(visible,layers[0].checked):hidden?visible.filter(m=>!hidden.has(m.section.name)):visible;
    // Preview a turn without modifying the section used by selection or undo.
    if(!simulation&&drafts.size&&Array.from(drafts.keys()).some(key=>directionKey.test(key))) {
      const s=find(doc,selected);
      if(s) {
        const section={...s,keys:s.keys.map(k=>directionKey.test(k.name)&&drafts.has(k.name)?{...k,value:drafts.get(k.name)}:k)};
        scene=scene.map(m=>m.section===s?{...m,section}:m);
      }
    }
    map.draw(scene,simulation?.focus??selected,get(mission,"PlayerTaskforce"),get(mission,"EnemyTaskforce"),layers[2].checked,origin,layers[1].checked,s=>infoFor(s)?.classification);
    if(selection.size&&!simulation) {
      const c=canvas.getContext("2d");
      c.save();c.strokeStyle="#66e9cf";c.lineWidth=2;
      for(const m of items)if(m.unit&&selection.has(m.section.name)){
        const p=map.project(m);
        if(!p.hidden){c.beginPath();c.arc(p.x,p.y,12,0,Math.PI*2);c.stroke();}
      }
      c.restore();
    }
    bench.paint();
    if(measurement.active)measurement.paint(bench.mapWidth);
  });
}
function navigate() {
  map.moving=true;
  clearTimeout(settle);
  settle=window.setTimeout(()=>{map.moving=false;if(map.globe||map.background.relief)paintMap();},160);
  draw();
}
function zoom(factor:number,x=map.width/2,y=map.height/2) {
  if(editing)return previews.stage?.zoom(factor);
  map.zoomAt(factor,x,y);
  navigate();
}
canvas.onkeydown=e=>{
  if(drag?.placing!==undefined)return;
  const move={ArrowLeft:[-60,0],ArrowRight:[60,0],ArrowUp:[0,-60],ArrowDown:[0,60]}[e.key];
  if(move) {
    e.preventDefault();map.pan(map.center,-move[0],-move[1]);navigate();
  } else if(e.key==="+"||e.key==="=")zoom(1.4);
  else if(e.key==="-")zoom(1/1.4);
};
canvas.onwheel=e=>{
  e.preventDefault();
  if(drag||!e.deltaY)return;
  const delta=e.deltaY*(e.deltaMode===1?36:e.deltaMode===2?map.height:1);
  zoom(Math.exp(-Math.max(-120,Math.min(120,delta))*.22/120),e.offsetX,e.offsetY);
};
type Drag={x:number;y:number;box?:boolean;mark?:Mark;start:Point;active:boolean;version:number;originals?:Map<Mark,Point>;placing?:number};
let drag:Drag,keepSelection:string[];
function aimPlacement(d:Drag,e:PointerEvent){
  const dx=e.offsetX-d.x,dy=e.offsetY-d.y,length=Math.hypot(dx,dy);
  const heading=length<4?undefined:map.headingFromDrag(d.start,dx,dy);
  courseLine.hidden=courseLabel.hidden=length<4;
  if(length>=4){
    courseLine.style.color=bench.aimGroup?"#69efd4":cursorIcon.ink;
    courseLine.style.width=length+"px";
    courseLine.style.transform="translate("+d.x+"px,"+d.y+"px) rotate("+Math.atan2(dy,dx)+"rad)";
    courseLabel.textContent=String(heading).padStart(3,"0")+"°";
    courseLabel.style.left=Math.max(0,Math.min(bench.mapWidth-50,e.offsetX+10))+"px";
    courseLabel.style.top=Math.max(0,Math.min(canvas.clientHeight-24,e.offsetY-26))+"px";
  }
  if(bench.aimGroup)bench.aimGroup(d.start,heading);
  else paintUnitCursor(d.start,heading);
  return heading;
}
function endAim(cancelled=true){
  if(drag?.placing===undefined)return;
  const pointer=drag.placing;
  drag=undefined;
  courseLine.hidden=courseLabel.hidden=unitCursor.hidden=true;
  if(cancelled)bench.aimGroup?.();
  if(canvas.hasPointerCapture(pointer))canvas.releasePointerCapture(pointer);
}
function restoreDrag(d:Drag){
  if(d?.originals)for(const [m,p] of d.originals)Object.assign(m,p);
}
function previewDrag(d:Drag,location:Point,e:PointerEvent){
  const targets=new Map<string,Point>();
  restoreDrag(d);
  const primary=d.mark;
  if(!primary.unit){Object.assign(primary,location);return targets;}
  const starts=new Map<string,Point>();
  for(const [m,from] of d.originals){
    if(!m.unit||e.ctrlKey&&m!==primary)continue;
    const target=m===primary?location:offsetPoints(d.start,location,from);
    starts.set(m.section.name,from);
    targets.set(m.section.name,target);
    Object.assign(m,target);
  }
  if(e.altKey)for(const [m,from] of d.originals){
    const id=m.section.name;
    if(m.index!==undefined&&targets.has(id))Object.assign(m,offsetPoints(starts.get(id),targets.get(id),from));
  }
  return targets;
}
function hit(x:number,y:number) {
  let best:Mark,distance=11;
  for(const mark of map.drawn) {
    const p=map.project(mark),d=Math.hypot(p.x-x,p.y-y);
    if(!p.hidden&&d<distance){best=mark;distance=d;}
  }
  return best;
}
canvas.onpointerdown=e=>{
  if(drag?.placing!==undefined)return;
  const location=map.inverse(e.offsetX,e.offsetY);
  if(measurement.down(e,location)){hover.hide();return;}
  if(e.button!==0||pending||unapplied())return;
  if(bench.placingUnit&&cursorIcon||bench.aimGroup){
    if(!location)return;
    canvas.focus();canvas.setPointerCapture(e.pointerId);
    drag={x:e.offsetX,y:e.offsetY,start:location,active:false,version,placing:e.pointerId};
    if(bench.aimGroup){bench.aimGroup(location);return;}
    unitCursor.hidden=false;
    unitCursor.style.transform="translate("+drag.x+"px,"+drag.y+"px)";
    paintUnitCursor(location);
    return;
  }
  if(bench.down(e,location))return;
  if(addPoint) {
    if(!location)return;
    const f=addPoint;mode();
    try { f(location); } catch(error) {notice.textContent=error.message;}
    return;
  }
  const mark=hit(e.offsetX,e.offsetY);
  const label=!mark&&map.labelAt(e.offsetX,e.offsetY);
  const candidate=mark||label;
  if(bench.playback||bench.chooseUnit){
    if(candidate?.unit){
      if(bench.chooseUnit)bench.chooseUnit(candidate.section.name);
      else bench.playback.choose(candidate.section.name);
    }
    else if(location){
      drag={x:e.offsetX,y:e.offsetY,start:{...map.center},active:false,version};
      canvas.setPointerCapture(e.pointerId);
    }
    return;
  }
  if(e.shiftKey&&candidate?.unit&&!layer) {
    if(unitPattern.test(selected)&&selection.size===0)selection.add(selected);
    const name=candidate.section.name;
    if(selection.has(name))selection.delete(name);else selection.add(name);
    if(selection.size)choose([...selection][0]);
    else choose("");
    hint.firstChild.textContent=selection.size+" selected · drag to move · Alt moves routes too · Properties → Stations";
    draw();return;
  }
  if(e.shiftKey&&!candidate&&!layer){
    hover.hide();
    drag={x:e.offsetX,y:e.offsetY,start:location,active:false,version,box:true};
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if(mark?.layer||label?.layer)return openPoint(mark||label);
  if(label) return choose(label.section.name);
  if(!location)return;
  if(mark) choose(mark.section.name);
  const movable=mark&&!locked&&!/^true$/i.test(get(mark.section,"LockPosition"));
  drag={x:e.offsetX,y:e.offsetY,mark:movable?mark:undefined,start:{...(movable?mark:map.center)},active:false,version};
  if(movable){
    drag.originals=new Map([[mark,drag.start]]);
    if(mark.unit)for(const m of items){
      if((m.unit||m.index!==undefined)&&(m.section===mark.section||selection.has(m.section.name)))
        drag.originals.set(m,{lat:m.lat,lon:m.lon});
    }
  }
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointerleave=()=>{unitCursor.hidden=true;cursor=undefined;hover.hide();};
canvas.onpointermove=e=>{
  if(drag?.placing!==undefined){
    if(e.pointerId===drag.placing)aimPlacement(drag,e);
    return;
  }
  const x=e.offsetX,y=e.offsetY;
  const location=map.inverse(x,y);
  coords.textContent=location?geo(location):"";
  const placing=bench.placingUnit&&!!cursorIcon&&!measurement.active;
  unitCursor.hidden=!placing||!location||e.pointerType==="touch";
  if(placing){
    unitCursor.style.transform="translate("+x+"px,"+y+"px)";
    paintUnitCursor(location);
    cursor=location;hover.hide();return;
  }
  if(!drag&&measurement.move(e,location)){hover.hide();return;}
  if(bench.moving(location,e.shiftKey))return;
  if(!drag) {
    const marker=!addPoint&&(hit(x,y)??map.labelAt(x,y));
    canvas.classList.toggle("over",!!marker);
    cursor=location;
    if(bench.playback){hover.hide();return;}
    if(!marker)elevationTip(e,location);
    else if(e.buttons||e.pointerType==="touch")hover.hide();
    else hover.show(canvas,marker,()=>marker.poi?poiTip(marker.poi,overlays.layer(marker.layer)?.file??layer?.filename):marker.index===undefined?detailsFor(marker.section):
      waypointTip(marker.section,marker.key,marker.index),{x:e.clientX,y:e.clientY});
    return;
  }
  if(!drag.active && Math.hypot(x-drag.x,y-drag.y)<4)return;
  drag.active=true;
  if(drag.box){
    marquee.hidden=false;
    Object.assign(marquee.style,{left:Math.min(x,drag.x)+"px",top:Math.min(y,drag.y)+"px",
      width:Math.abs(x-drag.x)+"px",height:Math.abs(y-drag.y)+"px"});
    return;
  }
  if(drag.mark) {
    if(location)previewDrag(drag,location,e);
    draw();
  } else {
    map.pan(drag.start,x-drag.x,y-drag.y);
    navigate();
  }
};
canvas.onpointerup=e=>{
  if(drag?.placing!==undefined){
    const d=drag;
    if(d.placing!==e.pointerId)return;
    const heading=aimPlacement(d,e);
    const place=d.version===version&&!pending&&((bench.placingUnit&&!locked)||!!bench.aimGroup);
    endAim(!place);
    if(place)bench.down(e,d.start,heading);
    return;
  }
  if(measurement.release(e))return;
  const d=drag;drag=undefined;
  if(d?.box){
    marquee.hidden=true;
    if(!d.active||d.version!==version)return;
    selection.clear();
    for(const m of map.drawn)if(m.unit){
      const {x,y}=map.project(m);
      if((x-d.x)*(x-e.offsetX)<=0&&(y-d.y)*(y-e.offsetY)<=0)selection.add(m.section.name);
    }
    choose([...selection][0]||"");
    hint.firstChild.textContent=selection.size+" selected · Shift-click to adjust · Properties → Stations";
    draw();return;
  }
  if(!d?.active||!d.mark||d.version!==version)return;
  const location=map.inverse(e.offsetX,e.offsetY);
  if(!location){restoreDrag(d);draw();return;}
  const m=d.mark,s=m.section,key=m.key,raw=get(s,key);
  try {
    const targets=previewDrag(d,location,e);
    draw();
    if(m.unit) {
      if(!e.ctrlKey&&targets.size<selection.size)throw Error("Check the positions of the selected units before moving.");
      const changes=moveUnits(doc,targets,e.altKey,keepSpawn);
      if(selection.size)keepSelection=[...selection];
      pending=true;api.postMessage({type:"edit",changes,focus:selected,version});
    }
    else {
      const value=m.index!==undefined?editRoute(raw,origin,m,m.index):
        /_PositionNM$/i.test(key)?"geo,"+geo(m)+","+(raw.split(",")[/^geo,/i.test(raw)?3:1]||"0"):
        geo(m)+(raw.split(",").length===3?","+raw.split(",")[2]:"");
      const changes=[{section:s.name,key,value}];
      if(/^geopoint1$/i.test(key)&&duplicateAnchor(s))changes.push({section:s.name,key:"GeoPoint",value});
      send(changes);
    }
  } catch(e) {notice.textContent=e.message;restoreDrag(d);draw();}
};
function cancel() {
  endAim();
  marquee.hidden=true;
  restoreDrag(drag);
  drag=undefined;mode();draw();
}
canvas.onpointercancel=e=>{if(!measurement.release(e))cancel();};
canvas.onlostpointercapture=e=>{if(drag?.placing===e.pointerId)endAim();};
window.onkeydown=e=>{if(e.key==="Escape"&&!unapplied()){cancel();inspect();}};
// Keep the whole globe in frame when the editor is resized or split.
let previousMinimum=map.minimumZoom;
new ResizeObserver(()=>{
  const minimum=map.minimumZoom;
  if(!minimum)return;
  map.zoom=map.zoom===previousMinimum?minimum:map.limitZoom(map.zoom);
  previousMinimum=minimum;
  draw();
}).observe(canvas);

const menu=contextMenu();
let copied:ReturnType<typeof copyUnit>,cursor:Point;
function centerUnit() {
  const mark=items.find(m=>m.unit&&m.section.name===selected);
  if(!mark)return;
  if(editing)previews.stage?.view("Perspective");
  else {map.center={lat:mark.lat,lon:mark.lon};draw();}
}
function copy(s:IniSection) {
  copied=copyUnit(s,origin);
  if(copied)coords.textContent="Copied "+labelFor(s);
}
function paste(p?:Point,copy=copied) {
  if(!copy||locked||unapplied()||pending)return;
  const add=(where:Point)=>{
    try {
      const result=pasteUnit(doc,copy,where,keepSpawn);
      send(result.changes,result.section);
    } catch(error) {notice.textContent=error.message;}
  };
  if(p&&(Math.abs(p.lat-copy.point.lat)>1e-6||Math.abs(p.lon-copy.point.lon)>1e-6))add(p);
  else mode(add,"Choose a location for the copy");
}
const trafficMember=(s:IniSection)=>generated(doc,s.line);
function unitMenu(e:MouseEvent,s:IniSection) {
  e.preventDefault();
  if(unapplied()||pending)return;
  hover.hide();
  if(selected!==s.name)choose(s.name);
  const duplicate=copyUnit(s,origin),disabled=/^true$/i.test(get(s,"Disabled")),fixed=/^true$/i.test(get(s,"LockPosition"));
  const set=(key:string,value:string)=>send([{section:s.name,key,value}]);
  menu.show(e,labelFor(s),[
    {title:"Center on unit",shortcut:"F",run:centerUnit,disabled:!duplicate},
    {title:editing?"Show on chart":"Edit in 3D",run:()=>editing?back.click():enter.click(),disabled:!duplicate},
    {title:"Plan attack…",run:()=>openTool("Attack planner")},
    {title:"Preview orders…",run:()=>openTool("Playback")},
    {title:"Equipment & ranges…",run:()=>openTool("Equipment & ranges")},
    {title:"Formation stations…",run:()=>openTool("Stations")},
    ...trafficMember(s)?[{title:"Edit generated traffic…",run:()=>openTool("Traffic")}]:[],
    {title:"Remove unit…",disabled:locked,run:()=>openTool("Remove unit")},
    {title:"Copy unit",shortcut:"Ctrl+C",run:()=>copy(s),disabled:!duplicate},
    {title:"Duplicate…",run:()=>paste(undefined,duplicate),disabled:locked||!duplicate},
    {title:"Add waypoint…",disabled:locked||!duplicate,run:()=>mode(p=>set("Waypoints",editRoute(get(s,"Waypoints")??"",origin,p,undefined,duplicate.point.height)),"Choose waypoint location")},
    {title:fixed?"Unlock position":"Lock position",disabled:locked,run:()=>set("LockPosition",fixed?"False":"True")},
    {title:disabled?"Enable unit":"Disable unit",disabled:locked,run:()=>set("Disabled",disabled?"False":"True")},
    {title:"Go to source",run:()=>api.postMessage({type:"source",section:s.name})}
  ]);
}
function groundMenu(e:MouseEvent,p:Point) {
  e.preventDefault();hover.hide();
  if(!p||pending||unapplied())return;
  const s=find(doc,selected);
  if(layer)return menu.show(e,geo(p),[
    {title:"Add location here…",disabled:locked,run:()=>layerItem(p)},
    {title:"Move selected location here",disabled:locked||!s,run:()=>send([{section:s.name,key:"Location",value:movedPoi(get(s,"Location"),p)}])}
  ]);
  const movable=s&&unitPattern.test(s.name)&&placement(s,origin)&&!/^true$/i.test(get(s,"LockPosition"));
  menu.show(e,geo(p),[
    {title:"Add unit here…",disabled:locked,run:()=>openTool("Add unit",p)},
    {title:"Place group here…",disabled:locked,run:()=>openTool("Place group",p)},
    {title:"Draw traffic…",disabled:locked,run:()=>openTool("Traffic",p)},
    {title:"Measure…",run:()=>{if(editing)back.click();if(!editing)measurement.line(p);}},
    {title:"Paste unit here",shortcut:"Ctrl+V",disabled:locked||!copied,run:()=>paste(p)},
    {title:"Move selected unit here",disabled:locked||!movable,run:()=>send([moved(s,origin,p)])},
    {title:"Center chart here",run:()=>{if(editing)back.click();map.center=p;draw();}}
  ]);
}
canvas.oncontextmenu=e=>{
  e.preventDefault();
  if(bench.playback)return;
  const {offsetX:x,offsetY:y}=e,mark=hit(x,y)??map.labelAt(x,y);
  if(mark?.layer) {
    const source=overlays.layer(mark.layer);
    const override=layer&&source?.target===overlays.own?.target&&!locked&&!find(doc,mark.poi.name);
    menu.show(e,mark.label,[
      {title:"Open location in layer",run:()=>openPoint(mark)},
      ...override?[{title:"Override position in "+layer.filename,run:()=>send([
        {section:mark.poi.name,key:"Location",value:geo(mark)}
      ],mark.poi.name)}]:source?.vanilla?[{title:"Extend in a local mod…",
        run:()=>api.postMessage({type:"extendLayer",uri:mark.layer,name:mark.poi.name})}]:[],
      {title:layer?"Add location here…":"Add unit here…",disabled:locked,run:()=>layer?layerItem(map.inverse(x,y)):openTool("Add unit",map.inverse(x,y))}
    ]);
  }
  else if(mark?.unit)unitMenu(e,mark.section);
  else groundMenu(e,map.inverse(x,y));
};
function primary() {
  if(bench.active)return;
  const focused=document.activeElement;
  if(focused?.matches("input,textarea,select,[contenteditable=true]")||focused?.closest(".form,.scenario-menu")||
    !window.getSelection()?.isCollapsed||pending||addPoint||hasDraft())return;
  const s=find(doc,selected);
  return s&&unitPattern.test(s.name)?s:undefined;
}
function shortcut(key:string) {
  const s=primary();if(!s)return false;
  if(key==="f")centerUnit();
  else if(key==="c"&&placement(s,origin)&&get(s,"Type"))copy(s);
  else if(key==="v"&&copied&&!locked)paste(cursor);
  else return false;
  return true;
}
document.addEventListener("keydown",e=>{
  if(layer||e.defaultPrevented||e.altKey||e.shiftKey||e.repeat)return;
  const key=e.key.toLowerCase();
  if(((e.ctrlKey||e.metaKey)?key==="c"||key==="v":key==="f")&&shortcut(key))e.preventDefault();
});
// VS Code may forward its Copy/Paste commands as clipboard events.
document.addEventListener("copy",e=>{if(shortcut("c"))e.preventDefault();});
document.addEventListener("paste",e=>{if(shortcut("v"))e.preventDefault();});
function elevationTip(e:PointerEvent,p:Point) {
  cursor=p;
  if(!p||e.buttons||e.pointerType==="touch"||addPoint)return hover.hide();
  const owner=e.target as HTMLElement;
  hover.show(owner,p,()=>{
    const card=detailView({title:"Terrain",subtitle:geo(p),rows:[["Elevation","Loading…"]]});
    void previews.terrain.get(p).then(patch=>{
      if(!card.isConnected)return;
      const metres=patch?.sample(p,true);
      card.querySelector("dt").textContent=metres<0?"Water depth":"Elevation";
      card.querySelector("dd").textContent=metres===undefined?"Unavailable":Math.round(Math.abs(metres)).toLocaleString()+" m";
    });
    return card;
  },{x:e.clientX,y:e.clientY});
}

let inCampaign=false,roster:{file:string;choices:OobChoice[]},receiveRoster:(file:string,choices:OobChoice[])=>void;
function unitForm(t:Tool,location?:Point) {
  let useRoster=!!roster;
  const search=addSearch(t.body,"Find a unit by name or ID");
  const box=el("div",t.body,"","form add-unit");
  const preview=el("div",box,"","unit-candidate");
  const params=el("div",box,"","tool-row");
  const kind=select(el("label",params,"Item","tool-field"),[...kinds,"Formation","Trigger","Objective","Side","CivilianRoute","PatrolZone","Zone","Symbol","Anchor"],"Item");
  const side=select(el("label",params,"Side","tool-field"),sides(doc),"Side");
  const row=el("div",box,"","row roster-actions");
  const browser=unitList(box,search,kind,update,previews,map);
  function resetPreview(){
    endAim();
    previews.hide("catalog");preview.replaceChildren();
    unitCursor.hidden=true;cursorIcon=undefined;
  }
  t.dispose=()=>{browser.pictures.clear();resetPreview();};
  row.append(browser.count);
  function load(role?:string){
    receiveRoster=(file,choices)=>{
      if(!box.isConnected)return;
      if(!choices.length){notice.textContent="No roster entries in "+file+".";return;}
      roster={file,choices};useRoster=true;
      if(!choices.some(c=>c.kind===kind.value))kind.value=choices[0].kind;
      refresh();
    };
    api.postMessage({type:"openOob",role});
  }
  if(inCampaign) {
    button(row,"Player roster",()=>load("player"));
    button(row,"OPFOR roster",()=>load("opfor"));
  }
  button(row,"Load roster…",()=>load(),"folder-opened");
  const toggle=button(row,"All units",()=>{useRoster=!useRoster;refresh();});
  const rosterName=el("small",row);
  const fields=el("div",box,"","unit-setup");
  let current:UnitEntry;
  function updateCursor(){
    if(!location&&kinds.includes(kind.value))cursorIcon=placementIcon(find(doc,"Mission"),side.value,kind.value,current?.info?.classification,current?.id);
    paintUnitCursor(cursor);
  }
  function refresh(){
    search.value="";
    toggle.hidden=!roster;
    toggle.textContent=toggle.title=toggle.ariaLabel=useRoster?"All units":"Use roster";
    rosterName.hidden=!useRoster;
    rosterName.textContent=useRoster?roster.file:"";
    browser.populate(t.catalog,useRoster?roster?.choices:undefined);
    browser.filter();
    update();
  }
  function update(entry?:UnitEntry,keepVariant?:string) {
    current=entry;
    resetPreview();
    fields.replaceChildren();t.pick=undefined;t.status("");
    if(bench.current==="Add unit")canvas.classList.remove("picking");
    const unit=kinds.includes(kind.value),formation=kind.value==="Formation";
    side.parentElement.hidden=["Trigger","Side"].includes(kind.value);
    row.hidden=!unit&&!search.value;
    const choice=entry?.roster,info=entry?.info;
    const manual=unit&&!useRoster&&!t.catalog.size;
    const name=unit&&!manual?undefined:
      input(fields,"",unit?"Unit type":kind.value==="Objective"||kind.value==="Side"?"Identifier":"Name");
    let variant:HTMLSelectElement;
    const reference=()=>choice?.reference||variant?.value||defaultAppearance(kind.value);
    function showCandidate(){
      const visual=visualFor("catalog",undefined,entry,reference());
      if(visual)preview.replaceChildren(visual);
    }
    if(entry){
      const selected=el("div",fields,"","row unit-selection");
      const title=el("strong",selected,entry.reference?info?.title||entry.id:entry.title);
      title.title=entry.id;
      for(const source of [info?.source,...info?.alternatives??[]].filter(Boolean)){
        button(selected,(source===info.source?"Open source · ":"Overridden · ")+source,
          ()=>api.postMessage({type:"unitSource",name:info.name,source}),"go-to-file",false);
      }
      if(!choice){
        const air=["Aircraft","Helicopter"].includes(kind.value);
        const label=air?"Squadron":"Variant";
        const options=Object.entries(info?.variants??{}).filter(([id])=>id.startsWith(label.toLowerCase()))
          .map(([id,text])=>({value:id[0].toUpperCase()+id.slice(1),label:text}));
        if(options.length){
          const initial=label+"1";
          if(!options.some(o=>o.value===initial))options.unshift({value:initial,label:label+" 1"});
          variant=picker(fields,label,options,keepVariant||entry.reference||initial,showCandidate,false,false);
        }
      }else if(["Vessel","Submarine"].includes(kind.value)){
        const group=roster.choices.filter(o=>o.kind===choice.kind&&o.section===choice.section);
        if(group.length>1)button(fields,"Preview roster group",()=>openTool("Place group",location,
          {name:choice.section,units:group.map(o=>({type:o.unit,reference:o.reference,kind:o.kind}))}),"organization");
      }
      showCandidate();
    }
    if(location)el("p",fields,"At "+geo(location));
    const members:string[]=[];
    if(formation)formationMembers(el("div",fields),side.value,members,()=>{});
    function submit(p:Point,heading=0) {
      try {
        if(!t.body.isConnected||t.body.hidden)return;
        const result=createItem(doc,kind.value,side.value,entry?.id??name?.value.trim(),p,members,unit?reference():undefined,heading);
        // Each click allocates a fresh section using the last acknowledged document.
        toolOptions().commit(result.changes,result.section);
        if(unit&&!location)pendingPlacement=t;
        else bench.close();
      } catch(e) {t.status(e.message);}
    }
    const place=unit||["PatrolZone","Zone","Symbol","Anchor"].includes(kind.value);
    const actions=el("div",fields,"","row");
    const help=el("small",fields);
    if(unit&&!manual&&!entry){
      help.textContent=location?"Select a unit to add here.":"Select a unit to start placing it on the map.";
      return;
    }
    if(entry&&!location){
      updateCursor();
      t.pick=submit;
      if(bench.current==="Add unit")canvas.classList.add("picking");
      el("small",actions,"Click to place · Drag to set heading · Esc to finish");
      button(actions,"Done",bench.close,"check").className="primary";
      return;
    }
    const add=button(actions,place&&!location?"Place on map":"Add "+kind.value,()=>{
      if(!place||location)return submit(location??map.center);
      t.pick=submit;canvas.classList.add("picking");
      if(unit)updateCursor();
      help.textContent=unit?"Click to place · Drag to set heading":"Click the map to place "+kind.value+".";
    },"add");
    add.className="primary";
    button(actions,"Cancel",bench.close);
  }
  t.catalogLoaded=()=>{
    browser.pictures.invalidate();
    browser.populate(t.catalog,useRoster?roster?.choices:undefined);
    browser.filter(current);
    if(current){
      current.info=t.catalog.get(current.id.toLowerCase());
      const ref=fields.querySelector("select")?.value;
      update(current,ref);
      return;
    }
    if(!kinds.includes(kind.value))return;
    const manual=fields.querySelector("input");
    if(manual?.value)return;
    update();
  };
  kind.onchange=()=>{search.value="";browser.filter();update();};
  side.onchange=()=>{if(kind.value==="Formation")update();else updateCursor();};
  if(t.newItem){
    kind.value=t.newItem.kind;
    if(t.newItem.side)side.value=t.newItem.side;
  }
  refresh();
  if(t.newItem)(kind.value==="Trigger"?fields.querySelector("input"):search)?.focus();
}
function positionForm(parent:HTMLElement,s:IniSection) {
  const loc=placement(s,origin),section=s.name;
  if(!loc) {
    const warning=el("p",parent,"","warning");
    warning.textContent=get(s,"PositionRelativeTo")?"Position relative to "+get(s,"PositionRelativeTo")+". Edit the offset below to keep that link.":
      !origin&&legacy(s)?"Set a valid map center in Environment to convert this position.":"Check for missing, duplicate or list-based positions in Properties.";
    return;
  }
  const box=el("div",parent,"","position");
  const head=el("div",box,"","row");
  el("strong",head,loc.legacy?"Legacy position":"GeoPosition");
  button(head,"Center on unit",()=>{map.center=loc.point;if(editing)previews.stage?.view("Perspective");draw();},"target",false);
  const row=el("div",box,"","coordinates");
  function coord(name:"Latitude"|"Longitude",value:string){
    const label=el("label",row);
    const caption=el("span",label,name.slice(0,3));
    caption.title=name;
    el("span",caption,name.slice(3));
    return input(label,value,name);
  }
  const lat=coord("Latitude",positionDraft?.lat??format(loc.point.lat));
  const lon=coord("Longitude",positionDraft?.lon??format(loc.point.lon));
  const vertical=/submarine/i.test(section)?"Depth":"Height";
  const h=input(el("label",row,vertical),positionDraft?.height??loc.point.height,vertical);
  for(const i of [lat,lon,h]) {
    i.readOnly=locked;i.oninput=()=>{
      positionDraft=lat.value===format(loc.point.lat)&&lon.value===format(loc.point.lon)&&h.value===loc.point.height?undefined:{lat:lat.value,lon:lon.value,height:h.value};
      showPending();
      refreshItinerary();
    };
    i.onkeydown=e=>{if(e.key==="Enter"&&positionDraft)panel.querySelector<HTMLButtonElement>(".pending button").click();};
  }
  const slots={elevation:h.parentElement,settings:el("div",box)};
  if(locked)return slots;
  if(loc.legacy) {
    const change=conversions(doc).changes.find(c=>c.section===section);
    if(change)button(box,"Convert to GeoPosition",()=>send([change]),"replace").className="primary";
  }
  if(s.keys.some(k=>/^RandomSpawn(Center|Range|Direction)$/i.test(k.name))) {
    const label=el("label",box,"","row"),toggle=el("input",label);
    toggle.type="checkbox";toggle.checked=keepSpawn;
    toggle.onchange=()=>{keepSpawn=toggle.checked;};
    label.append("Move or copy the spawn area with units");
    label.title="When cleared, moves keep the original spawn center and copies have a fixed position.";
  }
  return slots;
}
const equipmentRequests=new Map<string,{data?:Equipment;handlers:((data:Equipment)=>void)[]}>();
function orderEquipment(id:string,handler:(eq:Equipment)=>void){
  if(!id||!unitPattern.test(id))return;
  const key=version+":"+id;
  const record=equipmentRequests.get(key);
  if(record?.data)handler(record.data);
  else if(record)record.handlers.push(handler);
  else{
    equipmentRequests.set(key,{handlers:[handler]});
    api.postMessage({type:"orderEquipment",version,ticket:key,sections:[id]});
  }
}
function itinerary(s:IniSection,raw:string,pending:boolean) {
  if(!pending)return routeEstimate(s,raw,origin,infoFor(s));
  const unit={...s,keys:s.keys.map(k=>({...k,value:drafts.get(k.name)??k.value}))};
  let start:Point;
  if(positionDraft) {
    const {lat,lon}=positionDraft;
    if(!lat.trim()||!lon.trim()||!(Math.abs(+lat)<=90&&Math.abs(+lon)<=180))return;
    start={lat:+lat,lon:+lon};
  }
  return routeEstimate(unit,raw,origin,infoFor(unit),start,drafts.get("Telegraph")??get(unit,"Telegraph"));
}
function legText(leg:ReturnType<typeof routeEstimate>["legs"][number]) {
  return leg.range.toFixed(1)+" NM · "+String(Math.round(leg.bearing)%360).padStart(3,"0")+"° · "+leg.knots.toFixed(1)+" kt";
}
function waypointTip(s:IniSection,key:string,index:number,draft?:string) {
  const detail=waypointDetail(doc,s,key,index,infoFor(s),draft,labelFor);
  if(/^waypoints$/i.test(key)) {
    const leg=itinerary(s,draft??get(s,key),draft!==undefined)?.legs[index];
    if(leg)detail.rows.push(["Inbound leg",legText(leg)],["Est. elapsed",leg.seconds===undefined?"Stopped":"+"+clock(Math.round(leg.seconds))]);
  }
  return detailView(detail);
}
function refreshItinerary() {
  panel.querySelector(".route-list")?.dispatchEvent(new Event("estimate"));
}
function routeForm(parent:HTMLElement,s:IniSection,key:string,stage:(key:string,value:string)=>void) {
  const section=s.name,list=el("details",parent);list.open=true;
  const heading=el("summary",list,/^Waypoints$/i.test(key)?"Waypoints":"Action route");
  const body=el("div",list,"","route-list");
  const value=drafts.get(key)??get(s,key)??"";
  // Normal map edits are immediate. A route edited as text remains part of
  // the same pending change when switching back to the waypoint controls.
  const set=(next:string)=>{
    if(!hasDraft())return send([{section,key,value:next||null}]);
    stage(key,next);showPending();render(next);
  };
  let dragged:number;
  function move(raw:string,from:number,to:number) {
    if(from===to)return;
    try {set(reorderWaypoint(raw,origin,from,to));}
    catch(e){notice.textContent=e.message;}
  }
  function estimate() {
    const summary=body.querySelector<HTMLElement>(".route-estimate");
    if(!summary)return;
    const plan=itinerary(s,drafts.get(key)??get(s,key),true);
    summary.hidden=!plan;
    if(plan) {
      summary.textContent=(plan.unsupported?"Partial route":plan.loop?"First pass":"Route")+" · "+plan.total.toFixed(1)+" NM";
      summary.title="Elapsed time from departure at constant speed per leg. Excludes triggers, steering and formation changes."+
        (plan.estimated?" Uses a fallback speed or telegraph setting.":"");
      const end=plan.legs.at(-1).seconds;
      el("span",summary,end===undefined?"Stopped":"≈ "+clock(Math.round(end)));
    }
    for(const row of body.querySelectorAll<HTMLElement>(".leg-estimate")) {
      const leg=plan?.legs[Number(row.dataset.index)];
      row.hidden=!leg;
      if(!leg)continue;
      row.textContent=legText(leg);
      el("span",row,leg.seconds===undefined?"—":"+"+clock(Math.round(leg.seconds)));
      row.title=summary.title;
    }
  }
  body.addEventListener("estimate",estimate);
  function render(raw:string) {
    body.replaceChildren();
    const timed=unitPattern.test(section)&&/^Waypoints$/i.test(key);
    if(timed)el("div",body,"","route-estimate");
    heading.querySelector(".remove-route")?.remove();
    const loop=/\|Loop$/i.test(raw);
    for(const {point,index} of route(raw,origin)) {
      if(!point) {
        const token=raw.split("|")[index];
        if(token&&!/^loop$/i.test(token))el("p",body,(index+1)+" · "+token.split(",")[0]+" · Edit in Text mode","route-note");
        continue;
      }
      const row=el("div",body,"","row");
      const waypoint=button(row,(index+1)+"   "+geo(point),()=>{
        if(editing){if(unapplied())return;editing=false;inspect(true);}
        map.center=point;draw();
      },"location");
      hover.bind(waypoint,()=>waypointTip(s,key,index,raw));
      if(timed)el("div",body,"","leg-estimate").dataset.index=String(index);
      if(!locked) {
        waypoint.draggable=true;
        waypoint.title+=" · Drag to reorder or press Alt+↑ / Alt+↓";
        waypoint.setAttribute("aria-keyshortcuts","Alt+ArrowUp Alt+ArrowDown");
        waypoint.ondragstart=e=>{dragged=index;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",geo(point));};
        waypoint.ondragend=()=>{dragged=undefined;body.querySelector(".drop-point")?.classList.remove("drop-point");};
        row.ondragover=e=>{
          if(dragged===undefined||dragged===index)return;
          e.preventDefault();row.classList.add("drop-point");
        };
        row.ondragleave=e=>{if(!row.contains(e.relatedTarget as Node))row.classList.remove("drop-point");};
        row.ondrop=e=>{
          if(dragged===undefined)return;
          e.preventDefault();row.classList.remove("drop-point");
          move(raw,dragged,index);dragged=undefined;
        };
        waypoint.onkeydown=e=>{
          if(!e.altKey||!["ArrowUp","ArrowDown"].includes(e.key))return;
          e.preventDefault();e.stopPropagation();
          move(raw,index,index+(e.key==="ArrowUp"?-1:1));
        };
        button(row,"Reposition",()=>{
          if(!unapplied())mode(p=>set(editRoute(raw,origin,p,index)),"Choose a new waypoint location");
        },"move",false);
        button(row,"Remove waypoint",()=>set(editRoute(raw,origin,null,index)),"close",false);
        waypointOrders(body,doc,s,raw,index,set,orderEquipment,labelFor,catalog.units);
      }
    }
    if(timed)estimate();
    if(!locked) {
      const actions=el("div",body,"","route-actions");
      button(actions,"Waypoint",()=>{
        if(!unapplied())mode(p=>set(editRoute(raw,origin,p,undefined,placement(s,origin)?.point.height)),"Click to add a waypoint");
      },"add").className="primary";
      if(unitPattern.test(section)&&/^Waypoints$/i.test(key)){
        const setup=el("div",body,"","tool-stack route-start");
        setup.hidden=true;
        const add=button(actions,"Triggered route",()=>{
          if(unapplied())return;
          mode();
          setup.hidden=!setup.hidden;
          add.setAttribute("aria-expanded",String(!setup.hidden));
          if(!setup.hidden)when.focus();
        },"add");
        add.setAttribute("aria-expanded","false");
        const when=pick(setup,"Start route",[["","At mission time"],...triggers(doc).map(t=>
          [t.name,"After "+(get(t,"Name")||t.name)] as [string,string])]);
        const seconds=numeric(setup,"Seconds from mission start",60,0,2147483647);
        seconds.required=true;
        when.onchange=()=>{seconds.parentElement.hidden=!!when.value;};
        button(setup,"Place first waypoint",()=>{
          if(unapplied())return;
          const start=when.value||readNumber(seconds);
          mode(p=>{
            const route=editRoute("",origin,p,undefined,placement(s,origin)?.point.height);
            const edits=triggeredRoute(doc,section,route,start);
            send(edits,edits[1].section);
          },"Click to start the triggered route");
        },"location").className="primary";
      }
      if(raw)button(actions,loop?"Stop looping":"Loop",()=>set(loop?raw.slice(0,-5):raw+"|Loop"),"sync");
      if(get(s,key)!==undefined) {
        const remove=button(heading,"Remove route",()=>{
          if(remove.textContent==="Remove?")send([{section,key,value:null}]);
          else remove.textContent="Remove?";
        },"trash",false);
        remove.className="remove-route";
        remove.addEventListener("click",e=>e.preventDefault());
      }
    }
  }
  render(value);
}
// Shared by the Mission inspector and Add Formation. Order matters: the
// first entry is the leader, even if it cannot be resolved on the map.
function formationMembers(parent:HTMLElement,side:string,entries:string[],change:(members:string[])=>void) {
  parent.classList.add("formation-members");
  const eligible=formationUnits(doc,side);
  const shortId=(id:string)=>{
    const match=unitPattern.exec(id);
    return match?match[2][0]+match[3]:"";
  };
  function update() {
    hover.hide();
    change(entries);render();
  }
  function render() {
    parent.replaceChildren();
    const used=new Set(entries.map(id=>id.trim().toLowerCase()));
    const available=eligible.filter(s=>!used.has(s.name.toLowerCase()));
    const locations:Point[]=[];
    for(const [i,token] of entries.entries()) {
      const id=token.trim(),unit=find(doc,id);
      const name=unit?labelFor(unit):id||"Missing member";
      const point=unit&&placement(unit,origin)?.point;
      if(point)locations.push(point);
      const row=el("div",parent,"","row formation-entry");
      const member=button(row,name,()=>{
        if(point){map.center=point;draw();}
        else if(unit)choose(unit.name);
      },"",false);
      member.className="formation-member";
      member.ariaLabel=(i?"Member "+(i+1):"Leader")+" · "+name+" · "+id;
      member.title=unit?"":id+" · Unresolved unit";
      if(!unit)member.classList.add("warning");
      const badge=el("small",member,shortId(id));
      if(!i) {
        badge.className="leader";
        const star=el("span",badge,"","codicon codicon-star-full");
        badge.prepend(star);star.title="Formation leader";
      }
      el("span",member,name);
      if(unit) {
        hover.bind(member,()=>detailsFor(unit));
        member.oncontextmenu=e=>unitMenu(e,unit);
      }
      if(locked)continue;
      const swap=(j:number)=>{[entries[i],entries[j]]=[entries[j],entries[i]];update();};
      button(row,"Move up",()=>swap(i-1),"chevron-up",false).disabled=i===0;
      button(row,"Move down",()=>swap(i+1),"chevron-down",false).disabled=i===entries.length-1;
      button(row,"Remove member",()=>{entries.splice(i,1);update();},"close",false);
    }
    const actions=el("div",parent,"","row formation-actions");
    if(!locked) {
      const add=button(actions,entries.length?"Add member":"Choose leader",()=>{
        const row=el("div",parent,"","row formation-add");
        const options=available.map(s=>({value:s.name,label:shortId(s.name)+" · "+labelFor(s)}));
        const choice=picker(row,"Formation member",options,"",v=>{
          if(v){entries.push(v);update();}
        });
        button(row,"Cancel",render,"close",false);
        actions.remove();choice.focus();
      },"add");
      add.disabled=!available.length;
      if(add.disabled)add.title="All units on this side are already in the formation";
    }
    if(locations.length)button(actions,"Fit formation",()=>{map.fit(locations,origin);draw();},"screen-full");
  }
  render();
}

function formationForm(parent:HTMLElement,key:string,value:string,change:(raw:string)=>void,open=true) {
  const list=el("details",parent,"","formation");list.open=open;
  const side=key.replace(/_Formation\d+$/i,""),info=formationInfo(value);
  const {entries,join}=splitList(value,listField("Mission",key));
  el("span",el("summary",list),info.name||pretty(key),"formation-title").title=key;
  el("div",list,[pretty(side),pretty(info.mode),pretty(info.shape)].filter(Boolean).join(" · "),"formation-info");
  formationMembers(el("div",list),side,entries,members=>change(join(members)));
}

function unitActions(tools:HTMLElement,s:IniSection) {
  const loc=placement(s,origin);
  if(loc&&get(s,"Type"))button(tools,"Duplicate",()=>paste(undefined,copyUnit(s,origin)),"copy");
  button(tools,"Remove unit…",()=>openTool("Remove unit"),"trash");
}
function triggerForm(s:IniSection,conditions:HTMLElement|undefined,actions:HTMLElement) {
  function tool(parent:HTMLElement,title:string) {
    const form=el("div",parent,"","trigger-add");
    const open=button(form,title,()=>{
      if(unapplied())return;
      body.hidden=false;open.hidden=true;
      const name=body.querySelector<HTMLInputElement>('input[aria-label="Condition name"]');
      if(name){name.focus();name.select();}
      else body.querySelector<HTMLElement>("select:not([hidden])")?.focus();
      body.scrollIntoView({block:"nearest"});
    },"add");
    open.className="trigger-link";
    const body=el("div",form,"","trigger-fields");body.hidden=true;
    const footer=el("div",body,"","row");
    button(footer,"Cancel",()=>{body.hidden=true;open.hidden=false;open.focus();});
    return {body,footer};
  }
  if(conditions) {
    const {body,footer}=tool(conditions,"New condition");
    el("strong",body,"New condition");
    const name=input(el("label",body,"Name"),nextConditionName(s),"Condition name");
    const type=select(el("label",body,"Type"),conditionTypes,"Condition type");
    for(const option of type.options)option.text=pretty(option.value);
    const existing=get(s,"ConditionsCompleted");
    const op=select(el("label",body,"Combine with existing conditions"),joins,"Combine");
    op.parentElement.hidden=!existing;
    const label=el("label",body),whole=el("input",label);
    whole.type="checkbox";label.append("Group existing expression");
    label.hidden=!existing||!/\b(AND|OR)\b/i.test(existing);
    const create=button(footer,"Add condition",()=>send(addCondition(s,type.value,op.value,map.center,whole.checked,name.value.trim())));
    create.className="primary";
    name.onkeydown=e=>{if(e.key==="Enter")create.click();};
    body.append(footer);
  }
  const options=["Action_VariableSet","Action_VariableAdd","Action_VariableMultiply","Action_VariableDivide","Action_VariableInvertBool",
    attackTarget,"Action_SetEnabledStatus","Action_UnitWaypoints","Action_EnableTriggers","Action_DisableTriggers",
    "Action_ObjectivesCompleted","Action_Victory","Action_EndMission",...sides(doc).map(side=>"Action_"+side+"_Message")]
    .filter(k=>get(s,k)===undefined);
  if(!options.length)return;
  const {body,footer}=tool(actions,"New action");
  const key=select(body,[],"Action");
  for(const name of actionGroups) {
    const items=options.filter(k=>actionGroup(k)===name);
    if(!items.length)continue;
    const group=el("optgroup",key);group.label=name;
    for(const k of items)group.append(new Option(actionTitle(k),k));
  }
  const fields=el("div",body);
  let value:string;
  const refresh=()=>{
    fields.replaceChildren();
    const op=variableAction.exec(key.value)?.[1].toLowerCase();
    value=/EndMission|SetEnabledStatus/.test(key.value)?"True":"";
    if(key.value===attackTarget){
      const target=select(el("label",fields,"Target"),[],"Attack target");
      target.required=true;target.add(new Option("Select a unit…",""));
      for(const u of units())target.add(new Option(labelFor(u)+" · "+u.name,u.name));
      target.onchange=()=>{value=target.value;};
    }
    if(op)assignmentRows(fields,"",op,false,next=>{value=next;});
  };
  key.onchange=refresh;refresh();
  button(footer,"Add action",()=>{
    const invalid=fields.querySelector<HTMLInputElement>(":invalid");
    if(invalid){invalid.reportValidity();return;}
    send([{section:s.name,key:key.value,value}]);
  }).className="primary";
  body.append(footer);
}

function actionTitle(key:string) {
  if(key===attackTarget)return "Attack target";
  if(/^Action_Units$/i.test(key))return "Affected units";
  if(/^Action_UnitsFromCondition$/i.test(key))return "Affected units from condition";
  const op=variableAction.exec(key)?.[1].toLowerCase();
  return op?actionLabels[op]+(key.match(/_\d+$/)?.[0].replace("_"," ")??""):pretty(key.slice(7));
}

function missionSummary(box:HTMLElement) {
  const intro=el("div",box,"","overview");
  const env=find(doc,"Environment"),language=find(doc,"Language_en");
  if(language)button(intro,"Briefing and messages",()=>choose(language.name),"book");
  if(env)button(intro,[get(env,"Date")?.replaceAll(","," / "),get(env,"Clouds"),get(env,"SeaState")&&"Sea state "+get(env,"SeaState")].filter(Boolean).join(" · ")||"Environment",()=>choose(env.name),"cloud");
  for(const side of sides(doc)) {
    const list=units().filter(s=>unitPattern.exec(s.name)[1]===side);
    if(!list.length)continue;
    const b=button(intro,side+"   ·   "+list.length+" units",()=>{
      search.value=side;group.value="Units";outline();
      const points=items.filter(m=>m.unit && list.includes(m.section));
      if(points.length) map.fit(points,origin);
      draw();
    },"organization");
    b.title="Show "+side+" on the map";
  }
  const triggers=doc.sections.filter(s=>/^Trigger\d+$/i.test(s.name));
  if(triggers.length)button(intro,triggers.length+" triggers",()=>{
    group.value="Triggers";search.value="";choose(triggers[0].name);
  },"debug-breakpoint");
}
function inspect(keep=false) {
  const section=selected,original=find(doc,section),scroll=panel.querySelector(".scroll")?.scrollTop;
  const trigger=/^Trigger\d+$/i.test(section);
  const s=!textMode&&sectionDraft!==undefined?readSection(section,sectionDraft,sectionSource(doc,original)):original;
  const expanded=new Map(keep?[...panel.querySelectorAll<HTMLDetailsElement>(".trigger-definition")].map(d=>[d.dataset.prefix,d.open]):[]);
  if(editing&&(!s||!items.some(m=>m.unit&&m.section===original)||!get(s,"Type")))editing=false;
  updateTools();if(!addPoint)mode();
  const preview=!layer&&(visualFor("inspector",textMode&&!editing?undefined:s)??(!textMode&&s&&symbolPreview(s)));
  const opened=keep?[...panel.querySelectorAll(".unit-activation[open],.unit-stations[open],.unit-actions[open]")].map(d=>d.className):[];
  panel.replaceChildren();if(!s)return;
  const heading=el("h3",panel),caption=el("span",heading,s.name);
  if(unitPattern.test(s.name)||symbolKind(s))unitHeading(s,caption);
  const pendingRow=el("div",panel,"","pending");
  pendingRow.hidden=!hasDraft();
  const apply=button(pendingRow,"Apply changes",commit,"check");
  apply.className="primary";apply.disabled=locked||!!conflict;
  button(pendingRow,"Discard",()=>{drafts.clear();relationDrafts.clear();positionDraft=undefined;sectionDraft=undefined;notice.textContent="";
    if(conflict){const latest=conflict;conflict=undefined;receiveDocument(latest);}
    else {inspect(true);paintMap();}},"discard");
  const box=el("div",panel,"","scroll form");
  if(!mapItem(original))sectionMode(heading,box,original);
  if(!layer&&unitPattern.test(section))bench.unitTabs(panel,box,openTool);
  if(editing&&preview)viewport.append(preview);
  else viewport.querySelector(".unit-visual")?.remove();
  if(textMode&&!mapItem(original))return;
  if(trigger)box.classList.add("trigger");
  const unit=unitPattern.test(section);
  if(!layer&&/^Mission$/i.test(section))missionSummary(box);
  if(preview&&!editing)box.append(preview);
  const headingSlot=!layer&&unit?el("div",box):undefined;
  const position=headingSlot&&positionForm(box,s);
  if(!layer&&unit){
    const group=groupByUnit.get(section.toLowerCase());
    bench.unitSections(box,toolOptions(),/^true$/i.test(current("Disabled")),disabled=>{
      const original=get(s,"Disabled");
      const value=disabled===/^true$/i.test(original)?original??"":disabled?"True":"False";
      stage("Disabled",value);showPending();
    },group?.tool==="Stations"?group.name:"",row=>unitActions(row,s));
    for(const cls of opened)box.querySelector<HTMLDetailsElement>("."+cls).open=true;
  }
  function current(key:string) {
    const source=s.keys.find(k=>k.name.toLowerCase()===key.toLowerCase());
    const name=source?.name??key;
    if(!drafts.has(name))return source?.value;
    const next=drafts.get(name);
    return variableKey.test(name)&&!next?undefined:next;
  }
  if(layer) {
    if(!locked) {
      const row=el("div",box,"","row");
      button(row,"Rename",()=>{if(!unapplied())api.postMessage({type:"renamePoi",section,version});},"edit");
      button(row,"Remove",()=>{if(!unapplied())api.postMessage({type:"remove",section,version});},"trash");
    }
    const own=overlays.own;
    if(locked&&own?.vanilla)
      button(box,"Extend in a local mod…",()=>api.postMessage({type:"extendLayer",uri:own.uri,name:s.name}),"new-file");
    poiProperties(box,s,layer.kind,current,(k,v)=>{stage(k,v);showPending();},locked,key=>{
      mode(p=>{
        stage(key,movedPoi(current(key),p));inspect(true);
      },"Pick "+pretty(key));
    });
    return;
  }
  if(trigger){
    button(box,"Show connections",()=>openTool("Trigger graph"),"git-merge");
    if(!locked)triggerControls(box,s.name,documentText,(changes,focus)=>{
      if(unapplied()||pending)return;
      pending=true;api.postMessage({type:"edit",changes,focus,version});
    },f=>{try{f();}catch(e){notice.textContent=e.message;}});
  }
  if(routeId.test(section))orderEquipment(get(s,"SpawnFrom"),launchPanel(box,s,doc));
  if(unit) {
    if(trafficMember(s))button(box,"Edit generated traffic",()=>openTool("Traffic"),"edit");
    const groupCourse=courseTargets(doc).get(section);
    if(!locked&&groupCourse!==undefined&&faceCourse(doc,new Set([section])).length)
      button(box,"Face initial course · "+groupCourse+"°",()=>send(faceCourse(doc,new Set([section]))),"compass");
    const assigned=doc.sections.filter(t=>/^Trigger\d+$/i.test(t.name)&&get(t,"Action_UnitWaypoints")&&get(t,"Action_Units")?.split(",").some(x=>x.trim()===s.name));
    for(const t of assigned)button(box,"Route · "+(get(t,"Name")||t.name),()=>choose(t.name,true),"map");
    const group=el("details",box,"","unit-checks");
    el("summary",group,"Variable conditions");
    group.open=s.keys.some(k=>variableKey.test(k.name))||[...drafts.keys()].some(k=>variableKey.test(k));
    for(const action of variableActions) {
      const base=action+"ByVariable",all=current(base+"AND"),any=current(base+"OR");
      const exists=all!==undefined||any!==undefined;
      if(!exists&&(locked||action!=="Spawn"&&!/(vessel|submarine)\d+$/i.test(section)))continue;
      const checks=actionConditions(action,base,all,any,locked,(key,value)=>{
        stage(key,value);showPending();
      });
      group.append(checks);
      const override="Campaign"+action;
      if(action!=="Spawn"&&get(s,override)!==undefined)
        el("small",checks,override+" overrides these conditions. Remove it in Properties to use them.","check-warning");
    }
    if(!group.querySelector(".action-conditions"))group.remove();
    group.onkeydown=e=>{
      if(!locked&&(e.ctrlKey||e.metaKey)&&e.key==="Enter"){e.preventDefault();commit();}
    };
  }
  const formations=s.keys.filter(k=>listField(section,k.name)?.mode==="formation");
  formations.forEach((k,i)=>formationForm(box,k.name,drafts.get(k.name)??k.value,value=>{
    stage(k.name,value);showPending();
  },i<2));
  const routes=routeFields(s);
  if(!trigger)for(const key of routes.values())routeForm(box,s,key,stage);
  const set=(key:string,value:string)=>send([{section,key,value}]);
  const details=el("details",box);details.open=true;
  const title=el("summary",details,"Properties");
  const data={doc,catalog:catalog.units,label:labelFor};
  const definitions=trigger?conditionNames(s):[];
  const groups=new Map<string,HTMLDetailsElement>();
  function conditionActions(panel:HTMLDetailsElement,line:HTMLElement,name:string) {
    function stageCondition(next?:string) {
      if(pending||conflict)throw Error("Resolve the pending changes first.");
      const original=sectionSource(doc,find(doc,selected));
      const source=withSectionEdits(sectionDraft??original,drafts);
      const updated=next?renameCondition(source,name,next):removeCondition(source,name);
      sectionDraft=updated===original?undefined:updated;
      drafts.clear();notice.textContent="";
      if(next)panel.dataset.prefix="Condition_"+next+"_";
      inspect(true);
    }
    const del=button(panel.querySelector("summary"),"Delete condition "+name,()=>stageCondition(),"trash",false);
    del.className="delete-condition";
    del.addEventListener("click",e=>e.preventDefault());
    const form=el("div",panel,"","rename-condition");form.hidden=true;
    const field=input(form,name,"Condition name");
    const start=button(line,"Rename "+name,()=>{
      form.hidden=false;panel.open=true;field.value=name;field.focus();field.select();
    },"edit",false);
    start.className="rename";
    start.addEventListener("click",e=>e.preventDefault());
    const cancel=()=>{form.hidden=true;notice.textContent="";start.focus();};
    const save=button(form,"Rename",()=>{
      const next=field.value.trim();
      if(next===name)return cancel();
      if(!next)throw Error("Enter a condition name.");
      stageCondition(next);
    });
    save.className="primary";
    button(form,"Cancel",cancel,"close",false);
    field.onkeydown=e=>{
      if(e.key==="Enter"){e.preventDefault();save.click();}
      if(e.key==="Escape"){e.stopPropagation();cancel();}
    };
  }
  const groupFor=(id:string,name:string)=>{
    if(groups.has(id))return groups.get(id);
    const panel=el("details",box,"","condition");panel.open=true;
    const head=el("summary",panel);
    if(/^Condition_.+_$/i.test(id)) {
      panel.classList.add("trigger-definition");panel.dataset.prefix=id;
      panel.open=expanded.get(id)??(keep||!get(s,"ConditionsCompleted"));
      el("span",head,"","codicon codicon-chevron-right");
      const title=el("span",head,"","condition-title");
      const line=el("span",title,"","condition-line");
      el("span",line,name).title=name;
      if(!locked)conditionActions(panel,line,name);
      const value=el("span",line,"","condition-value");
      el("small",title,pretty(current(id+"Type")??""));
      const refresh=()=>{
        if(panel.open)return;
        value.textContent=value.title=conditionValue(field=>current(id+field)??"",ref=>{
          const target=find(doc,ref);
          if(target)return labelFor(target);
          const [key,variant]=ref.toLowerCase().split("|");
          const unit=names?.get(key);
          return unit?.variants?.[variant]||unit?.title||ref;
        });
      };
      refresh();
      panel.ontoggle=refresh;
    } else head.textContent=name;
    groups.set(id,panel);
    return panel;
  };
  function actionPanel(key:string) {
    const group=actionGroup(key);
    return groupFor(group,group);
  }
  if(trigger)for(const key of routes.values()) {
    const parent=/^Action_/i.test(key)?actionPanel(key):box;
    routeForm(parent,s,key,stage);
  }
  // Keep the source keys as accessible names. Only the visible labels lose
  // the repeated Condition_<id>_ or Action_ prefix.
  let updateTruth:ReturnType<typeof truthPanel>;
  let refreshAttack:(()=>void)|undefined;
  const sidePanel=!layer&&/^sides$/i.test(section);
  const environment=!layer&&/^environment$/i.test(section);
  const missionSection=!layer&&/^mission$/i.test(section);
  const boundsKey=(key:string)=>environment&&/^(MapCenter(Latitude|Longitude)|Lambert(Parallel[12]|Axis(Latitude|Longitude)|ControlPoint(Latitude|Longitude)|Extent|MarginNm))$/i.test(key);
  const builtIn=(key:string)=>!layer&&(boundsKey(key)||scenarioDefault(section,key)!==undefined);
  const defaults=environment?Object.keys(environmentDefaults):missionSection?Object.keys(missionDefaults):[];
  const teamProperties=["Nation","RulesOfEngagement","RelativePositionsScale"];
  const teams=missionSection?sides(doc).filter(side=>/^[\w .-]+$/.test(side)):[];
  const teamKeys=teams.flatMap(side=>teamProperties.map(key=>side+"_"+key));
  const managedFields=new Set([...defaults,...teamKeys].map(k=>k.toLowerCase()));
  function stage(key:string,value:string) {
    const original=s.keys.find(k=>k.name.toLowerCase()===key.toLowerCase());
    const name=original?.name??key;
    const fallback=!layer?scenarioDefault(section,name,current("Weather")):undefined;
    const clear=fallback!==undefined&&(!value||value===fallback)||unit&&variableKey.test(name)&&!value;
    if(clear?!original:value===(original?.value??""))drafts.delete(name);else drafts.set(name,value);
    if(unit&&/^(Telegraph|Type)$/i.test(name))refreshItinerary();
    if(trigger&&/^action_/i.test(name))refreshAffectedUnits();
    if(trigger&&/^(ConditionsCompleted|Condition_Type)$/i.test(name))updateTruth?.(current("ConditionsCompleted"),current("Condition_Type"));
    if(/^Action_(Units|TargetUnits|AttackAmmunition)$/i.test(name))refreshAttack?.();
  }
  const dependent=new Map<string,HTMLElement>();
  function renderField(k:{name:string;value:string},container?:HTMLElement,titleOverride?:string) {
    if(unit&&(variableKey.test(k.name)||/^disabled$/i.test(k.name)))return;
    if(routes.has(k.name.toLowerCase())||listField(section,k.name)?.mode==="formation")return;
    if(unit&&placement(s,origin)&&(oldKey.test(k.name)||/^GeoPosition$/i.test(k.name)))return;
    const part=conditionField(s,k.name),action=trigger&&/^Action_/i.test(k.name);
    const expression=trigger&&/^ConditionsCompleted$/i.test(k.name);
    const check=part&&/^VariableCheck$/i.test(current(part.prefix+"Type"))&&comparisonName(current(part.prefix+"CheckType")||"IsTrue");
    if(check&&/^(Variable|CheckType|CompareTo)$/i.test(part.field))return;
    const parent=container??(part?groupFor(part.prefix,part.name):action?actionPanel(k.name):
      expression?groupFor("expression","When"):headingSlot&&/^heading$/i.test(k.name)?headingSlot:details);
    const field=part?.field??(action?k.name.slice(7):k.name);
    const value=drafts.get(k.name)??k.value;
    const isType=part&&/^type$/i.test(field);
    const header=isType&&parent.classList.contains("trigger-definition")?parent.querySelector("summary"):undefined;
    if(header) {
      // Keep the picker focused while the fields below it are rebuilt.
      let list=header.querySelector("select");
      if(!list) {
        list=picker(header,k.name,properties(data,s,k.name),value,update,locked);
        header.querySelector(".condition-title").after(list.parentElement);
      }
      list.title=pretty(value);
      if(check)renderVariableCheck(el("div",parent,"","property"));
      return;
    }
    const label=el("div",parent,"","property");
    let direction=false;
    if(unit&&/^(variantreference|squadronreference|loadoutvariant|homebase|recoverypoint)$/i.test(k.name)) {
      dependent.get(k.name)?.replaceWith(label);
      dependent.set(k.name,label);
    }
    const row=expression?parent.querySelector("summary"):el("div",label,"","row");
    const caption=expression?row:el("span",row,action&&/^Action_Units$/i.test(k.name)&&current(attackTarget)?"Attacking units":action?actionTitle(k.name):pretty(field));
    if(titleOverride)caption.textContent=titleOverride;
    caption.title=k.name;
    if(builtIn(k.name)&&get(s,k.name)===undefined){
      label.classList.add("ghost-setting");
      caption.title+=" · Inherited until changed";
    }
    const help=fieldHelp[k.name.toLowerCase()];
    if(help && !expression && (unit||k.name.toLowerCase()!=="type")) {
      caption.className="explain";
      hover.bind(caption,()=>detailView({title:k.name,description:help,rows:[],note:s.name}));
    }
    function update(value:string) {
      if(/^RecoveryPoint$/i.test(k.name)) {
        stage(k.name,value.startsWith("HomeBase:")?"":value);
        stage("HomeBase",value.startsWith("HomeBase:")?value.slice(9):"");
      } else if(unit&&/^HomeBase$/i.test(k.name)) {
        stage(k.name,value);
        if(value&&get(s,"RecoveryPoint")!==undefined)stage("RecoveryPoint","");
      } else stage(k.name,value);
      if(unit&&/^(type|recoverypoint|homebase)$/i.test(k.name)) {
        const fields=/^type$/i.test(k.name)?/^(?:loadoutvariant|(?:variant|squadron)reference)$/i:/^(recoverypoint|homebase)$/i;
        for(const field of s.keys)if(fields.test(field.name)&&field.name!==k.name)renderField(field);
      }
      if(isType) {
        for(const key of Array.from(drafts.keys()))if(key.startsWith(part.prefix)&&get(s,key)===undefined&&key!==k.name)drafts.delete(key);
        if(value!==get(s,k.name))for(const [key,defaultValue] of Object.entries(conditionDefaults(value,map.center))) {
          if(get(s,part.prefix+key)===undefined)drafts.set(part.prefix+key,defaultValue);
        }
        const kind=parent.querySelector(".condition-title small");
        if(kind)kind.textContent=pretty(value);
        // Redraw this condition only, preserving unrelated edits and scroll.
        parent.querySelectorAll(".property").forEach(row=>row.remove());
        for(const field of s.keys)if(conditionField(s,field.name)?.prefix===part.prefix)renderField(field);
        for(const [name,value] of drafts)if(name.startsWith(part.prefix)&&get(s,name)===undefined)renderField({name,value});
      }
      if(part&&/^damageconditionmode$/i.test(field)) {
        const threshold=parent.querySelector<HTMLElement>(".threshold");
        if(threshold)threshold.hidden=value!=="IntegrityBelow";
      }
      // The Apply row shifts the inspector down. Keep the dial under the
      // pointer until the drag finishes, while previewing the turn live.
      if(!direction||!label.querySelector(".direction-dial:active"))showPending();
      if(direction){
        if(unit&&/^heading$/i.test(k.name))previews.previewHeading(previewHeading(s));
        paintMap();
      }
      preview?.dispatchEvent(new Event("paint-icon"));
      title.textContent=drafts.size?"Properties · "+drafts.size+" pending":"Properties";
    }
    if(part&&/^damagethresholdpercent$/i.test(field)) {
      label.classList.add("threshold");
      label.hidden=!/^IntegrityBelow$/i.test(drafts.get(part.prefix+"DamageConditionMode")||get(s,part.prefix+"DamageConditionMode")||"IntegrityBelow");
    }
    const context=dependent.has(k.name)&&drafts.size?
      {...s,keys:s.keys.map(entry=>({...entry,value:drafts.get(entry.name)??entry.value}))}:s;
    const op=action&&variableAction.exec(k.name)?.[1].toLowerCase();
    if(expression||op) {
      label.classList.add("trigger-field");
      label.dataset.key=k.name;
      const body=el("div",label,"","list-body");
      const rendered=expression?expressionRows(body,value,definitions,locked,update):assignmentRows(body,value,op,locked,update);
      if(rendered===false) {
        el("code",body,value);
        el("small",body,"Custom syntax. Edit in Text mode.","check-warning");
      }
    } else {
      propertyControl(label,row,data,context,k.name,value,locked,update,commit);
      direction=!!label.querySelector(".direction-dial");
      if(direction){
        label.addEventListener("lostpointercapture",showPending);
        if(parent===headingSlot&&position)label.append(position.elevation);
      }
      else if(!part&&!parent.classList.contains("wind-clouds")&&label.childElementCount===2&&row.childElementCount===1){
        const field=label.lastElementChild;
        if(field instanceof HTMLInputElement)el("div",label,"","scalar-value").append(field);
        else if(field.matches(".picker:has(>select:only-child)"))field.classList.add("scalar-value");
      }
    }
    if(check&&isType)renderVariableCheck(label);
    function renderVariableCheck(label:HTMLElement) {
      const prefix=part.prefix,wrap=el("div",label,"","variable-checks");
      const name=current(prefix+"Variable")??"",value=current(prefix+"CompareTo")??"";
      variableControls(el("div",wrap,"","condition-row"),{name,check,value},locked,next=>{
        stage(prefix+"Variable",next.name);
        const explicit=get(s,prefix+"CheckType");
        stage(prefix+"CheckType",!explicit&&next.check==="IsTrue"?"":next.check);
        if(!next.check.startsWith("Is"))stage(prefix+"CompareTo",next.value);
        showPending();
      });
    }
    if(!locked&&!builtIn(k.name)&&get(s,k.name)!==undefined&&!requiredScenarioField(s,k.name,current)) {
      const del=button(row,"Remove "+k.name,()=>{
        if(del.textContent==="Remove?"){
          if(trigger&&/^Action_TargetUnits$/i.test(k.name)){
            const edits:Change[]=s.keys.filter(a=>attackField.test(a.name)).map(a=>({section,key:a.name,value:null}));
            const remaining=affectedUnits({...s,keys:s.keys.filter(a=>!attackField.test(a.name))});
            if(!remaining.show&&remaining.list)edits.push({section,key:remaining.list.name,value:null});
            send(edits);
          }else set(k.name,null);
        }
        else del.textContent="Remove?";
      },"trash",false);
      if(expression) {
        del.className="remove-expression";
        del.addEventListener("click",e=>e.preventDefault());
      }
    }
    return label;
  }
  let affected:{key:string;label:HTMLElement;warning:HTMLElement};
  // These fields are derived from the current actions, including pending edits.
  // Hiding the picker never removes an authored value or resets another draft.
  function refreshAffectedUnits() {
    const section=drafts.size?{...s,keys:s.keys.map(k=>({...k,value:drafts.get(k.name)??k.value}))}:s;
    const {show,matching,required}=affectedUnits(section);
    const key=show?"Action_Units":matching?"Action_UnitsFromCondition":undefined;
    if(affected&&affected.key!==key) {
      affected.label.remove();
      affected=undefined;
    }
    if(!key)return;
    if(!affected) {
      const source=s.keys.find(k=>k.name.toLowerCase()===key.toLowerCase());
      const label=renderField(source??{name:key,value:""});
      label.classList.add("affected-units");
      actionPanel(key).querySelector("summary").after(label);
      affected={key,label,warning:el("small",label,"","check-warning")};
    }
    const remove=affected.label.querySelector<HTMLButtonElement>(":scope > .row > button");
    if(remove)remove.hidden=!!required||matching&&/^true$/i.test(current("Action_UnitsMatchingCondition"));
    affected.warning.textContent=current(key)?.trim()?"":matching?"Choose an area condition.":required?"Select the units this action affects.":"";
  }
  const sideField=(key:string)=>sidePanel&&/^Side\d+(?:MapColor(?:Night)?)?$/i.test(key);
  if(sidePanel){
    if(sectionDraft!==undefined)el("small",details,"Apply or discard the source edits to edit relations.");
    else sideEditor(details,doc,locked,drafts,relationDrafts,showPending);
  }
  if(position)for(const key of ["telegraph","crewskill"]){
    for(const field of s.keys)if(field.name.toLowerCase()===key)renderField(field,position.settings);
    managedFields.add(key);
  }
  const attack=trigger&&s.keys.some(k=>attackField.test(k.name));
  for(const k of s.keys) {
    if(trigger&&(/^action_units(?:fromcondition)?$/i.test(k.name)||attackField.test(k.name)))continue;
    if(!sideField(k.name)&&!boundsKey(k.name)&&!managedFields.has(k.name.toLowerCase())&&!(missionSection&&missionCount.test(k.name)))renderField(k);
  }
  const setting=(name:string)=>s.keys.find(k=>k.name.toLowerCase()===name.toLowerCase())??
    {name,value:/^FogAmount$/i.test(name)?"":scenarioDefault(section,name)??""};
  for(const name of defaults){
    if(name==="WindDirection"){
      const pair=el("div",details,"","wind-clouds");
      renderField(setting(name),pair);
      renderField(setting("Clouds"),pair);
    }else if(name!=="Clouds")renderField(setting(name));
  }
  if(missionSection){
    const settings=el("details",box);
    el("summary",settings,"Task force settings");
    for(const team of teams){
      el("strong",settings,pretty(team));
      for(const key of teamProperties)renderField(setting(team+"_"+key),settings,pretty(key));
    }
    const counts=el("details",box);
    el("summary",counts,"Mission counts");
    const missing=countFixes(doc).fixes.filter(c=>c.section===s.name&&get(s,c.key)===undefined);
    for(const k of s.keys)if(missionCount.test(k.name))renderField(k,counts);
    for(const {key,value} of missing)renderField({name:key,value:""},counts,pretty(key)+" ("+value+" found)");
    if(counts.childElementCount===1)el("small",counts,"Counts appear as units and triggers are added.");
  }
  if(trigger) {
    if(attack){
      const target=s.keys.find(k=>/^Action_TargetUnits$/i.test(k.name));
      renderField(target??{name:attackTarget,value:""});
      refreshAttack=attackControls(actionPanel(attackTarget),{doc,section:s,locked,current,label:labelFor,lookup:orderEquipment,
        catalog:()=>names,stage:(key,v)=>{stage(key,v);showPending();},pending:unapplied,send:edits=>send(edits),
        play:(start,edits)=>openTool("Playback",undefined,undefined,undefined,{start,edits})});
    }
    refreshAffectedUnits();
    const named=get(s,"Condition_Type")===undefined;
    if(!locked&&named&&definitions.length&&get(s,"ConditionsCompleted")===undefined)
      renderField({name:"ConditionsCompleted",value:""});
    const conditions=definitions.length||(!locked&&named)?groupFor("conditions","Conditions"):undefined;
    if(conditions) {
      conditions.classList.add("condition-list");
      box.append(conditions);
      for(const panel of groups.values())if(panel.dataset.prefix)conditions.append(panel);
    }
    const when=groups.get("expression");
    if(when)box.append(when);
    for(const name of actionGroups) {
      const actions=groups.get(name);
      if(actions)box.append(actions);
    }
    if(!locked)triggerForm(s,named?conditions:undefined,box);
  }
  if(!locked) {
    const known=mapItem(s)?[]:catalog.fields[sectionGroup(section)]??[];
    const extra=el(trigger?"details":"div",box,"","extra");
    el(trigger?"summary":"strong",extra,"Add property");
    const more=mapItem(s)?["Color","BorderWidth","LineStyle","FillStyle","FillOpacity","VisibleIn","Bearing","LabelKey","LockPosition",...(symbolKind(s)?["Domain","Side"]:["AllowedUnitTypes","NameKey"])]:unit?["Type","VariantReference","SquadronReference","LoadoutVariant","CrewSkill","Telegraph","RecoveryPoint","HomeBase","Heading"]:[];
    const managed=(key:string)=>sideField(key)||builtIn(key)&&(!boundsKey(key)||get(s,key)!==undefined)||trigger&&/^action_units$/i.test(key)||unit&&/^disabled$/i.test(key);
    const managedHint=sidePanel?"Use the side controls above.":missionSection?"Use the mission settings above.":environment?"Use the Environment fields above.":unit?"Use Start enabled under Status.":"Select affected units under Actions after adding a unit action.";
    const pair=el("div",extra,"","property-pair");
    const key=input(pair,"","Property",[...new Set([...known,...more,...missionProperties(s)])].filter(k=>get(s,k)===undefined&&!managed(k)));
    const container=el("div",pair);
    let readValue:()=>string;
    const refresh=()=>{
      container.replaceChildren();
      const field=key.value.trim();
      if(managed(field)) {
        el("small",container,managedHint);
        return;
      }
      const options=properties(data,s,field);
      if(/^(Disabled|LockPosition|UnlimitedFuel|AircraftRecovery|TaskForceModeAnchor|TaskForceModePlaceholderUnit)$/i.test(field)) {
        const flag=el("input",el("label",container,pretty(field)));
        flag.type="checkbox";flag.ariaLabel=field;
        readValue=()=>flag.checked?"True":"False";
      } else if(listField(section,field)||directionKey.test(field)||/^Side\d+MapColor(Night)?$/i.test(field)) {
        let value="";
        const update=(next:string)=>{value=next;};
        if(listField(section,field)?.mode==="formation")formationForm(container,field,"",update);
        else propertyControl(container,el("div",container,"","row"),data,s,field,"",false,update,()=>add.click());
        readValue=()=>value;
      } else if(options.length) {
        const choice=picker(container,field,options,"",()=>{});
        readValue=()=>choice.value;
      } else {
        const control=input(container,"","Value");
        readValue=()=>control.value;
      }
    };
    key.oninput=refresh;refresh();
    const add=button(extra,"Add property",()=>{
      const field=key.value.trim();
      if(managed(field))throw Error(managedHint);
      const value=readValue();
      if(get(s,field)!==undefined) throw Error("This property is already listed.");
      if(variableKey.test(field)) {
        const bad=container.querySelector<HTMLInputElement>(":invalid");
        if(bad){bad.reportValidity();return;}
        if(!value)throw Error("Add a condition first.");
        if(get(s,oppositeKey(field))!==undefined)throw Error("Change the match mode in Variable conditions.");
      }
      if(/^recoverypoint$/i.test(field)) {
        const home=value.startsWith("HomeBase:");
        const changes=[{section,key:field,value:home?"":value}];
        if(home||get(s,"HomeBase"))changes.push({section,key:"HomeBase",value:home?value.slice(9):""});
        send(changes);
      }
      else set(field,value);
    },"add");
  }
  if(environment&&s.keys.some(k=>boundsKey(k.name))){
    const bounds=el("details",box,"","environment-bounds");
    el("summary",bounds,"Scenario bounds");
    button(bounds,"Edit play area",()=>openTool("Play area"),"edit");
    const pairs=[["MapCenter","Map center"],["LambertAxis","Lambert axis"],["LambertControlPoint","Control point"]];
    for(const [prefix,title] of pairs){
      const keys=["Latitude","Longitude"].map(axis=>prefix+axis);
      if(keys.every(key=>get(s,key)===undefined))continue;
      const pair=el("div",bounds,"","coordinate-pair");
      el("span",pair,title);
      for(const [i,key] of keys.entries()){
        const {name,value}=setting(key);
        const label=el("label",pair,i?"Lon":"Lat");
        const field=input(label,drafts.get(name)??value);
        field.type="number";field.step="any";field.ariaLabel=field.title=name;
        field.min=i?"-180":"-90";field.max=i?"180":"90";
        field.readOnly=locked;field.required=true;
        field.oninput=()=>{stage(name,field.value);showPending();};
      }
    }
    for(const k of s.keys)if(boundsKey(k.name)&&!/Latitude$|Longitude$/i.test(k.name))renderField(k,bounds);
    if(get(s,"LambertExtent")!==undefined&&get(s,"LambertMarginNm")===undefined)
      renderField({name:"LambertMarginNm",value:"1"},bounds);
  }
  if(trigger){
    updateTruth=truthPanel(box,name=>{
      const id=name?"condition_"+name.toLowerCase()+"_":"expression";
      const target=[...groups].find(([key])=>key.toLowerCase()===id)?.[1]??groups.get("expression");
      if(!target)return;
      for(let item:HTMLElement=target;item&&item!==box;item=item.parentElement)
        if(item instanceof HTMLDetailsElement)item.open=true;
      target.querySelector("summary")?.focus({preventScroll:true});
      target.scrollIntoView({block:"nearest"});
    });
    updateTruth(current("ConditionsCompleted"),current("Condition_Type"));
  }
  if(keep)box.scrollTop=scroll??0;
}
window.addEventListener("message",({data})=>{
  if(data.type==="orderEquipment"){
    const wait=equipmentRequests.get(data.ticket);
    if(wait&&data.version===version){
      wait.data=Object.values(data.data)[0] as Equipment;
      for(const f of wait.handlers.splice(0))f(wait.data);
      if(!wait.data)equipmentRequests.delete(data.ticket);
    }
    return;
  }
  if(bench.receive(data))return;
  if(data.type==="mapError"){notice.textContent=data.error;return;}
  if(data.type==="map") {
    const value=data.data;
    shipping=value.shipping;
    bench.receive({type:"shipping",shipping});
    if(value.terrain!==terrain||value.custom!==!!map.background.relief) {
      terrain=value.terrain;
      previews.reset(true);
      map.background.relief=value.custom?new Relief(value.overview,msg=>api.postMessage(msg)):undefined;
      map.background.invalidate();
      if(editing||panel.querySelector(".unit-visual"))visualFor("inspector",find(doc,selected));
    }
    const previous=overlays.own?.uri;
    overlays.receive(value,data.current);
    overlays.update(bounds,doc,!!layer,locked);
    if(layer&&locked&&previous!==overlays.own?.uri&&!hasDraft())inspect(true);
    if(!addPoint)mode();
    draw();return;
  }
  if(data.type==="relief") {
    if(map.background.relief?.receive(data.ticket,data.patch)) {
      map.background.invalidate();paintMap();
    }
    return;
  }
  if(data.type==="poiFocus") {
    if(layer&&doc&&find(doc,data.name)&&!unapplied()) {
      map.zoom=Math.max(map.zoom,3);
      choose(data.name,true);
    }
    return;
  }
  if(data.type==="oob") {
    notice.textContent=data.error||"";
    if(!data.error)receiveRoster?.(data.file,data.choices);
    return;
  }
  if(data.inCampaign!==undefined)inCampaign=data.inCampaign;
  if(data.type==="terrain")return previews.terrain.receive(data.ticket,data.patch);
  if(data.type==="heights")return previews.terrain.receiveHeights(data.ticket,data.heights);
  if(data.type==="unitImage")return previews.receive(data);
  if(data.icons) {
    void map.icons.load(data.icons).then(()=>{
      paintUnitCursor(cursor);
      if(doc)paintMap();
      for(const card of document.querySelectorAll(".symbol-preview"))card.dispatchEvent(new Event("paint-icon"));
    });
    return;
  }
  if(data.catalog&&!layer) {
    const active=editing||panel.querySelector(".unit-visual");
    if(catalog.units.length)previews.reset();
    catalog=data.catalog;
    names=new Map(catalog.units.map(u=>[u.name.toLowerCase(),u]));
    bench.receive({type:"catalog",names,presets:catalog.presets});
    if(!doc)return;
    // The dictionary can arrive after the user has started dragging or editing.
    // Rename existing marks and buttons in place to preserve focus and position.
    for(const m of items)if(m.index===undefined)m.label=labelFor(m.section);
    paintMap();
    if(search.value)outline();
    else unitRows.forEach((span,s)=>updateUnitRow(s,span));
    const heading=panel.querySelector<HTMLElement>(".unit-heading");
    if(heading)unitHeading(find(doc,selected),heading);
    if(active)visualFor("inspector",find(doc,selected));
    if(editing)updateTools();
    hover.refresh();
    refreshItinerary();
    // A catalog refresh must not replace a station plot or activation rule being edited.
    if(!hasDraft()&&!panel.contains(document.activeElement)&&panel.querySelector("details")&&
      !panel.querySelector(".unit-stations[open],.activation-add"))inspect(true);
    return;
  }
  if (!doc&&data.layer) {
    showPoi.lastChild.textContent="Other POIs";
    layer=data.layer;
    planner.hidden=logic.hidden=playback.hidden=true;
    play.hidden=true;search.placeholder="Find a location";
    group.replaceChildren(...["All locations",...poiKinds,"Airport + Port"].map(name=>new Option(name,name)));
    canvas.ariaLabel="Points of interest. Drag a location to move it.";
  }
  receiveDocument(data);
});
function receiveDocument(data:{version:number;text:string;locked:boolean;error?:string;focus?:string;applied?:boolean}) {
  if(data.version<(conflict?.version??version))return;
  const changedVersion=version!==data.version;
  if(changedVersion) {equipmentRequests.clear();selection.clear();}
  documentText=data.text;
  const keepDraft=hasDraft() && !data.applied;
  if(pending && !data.error && !data.applied && data.version===version)return;
  if(keepDraft) {
    pending=false;
    if(data.error)notice.textContent=data.error;
    if(!conflict && data.version===version && data.locked===locked)return;
    const next=scenarioDocument(data.text),before=find(doc,selected),after=find(next,selected);
    const changed=!after || relationDrafts.size>0&&(
      sectionSource(doc,before)!==sectionSource(next,after)||
      [...relationDrafts.keys()].some(k=>get(find(doc,"Relations"),k)!==get(find(next,"Relations"),k)))||
      next.sections.filter(s=>s.name.toLowerCase()===selected.toLowerCase()).length!==1 ||
      (sectionDraft!==undefined&&sectionSource(doc,before)!==sectionSource(next,after))||
      [...drafts.keys()].some(k=>{
        const other=oppositeKey(k);
        return get(before,k)!==get(after,k)||other&&get(before,other)!==get(after,other);
      }) ||
      (positionDraft && (JSON.stringify(placement(before,origin)?.point)!==JSON.stringify(placement(after,mapCenter(next))?.point) ||
        get(before,"RandomSpawnCenter")!==get(after,"RandomSpawnCenter")));
    if(changed||conflict||data.locked||(layer?!editableLayer(next):next.modifiers.length||!find(next,"Mission"))) {
      conflict=data;
      const apply=panel.querySelector<HTMLButtonElement>(".pending .primary");
      if (apply) apply.disabled=true;
      notice.textContent="Source changed or became read-only. Copy any needed draft values before discarding to reload.";
      return;
    }
  } else {drafts.clear();relationDrafts.clear();positionDraft=undefined;sectionDraft=undefined;}
  menu.close();
  if(keepDraft)data={...data,focus:selected};
  const initial=!doc,retain=!initial&&(!data.focus||selected===data.focus);
  endAim();
  pending=false;version=data.version;doc=scenarioDocument(data.text);origin=mapCenter(doc);
  const sidesSection=find(doc,"Sides");
  map.sideColors.clear();
  for(const k of sidesSection?.keys??[])if(/^Side\d+$/i.test(k.name)){
    const color=mapColor(get(sidesSection,k.name+"MapColorNight"))||mapColor(get(sidesSection,k.name+"MapColor"));
    if(color)map.sideColors.set(k.value.split("|")[0].trim().toLowerCase(),color);
  }
  drag=undefined;marquee.hidden=true;
  indexUnitGroups();
  const shared=savedLayout(doc),signature=JSON.stringify([shared,doc.sections.filter(s=>/^Trigger\d+$/i.test(s.name)).map(s=>s.name)]);
  if(initial?Object.keys(shared).length:layoutSource!==signature)graphPositions=shared;
  layoutSource=signature;
  if(initial&&saved) {
    selected=saved.selected;group.value=saved.filter;search.value=saved.query;
    layers.forEach((layer,i)=>layer.checked=saved.layers[i]??true);
  }
  setVariableNames(scenarioVariables(doc.sections));
  bounds=scenarioBounds(doc);
  const mission=find(doc,"Mission");
  locked=data.locked||!!mapError(doc)?.startsWith("Unsupported")||(layer?!editableLayer(doc):!!doc.modifiers.length||!mission);
  const suggestion=!bounds&&!layer&&mission?suggestedArea(doc):undefined;
  ghost=suggestion?projectedArea(playable(suggestion.center,suggestion.edge,0,1)):undefined;
  for(const button of cornerButtons)button.title=(ghost?"Suggested play area":"Play area")+" · Click to edit or drag to resize and rotate. Shift keeps the rotation.";
  const keepPlacing=changedVersion&&pendingPlacement&&data.applied&&!locked&&bench.placedUnit(pendingPlacement,doc);
  if(changedVersion&&!keepPlacing)bench.close();
  if(changedVersion||data.applied||data.error)pendingPlacement=undefined;
  overlays.update(bounds,doc,!!layer,locked);
  title.textContent=layer?.filename||get(find(doc,"Language_en"),"Name")||"Scenario";
  notice.textContent=data.error||mapError(doc)||(layer?editableLayer(doc)?"":"Edit this layer's directives in source.":!mission?"No [Mission] section. Open a scenario INI.":doc.modifiers.length?"INI directives present. Use source to edit.":"");
  const {changes,skipped,reasons:causes}=conversions(doc);
  reasons=causes;
  updateAddButtons();save.disabled=locked;
  convert.hidden=locked||!changes.length;
  convert.lastChild.textContent="Convert "+changes.length+" positions";
  convert.title="Convert all resolvable legacy unit positions to GeoPosition";
  review=new Set(skipped);
  badge.hidden=!locked&&!skipped.length;badge.disabled=locked;
  badge.lastChild.textContent=locked?"Read only":skipped.length+" to review";
  badge.title=locked?"Edit a local copy to make changes":"Show units that need manual review";
  if(group.value==="Legacy positions"&&!changes.length&&!skipped.length || group.value==="Needs review"&&!skipped.length)group.value="Units";
  selected=find(doc,data.focus||selected||"")?.name??mission?.name??doc.sections[0]?.name;
  if(!textMode&&!layer&&/^relations$/i.test(selected)&&find(doc,"Sides"))selected=find(doc,"Sides").name;
  items=layer?doc.sections.flatMap(s=>{
    const p=pointOfInterest(s,layer.kind,doc.lines);
    return p?[poiMark(p,s)]:[];
  }):marks(doc,origin,labelFor);
  if(initial&&saved) {map.center=saved.center;map.zoom=map.limitZoom(saved.zoom);}
  else if(initial&&layer)map.fit(items);
  else if(initial)map.fit(deploymentFocus(items.filter(m=>m.unit),bounds),origin);
  if(editing) {
    const mark=items.find(m=>m.unit&&m.section.name===selected);
    if(mark)map.center={lat:mark.lat,lon:mark.lon};
  }
  if(data.applied&&keepSelection)for(const id of keepSelection)if(find(doc,id))selection.add(id);
  if(data.applied||data.error)keepSelection=undefined;
  mode();outline();inspect(retain);draw();
  if(reopenTraffic&&(data.applied||data.error)){
    reopenTraffic=false;
    if(data.applied&&groupByUnit.get(selected?.toLowerCase())?.tool==="Traffic"){
      revealSelected();
      openTool("Traffic");
    }
  }
}
api.postMessage({type:"ready"});
api.postMessage({type:"groups"});
