import "./scenario-viewer.css";
import {symbolKind,symbolKinds,iconSides,domains,iconKey,symbolColors,affiliation,symbolColor,drawArrow,duplicateAnchor} from "./scenario-symbols";
import {scenarioBounds,type Bounds} from "./scenario-bounds";
import {UnitPreviews} from "./scenario-unit-viewer";
import {editorHover,detailView} from "./editor-hover";
import {fieldHelp,scenarioLabel,sectionDetail,waypointDetail,type UnitInfo} from "./scenario-details";
import {parse,sectionGroup,type IniSection} from "./ini";
import {Chart,marks,type Mark} from "./scenario-map";
import {addCondition,find,get,format,geo,mapCenter,valid,unitPattern,placement,moved,conversions,oldKey,createItem,kinds,sides,route,editRoute,type Change,type Point,type Scenario} from "./scenario";
type ViewState={selected:string;center:Point;zoom:number;layers:boolean[];filter:string;query:string;collapsed:string[]};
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
let bounds:Bounds,editing=false;
let doc:Scenario,origin:Point,version:number,locked=false,selected="Mission",serial=0,items:Mark[]=[],visible:Mark[]=[];
const previews=new UnitPreviews(message=>api.postMessage(message));
window.addEventListener("pagehide",()=>previews.dispose());
const hover=editorHover(()=>previews.hide("hover"));
let names:Map<string,UnitInfo>|undefined;
const infoFor=(s:IniSection)=>names?.get(get(s,"Type")?.toLowerCase());
const labelFor=(s:IniSection)=>!names&&unitPattern.test(s.name) ? get(s,"Type")||s.name : scenarioLabel(doc,s,infoFor(s));
const visualFor=(slot:"hover"|"inspector",s:IniSection)=>{
  const pose=s&&placement(s,origin),lockedPosition=/^true$/i.test(get(s,"LockPosition"));
  const active=slot==="inspector"&&editing;
  const visual=previews.show(slot,s,version,{
    name:s?.name,point:pose?.point,heading:Number(get(s,"Heading"))||0,
    bounds:pose?bounds:undefined,showBounds:active&&layers[4].checked,
    nearby:active&&layers[2].checked?items.filter(m=>m.unit).map(m=>({name:m.section.name,label:m.label,point:m})):[],
    editable:()=>active&&s.name===selected&&!locked&&!lockedPosition&&!pending&&!unapplied(),
    move:p=>send([moved(s,origin,p)]),
    turn:heading=>send([{section:s.name,key:"Heading",value:String(heading)}]),
    select:name=>choose(name,true)
  },active,infoFor(s)?.blur);
  if(visual)visual.ariaLabel=labelFor(s)+" preview";
  return visual;
};
const detailsFor=(s:IniSection)=>detailView(sectionDetail(doc,s,infoFor(s)),visualFor("hover",s)??symbolPreview(s));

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
let catalog:{units:UnitInfo[];fields:Record<string,string[]>}={units:[],fields:{}};
let pending=false,addPoint:((p:Point)=>void)|undefined;
const header=el("header",document.body);
button(header,"Toggle outline",()=>{main.classList.toggle("no-list");},"layout-sidebar-left",false);
const title=el("strong",header);
const add=button(header,"Add",()=>{if(!unapplied())newItem();},"add");add.className="primary";
const convert=button(header,"Convert",()=>send(conversions(doc).changes),"replace-all");
const badge=button(header,"Review",()=>{
  search.value="";group.value="Needs review";
  const first=review.values().next().value;
  if(first)choose(first,true);
},"warning");
let review=new Set<string>();
button(header,"Source",()=>api.postMessage({type:"source",section:selected}),"go-to-file");
const save=button(header,"Save",()=>{if(!unapplied())api.postMessage({type:"save"});},"save",false);
button(header,"Test in Sea Power",()=>{if(!unapplied())api.postMessage({type:"play"});},"play",false);
button(header,"Toggle inspector",()=>{main.classList.toggle("no-inspector");},"layout-sidebar-right",false);
const notice=el("div",document.body,"","notice");notice.role="alert";
const main=el("main",document.body),nav=el("nav",main),filter=el("div",nav,"","filter");
const search=input(filter,"","Find units or properties");search.type="search";search.oninput=outline;
const group=select(filter,["All sections","Units","Legacy positions","Needs review","Triggers","Map","Operations","Mission"],"Filter sections");
group.onchange=outline;
const tree=el("div",nav,"","scroll");
const center=el("section",main),bar=el("div",center,"","bar");
const enter=button(bar,"3D Edit",()=>{
  if(unapplied()||pending)return;
  const unit=items.find(m=>m.unit&&m.section.name===selected&&get(m.section,"Type"))??items.find(m=>m.unit&&get(m.section,"Type"));
  if(unit){editing=true;choose(unit.section.name,true);}
},"cube");
const back=button(bar,"Chart",()=>{if(unapplied())return;editing=false;coords.textContent="";inspect(true);draw();},"map");
const reset=button(bar,"Center unit",()=>previews.stage?.view("Perspective"),"target");
const fitUnits=button(bar,"Fit units",()=>{map.fit(items.filter(m=>m.unit),origin);draw();},"screen-full");
const fitAll=button(bar,"Fit all",()=>{map.fit(items,origin);draw();},"screen-full");
const globe=button(bar,"Globe",()=>{map.zoom=map.minimumZoom;draw();},"globe");
const fitBounds=button(bar,"Fit bounds",()=>{
  layers[4].checked=true;map.fit(bounds.outline,origin);draw();
},"screen-full");
const layers=["Routes","Areas","Labels","Symbols","Bounds"].map(name=>{
  const label=el("label",bar),check=el("input",label);check.type="checkbox";check.checked=true;check.onchange=()=>{if(editing)visualFor("inspector",find(doc,selected));draw();};label.append(name);return check;
});
const viewport=el("div",center,"","viewport");
const canvas=el("canvas",viewport);canvas.ariaLabel="Scenario map. Select a unit in the list to edit its location.";canvas.tabIndex=0;
const map=new Chart(canvas);
const footer=el("footer",center),coords=el("span",footer);
button(footer,"Zoom out",()=>zoom(.7),"remove",false);
button(footer,"Zoom in",()=>zoom(1/.7),"add",false);
const panel=el("aside",main);
const poseLabel=el("span",bar,"","scene-name");
function updateTools() {
  enter.hidden=fitUnits.hidden=fitAll.hidden=globe.hidden=editing;
  enter.disabled=!items.some(m=>m.unit&&get(m.section,"Type"));
  back.hidden=reset.hidden=poseLabel.hidden=!editing;
  fitBounds.hidden=editing||!bounds;
  layers.forEach((input,i)=>input.parentElement.hidden=i===4?!bounds:editing&&i!==2);
  canvas.classList.toggle("covered",editing);
  if(editing)poseLabel.textContent=labelFor(find(doc,selected));
}
const hint=el("div",document.body,"","hint");
function mode(action?:(p:Point)=>void,message="") {
  if(action&&editing){editing=false;inspect(true);}
  addPoint=action;canvas.classList.toggle("picking",!!action);
  hint.replaceChildren();el("span",hint,action ? message+"   ·   Esc to cancel" : locked?"Read only   ·   Edit a local copy to make changes":"Drag units and waypoints to move   ·   Scroll to zoom");
  if(editing&&!action) {
    const fixed=locked||/^true$/i.test(get(find(doc,selected),"LockPosition"));
    hint.firstChild.textContent=(fixed?"Position locked":"Drag unit to move · Shift-drag unit to turn")+" · Drag background to orbit · Right-drag to pan";
    el("span",hint,"Sea Power terrain");
  } else el("span",hint,"Natural Earth coastline");
}
const drafts=new Map<string,string>();
let positionDraft:(()=>Change)|undefined;
function unapplied() {
  if(!drafts.size&&!positionDraft)return false;
  main.classList.remove("no-inspector");
  notice.textContent="Apply or discard the pending changes in the inspector first.";
  return true;
}
function showPending() {
  const row=panel.querySelector<HTMLElement>(".pending");
  row.hidden=!drafts.size&&!positionDraft;
  if(row.hidden) notice.textContent="";
}
function commit() {
  const changes:Change[]=Array.from(drafts,([key,value])=>({section:selected,key,value}));
  if(positionDraft)changes.push(positionDraft());
  send(changes,selected,true);
}
function send(changes:Change[],focus=selected,applying=false) {
  if(!applying&&unapplied())return;
  if(locked || !changes.length || pending) return;
  pending=true;mode();api.postMessage({type:"edit",changes,focus,version});
}
function choose(name:string,pan=false) {
  if(unapplied())return;
  selected=name;mode();main.classList.remove("no-inspector");outline();inspect();
  const active=tree.querySelector<HTMLButtonElement>("button.active");
  if(active) {
    active.closest("details").open=true;
    active.scrollIntoView({block:"nearest"});
    if(pan)active.focus({preventScroll:true});
  }
  const target=items.find(m=>m.section.name===name);
  if(target && pan) map.center={lat:target.lat,lon:target.lon};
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
  const groups=new Map<string,IniSection[]>();
  for(const s of doc.sections) {
    const unit=unitPattern.exec(s.name);
    const category=unit?"Units":/^Trigger\d+$/i.test(s.name)?"Triggers":
      /^(CivilianRoute|PatrolZone)|_WeaponSystem/i.test(s.name)?"Operations":
      items.some(m=>m.section===s)||/^(MapSymbols|GameplayAnchors|Zones)$/i.test(s.name)?"Map":"Mission";
    if(group.value==="Needs review" ? !review.has(s.name) : group.value==="Legacy positions" ? !unit||!legacy(s) : group.selectedIndex && group.value!==category) continue;
    if(q && ![s.name,labelFor(s),unit&&infoFor(s)?.title,...s.keys.flatMap(k=>[k.name,k.value])].some(t=>t&&searchable(t).includes(q)))continue;
    const label=unit?.[1]??(/^Language_/i.test(s.name)?"Translations":/_WeaponSystem/i.test(s.name)?"Weapons":category);
    if(!groups.has(label))groups.set(label,[]);
    groups.get(label).push(s);
  }
  for(const [name,sections] of groups) {
    const folder=el("details",tree);folder.open=!!search.value||!!group.selectedIndex||!collapsed.has(name);
    folder.ontoggle=()=>{
      if(folder.isConnected&&!search.value&&!group.selectedIndex) {
        folder.open?collapsed.delete(name):collapsed.add(name);
        remember();
      }
    };
    const summary=el("summary",folder,name);el("small",summary,String(sections.length));
    for(const s of sections) {
      const unit=unitPattern.exec(s.name);
      const label=/^Language_/i.test(s.name)?s.name:labelFor(s);
      const weapon=/^(.+?)(Vessel|Submarine|Aircraft|Helicopter|LandUnit)(\d+)_WeaponSystem(\d+)$/i.exec(s.name);
      const caption=weapon ? weapon[1].replace(/^Taskforce/i,"TF")+" "+weapon[2][0]+weapon[3]+" · Weapon "+weapon[4] : label||s.name;
      const b=button(folder,caption,()=>choose(s.name,true),"",!unit);
      b.dataset.section=s.name;
      b.setAttribute("aria-label",caption===s.name?s.name:caption+" · "+s.name);
      hover.bind(b,()=>detailsFor(s));
      b.classList.toggle("active",selected===s.name);
      if(unit) {
        el("small",b,unit[2].slice(0,1)+unit[3]);
        unitRows.set(s,el("span",b,label));
      }
      if(review.has(s.name))el("span",b,"","codicon codicon-warning");
      else if(legacy(s))el("span",b,"","codicon codicon-history");
    }
  }
  if(!groups.size)el("p",tree,"No matches");
  tree.scrollTop=scroll;remember();
}
const collapsed=new Set<string>(saved?.collapsed??["Translations","Weapons"]);
let rememberTimer:number;
function remember() {
  window.clearTimeout(rememberTimer);
  rememberTimer=window.setTimeout(()=>{
    if(doc)api.setState?.({selected,center:map.center,zoom:map.zoom,layers:layers.map(l=>l.checked),filter:group.value,query:search.value,collapsed:[...collapsed]});
  },120);
}
function draw() {
  if(!doc) return;
  hover.hide();
  remember();
  visible=items.filter(m=>m.unit || (m.index!==undefined?layers[0]:symbolKind(m.section)?layers[3]:layers[1]).checked);
  paintMap();
}
let frame=0,settle=0;
function paintMap() {
  if(editing) {
    const mark=items.find(m=>m.unit&&m.section.name===selected);
    if(mark)coords.textContent=geo(mark)+"  ·  "+(get(mark.section,"Heading")||"0")+"°";
    return;
  }
  if(frame)return;
  frame=requestAnimationFrame(()=>{
    frame=0;
    if(editing)return;
    map.bounds=layers[4].checked?bounds?.outline:undefined;
    const mission=find(doc,"Mission");
    map.draw(visible,selected,get(mission,"PlayerTaskforce"),get(mission,"EnemyTaskforce"),layers[2].checked,origin,layers[1].checked,s=>infoFor(s)?.classification);
  });
}
function navigate() {
  map.moving=true;
  clearTimeout(settle);
  settle=window.setTimeout(()=>{map.moving=false;if(map.globe)paintMap();},160);
  draw();
}
function zoom(factor:number,x=map.width/2,y=map.height/2) {
  if(editing)return previews.stage?.zoom(factor);
  map.zoomAt(factor,x,y);
  navigate();
}
canvas.onkeydown=e=>{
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
let drag:{x:number;y:number;mark?:Mark;start:Point;active:boolean;version:number};
function hit(x:number,y:number) {
  let best:Mark,distance=11;
  for(const mark of map.drawn) {
    const p=map.project(mark),d=Math.hypot(p.x-x,p.y-y);
    if(!p.hidden&&d<distance){best=mark;distance=d;}
  }
  return best;
}
canvas.onpointerdown=e=>{
  if(e.button!==0||pending||unapplied())return;
  const location=map.inverse(e.offsetX,e.offsetY);
  if(addPoint) {
    if(!location)return;
    const f=addPoint;mode();
    try { f(location); } catch(error) {notice.textContent=error.message;}
    return;
  }
  const mark=hit(e.offsetX,e.offsetY);
  const label=!mark&&map.labelAt(e.offsetX,e.offsetY);
  if(label) return choose(label.section.name);
  if(!location)return;
  if(mark) choose(mark.section.name);
  const movable=mark&&!locked&&!/^true$/i.test(get(mark.section,"LockPosition"));
  drag={x:e.offsetX,y:e.offsetY,mark:movable?mark:undefined,start:{...(movable?mark:map.center)},active:false,version};
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointerleave=hover.hide;
canvas.onpointermove=e=>{
  const x=e.offsetX,y=e.offsetY;
  const location=map.inverse(x,y);
  coords.textContent=location?geo(location):"";
  if(!drag) {
    const marker=!addPoint&&(hit(x,y)??map.labelAt(x,y));
    canvas.classList.toggle("over",!!marker);
    if(!marker||e.buttons||e.pointerType==="touch")hover.hide();
    else hover.show(canvas,marker,()=>marker.index===undefined?detailsFor(marker.section):
      detailView(waypointDetail(doc,marker.section,marker.key,marker.index,infoFor(marker.section))),{x:e.clientX,y:e.clientY});
    return;
  }
  if(!drag.active && Math.hypot(x-drag.x,y-drag.y)<4)return;
  drag.active=true;
  if(drag.mark) {
    if(location)Object.assign(drag.mark,location);
    draw();
  } else {
    map.pan(drag.start,x-drag.x,y-drag.y);
    navigate();
  }
};
canvas.onpointerup=e=>{
  const d=drag;drag=undefined;
  if(!d?.active||!d.mark||d.version!==version)return;
  if(!map.inverse(e.offsetX,e.offsetY)){Object.assign(d.mark,d.start);draw();return;}
  const m=d.mark,s=m.section,key=m.key,raw=get(s,key);
  try {
    if(m.unit) send([moved(s,origin,m)]);
    else {
      const value=m.index!==undefined?editRoute(raw,origin,m,m.index):
        /_PositionNM$/i.test(key)?"geo,"+geo(m)+","+(raw.split(",")[/^geo,/i.test(raw)?3:1]||"0"):
        geo(m)+(raw.split(",").length===3?","+raw.split(",")[2]:"");
      const changes=[{section:s.name,key,value}];
      if(/^geopoint1$/i.test(key)&&duplicateAnchor(s))changes.push({section:s.name,key:"GeoPoint",value});
      send(changes);
    }
  } catch(e) {notice.textContent=e.message;Object.assign(m,d.start);draw();}
};
function cancel() {
  if(drag?.mark)Object.assign(drag.mark,drag.start);
  drag=undefined;mode();draw();
}
canvas.onpointercancel=cancel;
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

function unitChoices(kind:string) {
  return catalog.units.filter(u=>u.kinds?.includes(kind.toLowerCase())).map(u=>u.name).sort();
}
function newItem() {
  editing=false;updateTools();mode();main.classList.remove("no-inspector");
  previews.hide("inspector");viewport.querySelector(".unit-visual")?.remove();panel.replaceChildren();
  el("h3",panel,"Add to scenario");
  const box=el("div",panel,"","scroll form");
  const kind=select(box,[...kinds,"Formation","Trigger","Objective","Side","CivilianRoute","PatrolZone","Zone","Symbol","Anchor"],"Item");
  const side=select(box,sides(doc),"Side");
  const fields=el("div",box);
  function update() {
    fields.replaceChildren();mode();
    const unit=kinds.includes(kind.value),formation=kind.value==="Formation";
    side.hidden=["Trigger","Side"].includes(kind.value);
    const name=input(fields,"",unit?"Unit type":kind.value==="Objective"||kind.value==="Side"?"Identifier":"Name",unit?unitChoices(kind.value):[]);
    const members:string[]=[];
    if(formation) {
      el("p",fields,"Select the leader first.");
      for(const s of units().filter(s=>unitPattern.exec(s.name)[1]===side.value)) {
        const label=el("label",fields),check=el("input",label);check.type="checkbox";
        check.onchange=()=>check.checked?members.push(s.name):members.splice(members.indexOf(s.name),1);
        label.append(labelFor(s)+" · "+s.name);
      }
    }
    function submit(p:Point) {
      try {
        const result=createItem(doc,kind.value,side.value,name.value.trim(),p,members);
        send(result.changes,result.section);
      } catch(e) {notice.textContent=e.message;}
    }
    const place=unit||["PatrolZone","Zone","Symbol","Anchor"].includes(kind.value);
    button(fields,place?"Place on map":"Add "+kind.value,()=>place?mode(submit,"Click the map to place "+kind.value):submit(map.center),"add").className="primary";
    button(fields,"Cancel",()=>{mode();inspect();});
  }
  kind.onchange=side.onchange=update;update();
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
  const row=el("div",box,"","row");
  const coord=(label:string,value:string)=>input(el("label",row,label),value,label);
  const lat=coord("Latitude",format(loc.point.lat)),lon=coord("Longitude",format(loc.point.lon)),h=coord(/submarine/i.test(section)?"Depth":"Height",loc.point.height);
  const change=()=>{
    const p={lat:Number(lat.value),lon:Number(lon.value)};
    if(!lat.value.trim()||!lon.value.trim()||!valid(p))throw Error("Use latitude ±90 and longitude ±180.");
    return moved(s,origin,p,h.value.trim());
  };
  for(const i of [lat,lon,h]) {
    i.readOnly=locked;i.oninput=()=>{
      positionDraft=lat.value===format(loc.point.lat)&&lon.value===format(loc.point.lon)&&h.value===loc.point.height?undefined:change;
      showPending();
    };
    i.onkeydown=e=>{if(e.key==="Enter"&&positionDraft)panel.querySelector<HTMLButtonElement>(".pending button").click();};
  }
  if(locked)return;
  if(loc.legacy) {
    const change=conversions(doc).changes.find(c=>c.section===section);
    if(change)button(box,"Convert to GeoPosition",()=>send([change]),"replace").className="primary";
    else el("p",box,"Random spawn settings are present. Only the base position changes when moved. Check the spawn center and range under Properties.","warning");
  }
}
function routeForm(parent:HTMLElement,s:IniSection,key:string) {
  const value=get(s,key)??"",section=s.name;
  const list=el("details",parent);list.open=true;
  el("summary",list,key==="Waypoints"?"Waypoints":"Action route");
  const set=(value:string)=>send([{section,key,value:value||null}]);
  for(const {point,index} of route(value,origin)) {
    if(!point)continue;
    const row=el("div",list,"","row");
    const waypoint=button(row,(index+1)+"   "+geo(point),()=>{if(editing){if(unapplied())return;editing=false;inspect(true);}map.center=point;draw();},"location");
    hover.bind(waypoint,()=>detailView(waypointDetail(doc,s,key,index,infoFor(s))));
    if(!locked) {
      button(row,"Reposition",()=>mode(p=>set(editRoute(value,origin,p,index)),"Choose a new waypoint location"),"move",false);
      button(row,"Remove waypoint",()=>set(editRoute(value,origin,null,index)),"close",false);
    }
  }
  if(!locked) {
    button(list,"Waypoint",()=>mode(p=>set(editRoute(value,origin,p,undefined,placement(s,origin)?.point.height)),"Click to add a waypoint"),"add");
    if(value) button(list,/\|Loop$/i.test(value)?"Stop looping":"Loop",()=>set(/\|Loop$/i.test(value)?value.slice(0,-5):value+"|Loop"),"sync");
  }
}
const conditionTypes=["Time","OnMissionStart","UnitDestroyed","UnitsInTheArea","UnitDetected","UnitClassified","UnitDamageState","TriggerCompleted","VariableCheck","HasNoUnitsOfType","NoIncomingWeapons","UnitsAreOutOfAmmo","AircraftRecovered","Generic"];
function choices(s:IniSection,key:string,value:string) {
  if(symbolKind(s)) {
    if(/^kind$/i.test(key))return symbolKinds;
    if(/^side$/i.test(key))return iconSides;
    if(/^domain$/i.test(key))return domains;
    if(/^(border)?color$/i.test(key))return symbolColors;
    if(/^fillstyle$/i.test(key))return ["Fill","PlusPattern","Crosshatch","CrosshatchLeft","CrosshatchRight"];
  }
  if(/^type$/i.test(key)&&unitPattern.test(s.name))return unitChoices(unitPattern.exec(s.name)[2]);
  if(/^condition_.*type$/i.test(key))return conditionTypes;
  if(/^(true|false)$/i.test(value))return ["True","False"];
  if(/^side$|taskforce$|_victory$/i.test(key))return sides(doc);
  if(/^relations$/i.test(s.name))return ["Friendly","Hostile","Neutral"];
  if(/^(homebase|recoverypoint|spawnfrom|despawnat|action_units|.*_units)$/i.test(key))return units().map(s=>s.name);
  if(/^WindDirection$/i.test(key))return ["N","NE","E","SE","S","SW","W","NW"];
  if(/^Clouds$/i.test(key))return ["Clear","Scattered","Broken","Overcast"];
  if(/^CrewSkill$/i.test(key))return ["Green","Trained","Seasoned","Veterans","Ultra"];
  return [];
}

function unitActions(parent:HTMLElement,s:IniSection) {
  const tools=el("details",parent);el("summary",tools,"Unit actions");
  const disabled=/^true$/i.test(get(s,"Disabled"));
  button(tools,disabled?"Enable":"Disable",()=>send([{section:s.name,key:"Disabled",value:disabled?"False":"True"}]));
  const loc=placement(s,origin);
  if(loc && get(s,"Type"))button(tools,"Duplicate",()=>{
    const [,side,kind]=unitPattern.exec(s.name);
    mode(p=>{
      const canonical=kinds.find(k=>k.toLowerCase()===kind.toLowerCase());
      const result=createItem(doc,canonical,side,get(s,"Type"),p);
      const changes=result.changes.filter(c=>c.section==="Mission");
      for(const k of s.keys) {
        if(/^(GeoPosition|RelativePositionInNM|RelativePositionInKm|RandomSpawnCenter|Waypoints|TaskForceModeAnchor|TaskForceModePlaceholderUnit)$/i.test(k.name))continue;
        changes.push({section:result.section,key:k.name,value:k.value});
      }
      changes.push({section:result.section,key:"GeoPosition",value:geo(p)+","+loc.point.height});
      send(changes,result.section);
    },"Place a copy of this unit without its route or attachments");
  },"copy");
  const remove=button(tools,"Remove unit",()=>{
    if(remove.textContent!=="Confirm removal") {remove.textContent="Confirm removal";return;}
    if(unapplied())return;
    api.postMessage({type:"remove",version,section:s.name});
  },"trash");
}
function triggerForm(parent:HTMLElement,s:IniSection) {
  const box=el("details",parent);box.open=true;
  el("summary",box,"Conditions and actions");
  if(!get(s,"Condition_Type")) {
    const row=el("div",box,"","row"),op=select(row,["AND","OR","AND NOT"],"Combine");
    const type=select(row,conditionTypes,"Condition type");
    button(row,"Add condition",()=>send(addCondition(s,type.value,op.value,map.center)),"add",false);
  }
  const options=["Action_Units","Action_SetEnabledStatus","Action_UnitWaypoints","Action_EnableTriggers","Action_DisableTriggers",
    "Action_ObjectivesCompleted","Action_Victory","Action_EndMission",...sides(doc).map(side=>"Action_"+side+"_Message")];
  const row=el("div",box,"","row");
  const key=select(row,options.filter(k=>get(s,k)===undefined),"Action");
  button(row,"Add action",()=>{
    if(key.value)send([{section:s.name,key:key.value,value:/EndMission|SetEnabledStatus/.test(key.value)?"True":""}]);
  },"add",false);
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
  const section=selected,s=find(doc,section),scroll=panel.querySelector(".scroll")?.scrollTop;
  if(editing&&(!s||!items.some(m=>m.unit&&m.section===s)||!get(s,"Type")))editing=false;
  updateTools();if(!addPoint)mode();
  const preview=visualFor("inspector",s)??(s&&symbolPreview(s));
  panel.replaceChildren();if(!s)return;
  const heading=el("h3",panel,s.name);
  if(unitPattern.test(s.name)||symbolKind(s))unitHeading(s,heading);
  const pendingRow=el("div",panel,"","pending");
  pendingRow.hidden=true;
  button(pendingRow,"Apply changes",commit,"check").className="primary";
  button(pendingRow,"Discard",()=>{drafts.clear();positionDraft=undefined;notice.textContent="";inspect(true);},"discard");
  const box=el("div",panel,"","scroll form");
  const unit=unitPattern.test(section);
  if(/^Mission$/i.test(section))missionSummary(box);
  if(preview)(editing?viewport:box).append(preview);
  else viewport.querySelector(".unit-visual")?.remove();
  if(unit)positionForm(box,s);
  if(unit&&!locked)unitActions(box,s);
  if(!locked&&/^Trigger\d+$/i.test(section))triggerForm(box,s);
  if(unit || /^CivilianRoute/i.test(section))routeForm(box,s,"Waypoints");
  if(get(s,"Action_UnitWaypoints"))routeForm(box,s,"Action_UnitWaypoints");
  const set=(key:string,value:string)=>send([{section,key,value}]);
  const details=el("details",box);details.open=true;
  el("summary",details,"Properties");
  for(const k of s.keys) {
    if(unit&&placement(s,origin)&&(oldKey.test(k.name)||/^GeoPosition$/i.test(k.name)))continue;
    const label=el("div",details,"","property");
    const row=el("div",label,"","row"),caption=el("span",row,k.name);
    const help=fieldHelp[k.name.toLowerCase()];
    if(help && (unit||k.name.toLowerCase()!=="type")) {
      caption.className="explain";
      hover.bind(caption,()=>detailView({title:k.name,description:help,rows:[],note:s.name}));
    }
    const long=k.value.length>45||/Waypoints|Description|Message|_Formation\d+$/.test(k.name);
    const edit=long?el("textarea",label):input(label,"",k.name,choices(s,k.name,k.value));
    edit.value=k.value;edit.ariaLabel=k.name;edit.readOnly=locked;
    if(!locked) {
      const apply=pendingRow.querySelector("button");
      edit.oninput=()=>{
        if(edit.value===k.value)drafts.delete(k.name);else drafts.set(k.name,edit.value);
        showPending();
        preview?.dispatchEvent(new Event("paint-icon"));
        details.querySelector("summary").textContent=drafts.size?"Properties · "+drafts.size+" pending":"Properties";
      };
      edit.onkeydown=e=>{if(e.key==="Enter"&&(!long||e.ctrlKey)){e.preventDefault();apply.click();}};
      const del=button(row,"Remove "+k.name,()=>{
        if(del.textContent==="Remove?")set(k.name,null);
        else del.textContent="Remove?";
      },"trash",false);
    }
  }
  if(!locked) {
    const known=catalog.fields[sectionGroup(section)]??[];
    const extra=el("div",box,"","extra");el("strong",extra,"Add property");
    const key=input(extra,"","Property",known.filter(k=>get(s,k)===undefined));
    const value=input(extra,"","Value");
    button(extra,"Add property",()=>{
      if(get(s,key.value.trim())!==undefined) throw Error("This property is already listed.");
      set(key.value.trim(),value.value);
    },"add");
  }
  if(keep)box.scrollTop=scroll??0;
}
window.addEventListener("message",({data})=>{
  if(data.type==="terrain")return previews.terrain.receive(data.ticket,data.patch);
  if(data.type==="unitImage")return previews.receive(data);
  if(data.icons) {
    void map.icons.load(data.icons).then(()=>{
      if(doc)paintMap();
      for(const card of document.querySelectorAll(".symbol-preview"))card.dispatchEvent(new Event("paint-icon"));
    });
    return;
  }
  if(data.catalog) {
    const active=editing||panel.querySelector(".unit-visual");
    if(catalog.units.length)previews.reset();
    catalog=data.catalog;
    names=new Map(catalog.units.map(u=>[u.name.toLowerCase(),u]));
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
    if(!drafts.size&&!positionDraft&&!panel.contains(document.activeElement)&&panel.querySelector("details"))inspect(true);
    return;
  }
  if(data.error&&version===data.version&&(drafts.size||positionDraft)) {
    pending=false;notice.textContent=data.error;return;
  }
  const stale=!pending&&(drafts.size||positionDraft);
  drafts.clear();positionDraft=undefined;
  const initial=!doc,retain=!initial&&(!data.focus||selected===data.focus);
  pending=false;version=data.version;doc=parse(data.text);origin=mapCenter(doc);drag=undefined;
  if(initial&&saved) {
    selected=saved.selected;group.value=saved.filter;search.value=saved.query;
    layers.forEach((layer,i)=>layer.checked=saved.layers[i]??true);
  }
  bounds=scenarioBounds(doc);
  const mission=find(doc,"Mission");
  locked=data.locked||!!doc.modifiers.length||!mission;
  title.textContent=get(find(doc,"Language_en"),"Name")||"Scenario";
  notice.textContent=data.error||(!mission?"No [Mission] section. Open a scenario INI.":doc.modifiers.length?"INI directives present. Use source to edit.":"");
  if(stale) notice.textContent="The source changed. Review current values before editing again.";
  const {changes,skipped}=conversions(doc);
  add.disabled=save.disabled=locked;
  convert.hidden=locked||!changes.length;
  convert.lastChild.textContent="Convert "+changes.length+" positions";
  convert.title="Convert all resolvable legacy unit positions to GeoPosition";
  review=new Set(skipped);
  badge.hidden=!locked&&!skipped.length;badge.disabled=locked;
  badge.lastChild.textContent=locked?"Read only":skipped.length+" to review";
  badge.title=locked?"Edit a local copy to make changes":"Show units that need manual review";
  if(group.value==="Legacy positions"&&!changes.length&&!skipped.length || group.value==="Needs review"&&!skipped.length)group.value="Units";
  selected=find(doc,data.focus||selected)?.name??mission?.name??doc.sections[0]?.name;
  items=marks(doc,origin,labelFor);
  if(initial&&saved) {map.center=saved.center;map.zoom=map.limitZoom(saved.zoom);}
  else if(initial)map.fit(items.filter(m=>m.unit),origin);
  if(editing) {
    const mark=items.find(m=>m.unit&&m.section.name===selected);
    if(mark)map.center={lat:mark.lat,lon:mark.lon};
  }
  mode();outline();inspect(retain);draw();
});
api.postMessage({type:"ready"});
