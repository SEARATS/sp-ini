import {type Rules,meshRoles,baseMesh,meshDetail,compare,title,shuffleRank,matchesRule,compareParts,filterParts,stackCards,cardPage,gridCapacity,stockCardKey} from "./kitbash-results";
import {drawCardPreview,type CardBlur} from "./preview-blur";
import {ThumbnailQueue} from "./thumbnail-queue";
import {meshStacks} from "./kitbash-stacks";
import type {ThumbnailUpdate} from "./thumbnail-progress";
import {assemblyMembers,meshAssembly,trackedAssemblies,assemblyMetadata,matchesTags} from "./kitbash-assemblies";
import {meshPartTags,meshCategories} from "./kitbash-category";
import {geometryTags,shapeDistance} from "./kitbash-profile";
import {inventoryParts,libraryParts} from "./kitbash-inventory";
import "./kitbash-viewer.css";
import {KitStage,type KitAngle} from "./kitbash-stage";
import type {KitPart} from "./kitbash-library";
import type {KitAsset} from "./kitbash-assets";
import type {EntityScene} from "./entity-model";
import {kitMaterialKey,usesAirbaseRadarAtlas} from "./kitbash-material-key";

declare function acquireVsCodeApi():{postMessage:(msg:unknown)=>void;getState:()=>Partial<State>;setState:(state:State)=>void};
const collections={
  hulls:{label:"Hulls",family:"Vessels"},aircraft:{label:"Aircraft",family:"Aircraft"},
  munitions:{label:"Munitions",family:"Ammunition"},ground:{label:"Ground vehicles",family:"Land units"},statics:{label:"Statics",family:"Land units"}
};
type Tab=keyof typeof collections|"assemblies"|"parts"|"kit";
const collection=()=>collections[state.tab as keyof typeof collections];
const tabLabel=()=>collection()?.label ?? (state.tab==="kit"?"My kit":state.tab==="assemblies"?"Subassemblies":"Submeshes");
function inCollection(p:KitPart) {
  return p.role==="Body" && p.family===collection()?.family && (state.tab!=="ground" || p.groundVehicle) && (state.tab!=="statics" || !p.groundVehicle);
}
type Facet="assemblyType"|"memberTypes"|"donorTypes"|"category"|"sources"|"classes"|"nations"|"meshDetail"|"meshRole"|"systemTags"|"shapeTags";
const emptyRules=():Rules=>({include:[],exclude:[]});
type State={assemblyType:Rules;memberTypes:Rules;stackNear?:boolean;categoryDefaultsApplied?:boolean|2;category:Rules;vanillaOnly:boolean;sources:Rules;classes:Rules;meshDetail:Rules;meshRole:Rules;systemTags:Rules;shapeTags:Rules;advanced:boolean;include:string[];exclude:string[];tab:Tab;query:string;donorTypes:Rules;reference:string;page:number;seed:number;descending:boolean;order:string};
type Reply=KitAsset & {scene?:EntityScene;appearances?:{id:string;label:string}[];appearance?:string;overrides?:Record<string,{texture:string;opaque:boolean}>};
const api=acquireVsCodeApi(),app=document.querySelector<HTMLElement>("#app");
const {source,hullClass,family,hideLod1,hideLod2,...previous}=api.getState() as Partial<State> & {family?:string;source?:string;hullClass?:string;hideLod1?:boolean;hideLod2?:boolean} || {};
const legacyLods=[hideLod1 && "LOD1",hideLod2 && "LOD2"].filter(Boolean);
if (previous.category) for (const mode of ["include","exclude"] as const) {
  previous.category[mode]=previous.category[mode].flatMap(tag=>tag==="Buildings" ? ["Terrain buildings","Static installations"] : [tag]);
}
const state:State={assemblyType:emptyRules(),memberTypes:emptyRules(),stackNear:true,category:emptyRules(),vanillaOnly:true,shapeTags:emptyRules(),systemTags:emptyRules(),meshRole:{include:[meshRoles[0]],exclude:[]},meshDetail:legacyLods.length ? {include:[],exclude:legacyLods} : {include:[baseMesh],exclude:[]},advanced:false,include:[],exclude:[],tab:"hulls",query:"",sources:{include:source?[source]:[],exclude:[]},classes:{include:hullClass?[hullClass]:[],exclude:[]},donorTypes:{include:family?[family]:[],exclude:[]},reference:"",page:0,seed:crypto.getRandomValues(new Uint32Array(1))[0],order:"name",descending:["size","count"].includes(previous?.order),...previous};
if (!state.categoryDefaultsApplied) {
  if (!state.category.include.length && !state.category.exclude.length) state.category.exclude=["Countries","VFX"];
}
if (state.categoryDefaultsApplied!==2) {
  if (!state.category.include.includes("Collider") && !state.category.exclude.includes("Collider")) state.category.exclude.push("Collider");
  state.categoryDefaultsApplied=2;
}
if (String(state.tab)==="airfields") state.tab="statics";
if (state.order==="small") state.order="size";
if (state.order==="few") state.order="count";
const persist=()=>api.setState(state);
const esc=(value:unknown)=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
const icon=(name:string)=>'<i aria-hidden="true" class="codicon codicon-'+name+'"></i>';
const format=new Intl.NumberFormat(),num=(n:number)=>format.format(n);
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const btn=(action:string,label:string,glyph:string,cls="",extra="")=>'<button type="button" data-act="'+action+'" class="'+cls+'" '+extra+'>'+icon(glyph)+esc(label)+'</button>';
const tool=(action:string,label:string,glyph:string)=>'<button type="button" data-act="'+action+'" class="icon-btn" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+icon(glyph)+'</button>';
import type {AssemblyHit} from "./kit-assembly-search";
import {meshFilter} from "./kit-search";
let pins:AssemblyHit[]=[];
let entries:KitPart[]=[],saved=new Set<string>(),loaded=false,stockOnly=false;

let indexLabel="Indexing game files…";
let snapshot:"library"|"inventory"|undefined;
let cardHashes=new Map<string,CardBlur>();
// Only the inventory is stale when refreshing raw meshes. Unit tabs can
// start exact loads as soon as the live INI catalog arrives.
function cached() {return snapshot==="library" || snapshot==="inventory" && !collection();}
const bakedCards=new Map<string,CardBlur>();
function placeholder(img:HTMLImageElement) {
  if (img.src || img.parentElement.querySelector(".card-preview")) return;
  const id=img.dataset.thumb,assembly=id.startsWith("assembly:");
  const part=byId.get(assembly?id.slice(9):id);
  const hash=cardHashes.get(id) ?? (part && bakedCards.get(stockCardKey(part,assembly)));
  if (hash) showCachedCard(img,hash);
}
function showCachedCard(img:HTMLImageElement,card:CardBlur) {
  try {
    const canvas=document.createElement("canvas");
    drawCardPreview(canvas,card);
    canvas.className="card-preview";
    img.before(canvas);
  } catch { /* The live image replaces missing or invalid hashes. */ }
}
let inventoryProgress:number|undefined;
function ring(label:string,fraction?:number) {
  const percent=Number.isFinite(fraction)?Math.floor(Math.max(0,Math.min(1,fraction))*100):undefined;
  return '<span class="load-ring" role="progressbar" aria-label="'+esc(label)+'" '+
    (percent==null?'':'aria-valuenow="'+percent+'" style="--progress:'+percent+'%"')+'></span>';
}
function inventoryStatus() {
  if (inventory==="error") return " · Model inventory unavailable";
  if (inventory!=="loading") return "";
  if (inventoryProgress===1) return " · "+ring("Indexing remaining models")+" Indexing remaining models…";
  const percent=inventoryProgress==null?"":' '+Math.floor(inventoryProgress*100)+'%';
  return " · "+ring("Reading model contents",inventoryProgress)+" Reading model contents…"+percent;
}
let inventory:"idle"|"loading"|"ready"|"error"="idle";
let inventoryRedraw:number;
let byId=new Map<string,KitPart>(),donors=new Map<string,KitPart[]>();
let detail:KitPart,selected:KitPart,assembly=false,searchPart="",solo=false,wire=false,textured=false;
let memberRows:{node:string;owner:KitPart;part:KitPart}[]=[],selectedNode="";
let tracked=false;
const nodeFor=(p:KitPart)=>tracked?p.id:assembly?p.section.toLowerCase():"mesh";
let stage:KitStage,assemblyLoaded=false,epoch=0,ticket=0,noticeTimer:number;
const pending=new Map<number,{resolve:(r:Reply)=>void;owner:number;id:string}>();
const queue=new ThumbnailQueue(fetchThumbnail,thumbResult,id=>estimates.delete(id),pump);
const {images:thumbs,painted:paintedThumbs,failures:thumbFailures}=queue;
let observer:IntersectionObserver;
function notify(text:string) {
  const n=$("notice");n.textContent=text;n.classList.add("show");
  clearTimeout(noticeTimer);noticeTimer=window.setTimeout(()=>n.classList.remove("show"),2500);
}
// Retain the last assembly while the user browses its individual parts.
let lastAssembly:{id:string;scene:EntityScene};
function fetchAsset(id:string,kind:string,owner:number,params:object={},cacheId=id) {
  const key=++ticket;
  const result=new Promise<Reply>(resolve=>pending.set(key,{resolve,owner,id:cacheId}));
  api.postMessage({type:"asset",id,kind,ticket:key,...params});return result;
}
function cancelOldThumbnails(keep:Set<string>) {
  for (const [key,job] of pending) {
    if (job.owner!==0 || keep.has(job.id)) continue;
    if (!thumbs.has(job.id)) estimates.delete(job.id);
    pending.delete(key);api.postMessage({type:"cancel",ticket:key});job.resolve(undefined);
  }
}
function cancelDetail() {
  for (const [key,p] of pending) if (p.owner>0) {
    api.postMessage({type:"cancel",ticket:key});pending.delete(key);p.resolve({});
  }
  epoch++;stage?.dispose();stage=undefined;
}
const thumbBar='<span class="thumb-bar" role="progressbar" aria-label="Loading model">'+
  '<span class="load-ring" aria-hidden="true"></span><span class="load-label">Model</span></span>';
const estimates=new Map<string,ThumbnailUpdate>();
function showEstimate(bar:HTMLElement,update:ThumbnailUpdate) {
  const percent=Math.floor(update.fraction*100);
  const label=update.stage==="Rendering"?"Rendering thumbnail":update.stage+" "+update.done+"/"+update.total;
  const phase=update.stage==="Materials" ? "Textures" : update.stage==="Geometry" ? "Model" : "Rendering";
  bar.querySelector(".load-label").textContent=phase+(update.total>1?" "+update.done+"/"+update.total:"");
  bar.style.setProperty("--loaded",String(update.fraction));
  bar.setAttribute("aria-valuenow",String(percent));
  bar.setAttribute("aria-label",label);
  bar.setAttribute("aria-valuetext",label+", estimated "+percent+"%");
}
function thumbnailProgress(ticket:number,update:ThumbnailUpdate) {
  const job=pending.get(ticket);
  if (!job || job.owner!==0) return;
  const id=job.id;
  // Re-estimating the material cost after decoding geometry must never
  // move a visible bar backwards, even when the card is redrawn.
  const fraction=Math.max(estimates.get(id)?.fraction??0,update.fraction);
  const preview=update.preview ?? estimates.get(id)?.preview;
  const value={stage:update.stage,done:update.done,total:update.total,fraction,preview};
  if (update.preview && !thumbs.has(id)) {
    for (const img of app.querySelectorAll<HTMLImageElement>('img[data-thumb="'+id+'"]')) setCardImage(img,update.preview);
  }
  estimates.set(id,value);
  const draw=()=>{
    for (const bar of app.querySelectorAll<HTMLElement>('img[data-thumb="'+id+'"] ~ .thumb-bar')) showEstimate(bar,value);
  };
  draw();
  // Interpolate only within the current work item. Wait for confirmation
  // before crossing its boundary, even when a read outlasts the average.
  if (update.unitMs>=100 && update.unitFraction>0) {
    const start=performance.now();
    const tick=()=>{
      if (estimates.get(id)!==value || !pending.has(ticket)) return;
      const t=(performance.now()-start)/update.unitMs;
      value.fraction=Math.max(fraction,update.fraction+update.unitFraction*.9*(1-Math.exp(-t)));
      draw();
      if (t<4) window.setTimeout(tick,100);
    };
    window.setTimeout(tick,100);
  }
}
function fetchThumbnail(key:string,paint:boolean) {
  const assembly=key.startsWith("assembly:");
  const kind=assembly ? (paint?"subassemblyThumbnail":"subassemblyGeometryThumbnail") : (paint?"texturedThumbnail":"thumbnail");
  return fetchAsset(assembly?key.slice(9):key,kind,0,{},key);
}
function setCardImage(img:HTMLImageElement,image:string) {
  const plate=img.parentElement,preview=plate.querySelector(".card-preview");
  if (preview) img.addEventListener("load",()=>preview.remove(),{once:true});
  img.src=image;
  plate.classList.add("ready");
}
function showThumbnail(img:HTMLImageElement,id:string,image?:string) {
  const plate=img.parentElement,bar=plate.querySelector<HTMLElement>(".thumb-bar");
  plate.classList.toggle("unavailable",!image);
  if (!image) {
    plate.querySelector(".card-preview")?.remove();
    plate.classList.remove("ready");
  } else {
    setCardImage(img,image);
    img.dataset.textured=String(paintedThumbs.get(id)===true);
  }
  const error=queue.paintErrors.get(id);
  if (error && bar) {
    bar.setAttribute("role","status");
    bar.setAttribute("aria-label","Textures unavailable");
    bar.title=error+" · Refresh library to retry";
    bar.removeAttribute("aria-valuenow");
    bar.removeAttribute("aria-valuetext");
    bar.style.removeProperty("--loaded");
    bar.querySelector(".load-ring")?.remove();
    bar.querySelector(".load-label").textContent="Textures unavailable";
  } else if (!image || paintedThumbs.has(id)) bar?.remove();
  else if (bar) {
    const previous=estimates.get(id);
    if (previous) showEstimate(bar,previous);
    if (queue.painting!==id) {
      bar.querySelector(".load-label").textContent="Textures";
      bar.setAttribute("aria-label","Loading textures");
      bar.removeAttribute("aria-valuetext");
    }
  }
}
function thumbResult(id:string,image?:string) {
  if (!image || paintedThumbs.has(id)) estimates.delete(id);
  const elements=app.querySelectorAll<HTMLImageElement>('img[data-thumb="'+id+'"]');
  for (const img of elements) {
    showThumbnail(img,id,image);
  }
}
let pageIds:string[]=[],nextIds:string[]=[];
const onScreen=new Set<string>();
function pump() {
  if (cached() || detail || document.hidden || !observer) return;
  const defer=(!collection() || needsMetrics()) && inventory==="loading" || $("measure-progress");
  queue.pump(pageIds.filter(id=>onScreen.has(id)),pageIds,defer?[]:nextIds);
}
document.addEventListener("visibilitychange",()=>{if (!document.hidden) pump();});
function stopThumbnails() {
  observer?.disconnect();observer=undefined;
  onScreen.clear();pageIds=[];nextIds=[];cancelOldThumbnails(new Set());
}
function observeThumbs(next:string[]) {
  observeGrid();
  observer?.disconnect();onScreen.clear();
  const images=Array.from(app.querySelectorAll<HTMLImageElement>("img[data-thumb]"));
  for (const node of app.querySelectorAll<HTMLElement>(".cards,.library-title .actions,.unavailable-kit")) node.inert=cached();
  pageIds=images.map(img=>img.dataset.thumb);
  nextIds=next;
  cancelOldThumbnails(new Set([...pageIds,...nextIds]));
  observer=new IntersectionObserver((changes,source)=>{
    if (source!==observer) return;
    for (const change of changes) {
      const id=(change.target as HTMLImageElement).dataset.thumb;
      if (change.isIntersecting) onScreen.add(id);else onScreen.delete(id);
    }
    pump();
  },{rootMargin:"80px"});
  for (const img of images) {
    const id=img.dataset.thumb;
    if (thumbs.has(id) || thumbFailures.has(id)) showThumbnail(img,id,thumbs.get(id));
    else if (estimates.has(id)) {
      const estimate=estimates.get(id);
      if (estimate.preview) setCardImage(img,estimate.preview);
      showEstimate(img.parentElement.querySelector(".thumb-bar"),estimate);
    }
    if (!thumbFailures.has(id)) placeholder(img);
    observer.observe(img);
  }
}
function header() {
  gridSize.disconnect();
  app.innerHTML='<header class="mast">'+
    '<nav aria-label="Library views">'+[["hulls","Hulls"],["aircraft","Aircraft"],["munitions","Munitions"],["ground","Ground vehicles"],["statics","Statics"],["parts","Submeshes"],["assemblies","Subassemblies"],["kit","My kit"]].map(([id,label])=>
      '<button data-act="tab" data-tab="'+id+'" aria-current="'+(state.tab===id ? "page":"false")+'">'+label+(id==="kit" ? '<b id="kit-count">'+num(saved.size+pins.length)+'</b>' : "")+'</button>').join("")+
    '</nav>'+tool("reload","Refresh library","refresh")+'</header><section id="workspace"></section>';
  app.querySelector('nav [aria-current="page"]')?.scrollIntoView({inline:"nearest",block:"nearest"});
}
let similar:KitPart,matchSubsystem=false;
let previousSearch:Pick<State,"query"|"tab"|"page"|"systemTags">;
function findSimilar(part:KitPart) {
  if (!part?.profile) return;
  if (!similar) previousSearch={query:state.query,tab:state.tab,page:state.page,systemTags:state.systemTags};
  similar=part;matchSubsystem=false;state.systemTags=emptyRules();state.query="";state.page=0;state.tab="parts";library();
}
let sortedKey="",sortedParts:KitPart[]=[];
let searchFields=new WeakMap<KitPart,string>();
let sourcePool:{sorted:KitPart[];key:string;pool:KitPart[];total:number};
function filtered() {
  const key=JSON.stringify([state.tab,state.order,state.descending,state.seed]);
  if (key!==sortedKey) {
    sortedParts=entries.filter(p=>state.tab==="kit" ? saved.has(p.id) : collection() ? inCollection(p) : p.role==="Submodel");
    sortedParts.sort((a,b)=>compareParts(a,b,state));
    sortedKey=key;
  }
  const tokens=state.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const sourceKey=JSON.stringify([state.vanillaOnly,state.sources,state.stackNear]);
  if (sourcePool?.sorted!==sortedParts || sourcePool.key!==sourceKey) {
    const pool=sortedParts.filter(p=>state.vanillaOnly ? p.source==="Vanilla" : matchesRule(state.sources,p.source));
    sourcePool={sorted:sortedParts,key:sourceKey,pool,total:state.tab==="parts"?meshStacks(pool,!!state.stackNear).length:pool.length};
  }
  const parts=filterParts(sourcePool.pool,state,!!collection(),tokens,searchFields);
  return {parts,sourceTotal:sourcePool.total};
}
const orders={name:"Name",size:"Size",count:"Parts",random:"Random"};
function sortControls(options:Record<string,string>) {
  return '<span class="sort-controls"><select id="order" aria-label="Sort models">'+Object.entries(options).map(([id,label])=>'<option value="'+id+'" '+(state.order===id?"selected":"")+'>'+label+'</option>').join("")+'</select>'+directionButton()+'</span>';
}
const duplicateText=(count:number)=>num(count)+" near duplicate"+(count===1?"":"s");
function directionButton() {
  if (state.order==="random") return tool("shuffle","Shuffle again","refresh");
  return tool("direction",state.descending?"Descending. Switch to ascending":"Ascending. Switch to descending",
    state.descending?"arrow-down":"arrow-up");
}
function needsMetrics() {return ["size","count"].includes(state.order);}
function facetRules(facet:Facet):Rules {return facet==="nations" ? state : state[facet];}
const modes=["include","exclude"] as const;
function ruleName(facet:Facet,value:string) {
  if (facet!=="sources") return value;
  const workshop=/^Workshop (.+) \(\d+\)$/.exec(value);
  if (workshop) return workshop[1];
  return value.replace(/^(?:Installed mod|Local|User mod) /,"").replace(/([a-z])([A-Z])/g,"$1 $2");
}
function ruleChips(facet:Facet) {
  const rules=facetRules(facet);
  return modes.flatMap(mode=>rules[mode].map(value=>{
    const label=(mode==="include"?"Include ":"Exclude ")+value;
    return '<button data-act="removeRule" data-mode="'+mode+'" data-value="'+esc(value)+'" aria-label="Remove rule: '+esc(label)+'" title="Remove rule: '+esc(label)+'">'+esc(ruleName(facet,value))+icon("close")+'</button>';
  })).join("");
}
const facetChoices=new Map<Facet,string[]>();
function facetRows(facet:Facet) {
  const values=facetChoices.get(facet)??[];
  const rules=facetRules(facet);
  const choices=[...new Set([...values,...rules.include,...rules.exclude])].sort(compare);
  const rows=choices.map(value=>'<div class="nation-row" data-value="'+esc(value)+'"><span>'+esc(value)+'</span>'+
    modes.map(mode=>{
      const text=mode==="include"?"Include":"Exclude";
      return '<button data-act="'+mode+'" aria-label="'+text+' '+esc(value)+'" aria-pressed="'+rules[mode].includes(value)+'">'+text+'</button>';
    }).join("")+'</div>').join("");
  return rows;
}
function facetFilter(facet:Facet,label:string,values:string[]) {
  facetChoices.set(facet,values);
  const sources=facet==="sources", locked=sources && state.vanillaOnly;
  const toggle=sources ? '<label class="vanilla-switch"><input id="vanilla-only" type="checkbox" role="switch" '+(locked?'checked':'')+'> Vanilla only</label>' : "";
  return '<section class="rule-tile" data-facet="'+facet+'"><div class="rule-heading"><strong>'+esc(label)+'</strong><button data-act="addRule" aria-expanded="false" aria-controls="picker-'+facet+'" aria-label="Add rule for '+esc(label)+'" title="Add rule" '+(locked?"disabled":"")+'>'+icon("add")+'</button></div>'+
    toggle+'<div class="rule-chips">'+(locked?'':ruleChips(facet))+'</div><div hidden id="picker-'+facet+'" class="rule-picker"><input type="search" aria-label="Search '+esc(label)+'" placeholder="Search '+esc(label.toLowerCase())+'…"><div class="nation-list"></div></div></section>';
}
const assemblyFacets=["assemblyType","memberTypes","systemTags","shapeTags","donorTypes","classes","nations"] as const;
function indexAssemblies(parts:KitPart[]) {
  return trackedAssemblies(parts).map(group=>({...group,tags:assemblyMetadata(group)}));
}
let assemblyGroups:ReturnType<typeof indexAssemblies>=[],assemblyIndex:typeof assemblyGroups;
// Span just enough grid rows for each tile. Opening a picker leaves the
// adjacent columns free to take the next tiles in keyboard order.
const tileSizes=new ResizeObserver(entries=>requestAnimationFrame(()=>{
  for (const entry of entries) {
    const height=entry.borderBoxSize[0].blockSize;
    if (height) (entry.target as HTMLElement).style.gridRowEnd="span "+Math.ceil((height+12)/2);
  }
}));
function library() {
  if (stockOnly && !state.vanillaOnly) {
    loaded=false;persist();loading("Reading mod meshes…");
    api.postMessage({type:"ready",vanillaOnly:false});
    return;
  }
  cancelDetail();detail=selected=undefined;facetChoices.clear();header();
  const units=collection(),kit=state.tab==="kit";
  if (!cached() && (!units || needsMetrics()) && inventory==="idle") {inventory="loading";api.postMessage({type:"inventory"});}
  const sets=state.tab==="assemblies",stackable=sets || state.tab==="parts";
  assemblyGroups=sets ? (assemblyIndex??=indexAssemblies(entries)) : [];
  const pool=sets ? assemblyGroups.flatMap(g=>g.members.map(m=>m.part)) :
    entries.filter(p=>kit ? saved.has(p.id) : units ? inCollection(p) : p.role==="Submodel");
  const nations=[...new Set(pool.flatMap(p=>p.nations?.length?p.nations:["Unspecified"]))].sort(compare);
  const sources=[...new Set(pool.map(p=>p.source))].sort(),families=[...new Set(pool.map(p=>p.family))].sort();
  $("workspace").innerHTML='<div class="library-title"><div><h2>'+tabLabel()+(cached()?' <small class="count-summary">Cached · <span id="index-progress">'+indexLabel+'</span></small>':'')+'</h2></div>'+
    (kit ? !saved.size?"":'<div class="actions">'+btn("draftKit",pins.length?"Draft loose parts":"Open kit INI draft","new-file","primary")+btn("copyKit",pins.length?"Copy loose parts":"Copy sections","copy","secondary")+'</div>' : units?"":'<span class="count-summary">'+num(new Set(pool.map(p=>p.uri)).size)+' donors</span>')+'</div>'+
    '<div class="filters"><label class="search">'+icon("search")+'<input id="query" type="search" aria-label="Search library" placeholder="'+(sets?"Search subassemblies, members or tags…":units?"Search "+units.label.toLowerCase()+", donors or materials…":"Search meshes, donors or materials…")+'" value="'+esc(state.query)+'"><kbd>/</kbd></label>'+
    (stackable ? '<label><input id="stack-near" type="checkbox" '+(state.stackNear?"checked":"")+'> Stack near duplicates</label>' : "")+
    sortControls(stackable?{...orders,duplicates:"Near duplicates"}:orders)+
    '</div>'+(similar?'<div class="similar-bar">Similar to '+esc(title(similar))+' '+(similar.systemTags?.length?'<label><input id="match-system" type="checkbox" '+(matchSubsystem?'checked':'')+'> Match subsystem</label>':'')+btn("endSimilar","Clear similarity","close")+'</div>':'')+'<details id="advanced" '+(state.advanced?"open":"")+'><summary>'+icon("chevron-right")+'Advanced filters <span id="filter-count"></span></summary><div class="advanced-fields">'+
    facetFilter("sources","Sources",sources)+
    (stackable ? facetFilter("donorTypes","Donor types",families) : "")+
    (state.tab==="parts" ? '<fieldset class="source-rules"><legend>Model filters</legend>'+
    '<select id="reference" aria-label="Filter by mesh origin"><option value="">All references</option><option value="ini" '+(state.reference==="ini"?"selected":"")+'>INI sections</option><option value="model" '+(state.reference==="model"?"selected":"")+'>Model-only meshes</option></select></fieldset>' : "")+
    (units || sets ? facetFilter("classes",state.tab==="hulls"?"Vessel classes":"Classes",pool.map(p=>p.hullClass || "Unspecified")) : "")+
    (sets ? facetFilter("assemblyType","Assembly type",assemblyGroups.flatMap(g=>g.tags.assemblyType))+
      facetFilter("memberTypes","Part type",assemblyGroups.flatMap(g=>g.tags.memberTypes)) :
      !units ? facetFilter("category","Part type",[...meshCategories]) : "")+
    (!units ? facetFilter("shapeTags","Geometry",sets?assemblyGroups.flatMap(g=>g.tags.shapeTags):geometryTags) : "")+
    (!units ? facetFilter("systemTags","Subsystem",pool.flatMap(p=>p.systemTags ?? [])) : "")+
    (!units && !sets ? facetFilter("meshRole","Mesh role",[...meshRoles]) : "")+
    (!units && !sets ? facetFilter("meshDetail","Mesh detail",[baseMesh,...new Set(pool.map(p=>meshDetail(p.mesh)))]) : "")+
    facetFilter("nations","Nations",nations)+'</div>'+btn("clearAdvanced","Clear filters","clear-all")+'</details><div id="results"></div>';
  tileSizes.disconnect();
  for (const tile of $("advanced").querySelectorAll(".advanced-fields > *")) tileSizes.observe(tile);
  $<HTMLDetailsElement>("advanced").ontoggle=e=>{state.advanced=(e.currentTarget as HTMLDetailsElement).open;persist();};
  if (similar) {
    $<HTMLSelectElement>("order").disabled=true;
    $("order").closest<HTMLElement>(".sort-controls").hidden=true;
  }
  drawCards();persist();
}
const expandedStacks=new Set<string>();
let pageSize=24;
// Measure a collapsed card in the real grid. Extra controls and expanded
// references can make individual rows taller and must not change pagination.
// Redrawing replaces the observed grid. Defer it to the next frame so it
// cannot recursively trigger another layout during ResizeObserver delivery.
const gridSize=new ResizeObserver(()=>requestAnimationFrame(resizePage));
function resizePage() {
  const workspace=$("workspace");
  const grid=workspace?.querySelector<HTMLElement>(".cards");
  const card=grid?.querySelector<HTMLElement>(".card");
  if (!card || !workspace.clientHeight || !grid.clientWidth) return;
  const style=getComputedStyle(grid);
  const columns=style.gridTemplateColumns.split(" ").length;
  const height=card.querySelector(".plate").getBoundingClientRect().height+
    card.querySelector(".card-text").getBoundingClientRect().height+2;
  const next=gridCapacity(columns,workspace.clientHeight,height,parseFloat(style.rowGap));
  if (next===pageSize) return;
  // Keep the previous first result on screen when resizing or zooming.
  state.page=Math.floor(state.page*pageSize/next);
  pageSize=next;
  if (starter) drawStarter();
  else drawCards();
}

function observeGrid() {
  gridSize.disconnect();
  const workspace=$("workspace");
  const grid=workspace.querySelector(".cards");
  if (!grid) return;
  gridSize.observe(workspace);
  gridSize.observe(grid);
}
// Portable first-run cards have no file locations or actionable references.
let starter:import("./stock-index").StarterLists;
function drawStarter() {
  const rows=state.tab==="kit" ? [] : starter[state.tab];
  const {visible,page,pages}=cardPage(rows,state.page,pageSize);
  state.page=page;
  header();
  $("workspace").innerHTML='<div class="library-title"><h2>'+tabLabel()+'</h2></div>'+
    '<div class="result-bar"><span>'+ring("Indexing")+' <span id="index-progress">'+indexLabel+'</span> · Vanilla previews</span>'+pageControls(pages)+'</div>'+
    '<div class="cards">'+visible.map(([name,caption])=>'<article class="card"><div class="plate"><img alt=""></div>'+
      '<div class="card-text"><strong>'+esc(name)+'</strong><span>'+esc(caption)+'</span></div></article>').join("")+'</div>';
  observeGrid();
  $("workspace").querySelectorAll<HTMLImageElement>(".plate img").forEach((img,i)=>{
    if (visible[i][2]) showCachedCard(img,visible[i][2]);
  });
}
function pageControls(pages:number) {
  return '<div class="pages"><button data-act="prev" aria-label="Previous page" '+(!state.page?"disabled":"")+'>'+icon("chevron-left")+'</button><span>'+num(state.page+1)+' / '+num(pages)+'</span><button data-act="next" aria-label="Next page" '+(state.page+1===pages?"disabled":"")+'>'+icon("chevron-right")+'</button></div>';
}
// Stock assemblies carry precomputed bounds. Measure edited and modded
// assemblies from their placed vertices only when size sorting needs them.
const unavailableBounds=new Set<string>();
let measureRun=0;
async function measureAssemblies(groups:typeof assemblyGroups,run:number) {
  for (const [i,group] of groups.entries()) {
    const part=group.members[0].part;
    const data=await fetchAsset(part.id,"assemblyBounds",epoch);
    if (run!==measureRun || detail) return;
    if (data?.dimensions) part.assemblyDimensions=data.dimensions;
    else unavailableBounds.add(part.id);
    const status=$("measure-progress");
    if (i%12===11 && i+1<groups.length) {drawCards();return;}
    if (status) status.innerHTML=ring("Measuring assemblies",(i+1)/groups.length)+" Measuring assemblies "+(i+1)+"/"+groups.length;
  }
  if (run===measureRun) drawCards();
}
function drawCards() {
  const run=++measureRun;
  const count=$("advanced").querySelectorAll(".rule-chips button").length+Number(state.vanillaOnly)+Number(!!state.reference);
  $("filter-count").textContent=count?"("+count+")":"";

  if (state.tab==="assemblies") {
    const terms=state.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const pool=assemblyGroups.filter(g=>state.vanillaOnly ? g.source==="Vanilla" : matchesRule(state.sources,g.source));
    // Stock prefab copies may have no INI of their own. Share localized labels only
    // within the selected stock pool, keeping donor and section searches specific.
    const aliases=new Map<string,Set<string>>();
    if (terms.length) for (const g of pool) {
      if (!g.stack || g.source!=="Vanilla") continue;
      if (!aliases.has(g.stack)) aliases.set(g.stack,new Set());
      for (const {part} of g.members) for (const name of part.localizedNames??[]) aliases.get(g.stack).add(name);
    }
    const groups=pool.filter(g=>{
      if (!assemblyFacets.every(f=>matchesTags(g.tags[f],facetRules(f)))) return false;
      if (!terms.length) return true;
      const text=[g.name,g.root,g.source,...assemblyFacets.flatMap(f=>g.tags[f]),...(g.source==="Vanilla"?aliases.get(g.stack)??[]:[]),...g.members.flatMap(({label,part:p})=>[label,p.mesh,p.material,p.donor,p.hullName,p.section,
        ...(p.systemLabels??[]),...(p.localizedNames??[])])].join(" ").toLowerCase();
      return terms.every(t=>text.includes(t));
    });
    const missing=state.order==="size" && inventory!=="loading" ? groups.filter(g=>{
      const p=g.members[0].part;
      return !p.assemblyDimensions && !unavailableBounds.has(p.id);
    }) : [];
    if (!cached() && missing.length) void measureAssemblies(missing,run);
    const totals=new Map<string,number>();
    const cardKey=(g:typeof groups[number])=>state.stackNear && g.stack ? g.stack : g.members[0].part.id;
    const cards=new Map<string,typeof groups>();
    for (const g of groups) {
      if (g.stack) totals.set(g.stack,(totals.get(g.stack)??0)+1);
      const key=cardKey(g);
      if (!cards.has(key)) cards.set(key,[]);
      cards.get(key).push(g);
    }
    const duplicateCount=(g:typeof groups[number])=>(totals.get(g.stack)??1)-1;
    const metric=(g:typeof groups[number])=>{
      if (state.order==="duplicates") return duplicateCount(g);
      if (state.order==="count") return g.members.length;
      const dims=g.members[0].part.assemblyDimensions;
      return dims && Math.max(...dims);
    };
    const sorted=[...cards.values()].sort(([a],[b])=>{
      const tie=compare(a.name,b.name) || compare(a.root,b.root);
      if (state.order==="random") return shuffleRank(a.members[0].part.id,state.seed)-shuffleRank(b.members[0].part.id,state.seed) || tie;
      const x=metric(a),y=metric(b);
      if (state.order==="size" && (x==null || y==null)) return Number(x==null)-Number(y==null) || tie;
      const diff=state.order==="name"?compare(a.name,b.name):x-y;
      return (state.descending?-diff:diff) || tie;
    });
    const {pages,page,visible,next}=cardPage(sorted,state.page,pageSize);
    state.page=page;
    const pagination=pageControls(pages),total=new Set(pool.map(cardKey)).size;
    const assemblyCard=(g:typeof groups[number],footer="")=>{
        const dims=g.members[0].part.assemblyDimensions;
        const metric=state.order==="duplicates"?duplicateText(duplicateCount(g)):state.order==="size"?
          (dims?dims.map(d=>num(d)).join(" × ")+" model units":inventory==="loading" || missing.length?"Measuring…":"Size unavailable"):num(g.members.length)+" parts";
        const labels=[...g.tags.memberTypes,...g.tags.systemTags].join(" · ");
        return '<article class="card assembly-card"><button type="button" class="card-main" data-act="openAssembly" data-id="'+esc(g.members[0].part.id)+'"><div class="plate assembly-plate"><img alt="Assembled '+esc(g.name)+'" data-assembly-preview="'+esc(g.members[0].part.id)+'" data-thumb="assembly:'+esc(g.members[0].part.id)+'">'+thumbBar+'<span class="plate-fallback">Preview unavailable</span></div><div class="card-text"><strong>'+esc(g.name)+'</strong><span>'+esc(g.root)+' · '+esc(g.source)+'</span><span>'+metric+(labels?' · <span title="'+esc(labels)+'">'+esc(labels)+'</span>':"")+'</span></div></button>'+
        '<div class="assembly-actions">'+(g.members.length>3?'<details class="member-list"><summary>'+icon("chevron-right")+num(g.members.length)+' parts</summary>':'<div class="member-list">')+
        g.members.map(m=>btn("inspect",m.label,"go-to-file","member-link",'data-id="'+m.part.id+'" title="'+esc(m.label)+'"')).join("")+(g.members.length>3?'</details>':'</div>')+
        btn("copyAssembly","Copy assembly INI","copy","secondary",'data-id="'+g.members[0].part.id+'"')+'</div>'+
        footer+'</article>';
    };
    const stackCard=(instances:typeof groups,index:number)=>{
      const first=instances[0],id=first.members[0].part.id;
      if (instances.length===1) return assemblyCard(first);
      const expanded=expandedStacks.has(id);
      const toggle='<button type="button" class="stack-toggle" data-stack-index="'+index+'" aria-expanded="'+expanded+'">'+
        icon(expanded?"chevron-down":"chevron-right")+num(instances.length)+' assemblies'+(expanded?' · '+esc(first.name):'')+'</button>';
      if (!expanded) return assemblyCard(first,toggle);
      return '<section class="assembly-stack" aria-label="'+esc(first.name)+'">'+toggle+
        '<div class="cards">'+instances.map(g=>assemblyCard(g)).join("")+'</div></section>';
    };
    $("results").innerHTML='<div class="result-bar"><span>'+num(sorted.length)+' / '+num(total)+' subassemblies'+
      (sorted.length<groups.length?' · '+num(groups.length)+' instances':'')+
      (inventoryStatus() || (missing.length?' · <span id="measure-progress">'+ring("Measuring assemblies",0)+' Measuring '+num(missing.length)+' assemblies…</span>':""))+'</span>'+pagination+'</div>'+
      (groups.length ? '<div class="cards">'+visible.map(stackCard).join("")+'</div><div class="bottom-pages">'+pagination+'</div>' : inventory==="ready"?'<p>No matching subassemblies.</p>':'');
    const grid=$("results").querySelector<HTMLElement>(".cards");
    if (grid) grid.onclick=e=>{
      const toggle=(e.target as HTMLElement).closest<HTMLButtonElement>("button[data-stack-index]");
      if (!toggle) return;
      const index=Number(toggle.dataset.stackIndex),instances=visible[index];
      const id=instances[0].members[0].part.id;
      if (expandedStacks.has(id)) expandedStacks.delete(id);else expandedStacks.add(id);
      grid.children[index].outerHTML=stackCard(instances,index);
      observeThumbs(nextIds);
      const replacement=grid.children[index].querySelector<HTMLButtonElement>(".stack-toggle");
      replacement.focus({preventScroll:true});
      replacement.scrollIntoView({block:"nearest"});
    };
    observeThumbs(next.map(([g])=>"assembly:"+g.members[0].part.id));
    persist();return;
  }
  const {parts,sourceTotal}=filtered();
  let filteredParts=parts;
  if (similar) {
    const ranked=filteredParts.filter(p=>p.profile && p.profile.geometryId!==similar.profile.geometryId &&
      (!matchSubsystem || p.systemTags?.some(tag=>similar.systemTags?.includes(tag))))
      .map(p=>({part:p,score:shapeDistance(similar.profile.dimensions,p.profile.dimensions)}));
    ranked.sort((a,b)=>a.score-b.score);
    filteredParts=ranked.map(r=>r.part);
  }
  const {cards,groups,duplicateCounts}=stackCards(filteredParts,state);
  const {pages,page,visible:slice,next}=cardPage(cards,state.page,pageSize);
  state.page=page;persist();
  const showSource=filteredParts.some(p=>p.source!==filteredParts[0]?.source);
  const pagination=pageControls(pages);
  const missing=state.tab==="kit" ? [...saved].filter(id=>!byId.has(id)).length : 0;
  for (const b of $("workspace").querySelectorAll<HTMLButtonElement>('[data-act="copyKit"],[data-act="draftKit"]')) b.disabled=!saved.size || Boolean(missing);
  const match=meshFilter(state.query);
  const pinned=state.tab==="kit"?pins.filter(item=>match(item)).map(item=>{
    const id=item.id.slice("assembly:".length),attr='data-id="'+esc(id)+'"';
    const unavailable=byId.has(id)?"":" disabled";
    return '<div class="saved-assembly">'+btn("openAssembly",item.mesh,"layers","",attr+unavailable)+
      '<span>'+esc(item.donor)+' · '+num(item.count)+' parts'+(unavailable?' · unavailable':'')+'</span>'+
      btn("copyAssembly","Copy assembly INI","copy","secondary",attr+unavailable)+
      btn("pinAssembly","","close","",attr+' title="Remove assembly from kit" aria-label="Remove assembly from kit"')+'</div>';
  }).join(""):"";
  $("results").innerHTML=(pinned?'<h3>Saved assemblies</h3>'+pinned:"")+(pinned && !saved.size?"":'<div class="result-bar"><span>'+num(cards.length)+(state.tab==="parts"?' / '+num(sourceTotal):'')+' '+(collection()?.label.toLowerCase() ?? (state.tab==="parts"?"submeshes":pins.length?"loose parts":"saved parts"))+
    (!collection() || needsMetrics()?inventoryStatus():"")+'</span>'+pagination+'</div>'+
    (missing && inventory==="ready"?'<div class="unavailable-kit">'+num(missing)+' saved references unavailable. '+btn("forgetMissing","Remove unavailable references","close")+'</div>':"")+
    (slice.length ? '<div class="cards">'+slice.map(p=>{
      const hull=p.role==="Body",has=saved.has(p.id),subCount=(donors.get(p.uri)??[]).filter(x=>x.role==="Submodel").length;
      const metric=duplicateCounts.has(p.id)?duplicateText(duplicateCounts.get(p.id)):state.order==="size" ? (p.meshSize==null?"Size unavailable":num(p.meshSize)+" model units") :
        state.order==="count" ? (p.pickCount==null?"Count pending":num(p.pickCount)+" pickable "+(p.pickCount===1?"part":"parts")) : "";
      const subtitle=metric || (hull ? p.hullClass || p.donor : p.hullName || p.donor);
      const count=hull && !metric ? '<span class="mesh-count" title="'+num(subCount)+' submeshes">'+icon("layers")+'<span aria-hidden="true">'+num(subCount)+'</span><span class="sr-only">'+num(subCount)+' submeshes</span></span>' : "";
      const context=p.profile && !collection()?' data-vscode-context="'+esc(JSON.stringify({kitbashSimilarId:p.id}))+'"':"";
      return '<article class="card"'+context+'><button class="card-main" data-act="inspect" data-id="'+p.id+'"><div class="plate">'+
        '<img alt="" data-thumb="'+p.id+'">'+thumbBar+'<span class="plate-fallback">'+icon("symbol-misc")+'<small>Preview unavailable</small></span></div>'+
        '<div class="card-text"><strong title="'+esc(title(p)+" · "+p.donor)+'">'+esc(title(p))+'</strong>'+
        '<div class="card-meta"><span>'+esc(subtitle)+(showSource?' &middot; '+esc(p.source):'')+'</span>'+count+'</div></div></button>'+
        '<button class="pin" data-act="save" data-id="'+p.id+'" aria-pressed="'+has+'" aria-label="'+(has?"Remove from":"Add to")+' kit" title="'+(has?"Remove from":"Add to")+' kit">'+icon(has?"check":"add")+'</button>'+variants(p)+'</article>';
    }).join("")+'</div><div class="bottom-pages">'+pagination+'</div>' :
    pinned?"":'<div class="empty">'+icon(state.tab==="kit"?"archive":"search")+'<h3>'+(state.tab==="kit" && !saved.size?"Your kit is empty":entries.length?"No matching meshes":"No indexed meshes")+'</h3><p>'+
    (state.tab==="kit" && !saved.size?"Add parts from a hull or the submesh library.":entries.length?"Try a shorter search or clear the filters.":"Open a Sea Power project or configure the game directory to browse donor meshes.")+'</p>'+
    (state.query || count ? btn("reset","Clear filters","clear-all","secondary") : state.tab==="kit"?btn("parts","Browse submeshes","library","secondary"):"")+'</div>'));
  observeThumbs(next.map(p=>p.id));
  function variants(part:KitPart) {
    const rows=groups.get(part.id);
    if (!rows || rows.length<2 || part.pickCount!==1) return "";
    return '<details class="mesh-variants"><summary>'+icon("chevron-right")+num(rows.length)+(rows.some(r=>r.profile?.geometryId!==part.profile?.geometryId)?" near-duplicate references":" references")+'</summary>'+rows.map(p=>
      btn("inspect",[p.donor,p.section,p.material,p.diffuse].filter(Boolean).join(" · "),"go-to-file","","data-id="+p.id)).join("")+'</details>';
  }
}
function loading(text:string,busy=true) {stopThumbnails();header();$("workspace").innerHTML='<div class="empty">'+(busy?ring(text):"")+'<p>'+esc(text)+'</p></div>';}
function refresh() {loading("Reading the mesh library…");api.postMessage({type:"reload",vanillaOnly:state.vanillaOnly});}
function tab(value:Tab) {similar=undefined;state.tab=value;if ((state.order==="duplicates" && !["parts","assemblies"].includes(value))) {state.order="name";state.descending=false;}state.query=state.reference="";state.classes=emptyRules();state.page=0;library();}
function savedButton(p:KitPart) {
  return btn("save",saved.has(p.id)?"In my kit":tracked?"Save this part":"Add to kit",saved.has(p.id)?"check":"add","primary",'data-id="'+p.id+'" aria-pressed="'+saved.has(p.id)+'"');
}
function metadata(p:KitPart) {
  const rows=[["Mesh",p.mesh],["Donor",p.donor],["Resource root",p.folder+p.root],["Material",p.material],["Diffuse override",p.diffuse],["Source",p.rel],["Part type",meshPartTags(p).join(" · ")],["Geometry",p.shapeTags?.join(" · ")],["Subsystem",p.systemLabels?.join(" · ")]];
  const group=meshAssembly(p);
  const related=group ? '<div class="mesh-assembly"><strong>Assembly · '+esc(group.name)+'</strong><div>'+assemblyMembers(p,byId).map(member=>
    member.part.id===p.id ? '<span>'+esc(member.label)+'</span>' : btn("inspect",member.label,"go-to-file","secondary",'data-id="'+member.part.id+'"')
  ).join(" ")+'</div></div>' : "";
  return related+'<dl>'+rows.filter(([,v])=>v).map(([k,v])=>'<dt>'+esc(k)+'</dt><dd title="'+esc(v)+'">'+esc(v)+'</dd>').join("")+'</dl>';
}
function tagEvidence(p:KitPart) {
  const dims=p.profile?.dimensions;
  const terms=state.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matched=(values:string[])=>values.filter(v=>v && terms.some(t=>v.toLowerCase().includes(t))).join(" · ");
  const rows=[
    ["Matching mesh or donor",matched([p.mesh,p.section,p.donor,p.material,p.hullName,p.hullClass,p.rel])],
    ["Matching tags",matched([...meshPartTags(p),...(p.systemTags??[]),...(p.shapeTags??[])])],
    ["Matching system names",matched(p.systemLabels??[])],
    ["Dimensions (model units)",dims?.map(v=>Number(v.toPrecision(4))).join(" × ")],
    ["Geometry rules",p.shapeTags?.map(t=>({
      Simple:"32 triangles or fewer",Box:"six closed rectangular faces","Rectangular prism":"verified box geometry",
      Cube:"box with equal edges",Triangle:"one nondegenerate triangle",Rectangle:"two right triangles mirrored through the diagonal midpoint",Square:"rectangle with equal sides",
      Long:"length ≥ 3 × width",Thin:"length ≥ 8 × thickness",Wide:"width ≥ half the length of a flat mesh",Flat:"width ≥ 4 × thickness","Flat panel":"coplanar within measurement tolerance"
    })[t]).filter(Boolean).join(" · ")],
    ["Donor INI sections",p.bindingSections?.join(", ")],["Localized names",p.localizedNames?.join(", ")]
  ].filter(([,v])=>v);
  return rows.length?'<details class="tag-evidence"><summary>'+icon("chevron-right")+'Why this matched</summary><dl>'+rows.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join("")+'</dl></details>':"";
}
function updatePart() {
  const pinned=pins.some(item=>item.id==="assembly:"+detail.id);
  const attr='data-id="'+detail.id+'"';
  const copyAssembly=tracked?'<div class="actions">'+
    btn("pinAssembly",pinned?"Assembly in kit":"Save assembly",pinned?"check":"add","primary",attr+' aria-pressed="'+pinned+'"')+
    btn("copyAssembly","Copy assembly INI","copy","secondary",attr)+'</div>':"";
  $<HTMLButtonElement>("solo").disabled=!selectedNode;
  if (!selected && (assembly || memberRows.length)) {
    $("pick").innerHTML='<p class="muted">Select a part in the model or list to inspect it.</p>'+copyAssembly;
    return;
  }
  // A standalone mesh still has file actions, even without a part selection.
  const part=selected??detail;
  if (part.role==="Submodel" && inventory==="idle") {
    inventory="loading";
    api.postMessage({type:"inventory",withSizes:false});
  }
  const member=memberRows.find(m=>m.node===selectedNode);
  const children=memberRows.filter(m=>m.owner.id===part.id);
  $("pick").innerHTML='<span class="section-label">'+(member?"NAMED MESH":children.length?"MESH GROUP":assembly?"SELECTED PART":"MESH REFERENCE")+'</span><h3>'+esc(member?title(part):assembly?part.section:title(part))+'</h3>'+
    (member?'<p class="membership">Part of '+esc(member.owner.section)+'</p>':children.length?'<p class="membership">'+num(children.length)+' named '+(children.length===1?'child':'children')+'</p>':'')+
    '<div class="actions">'+savedButton(part)+btn("copy","Copy INI","copy","secondary")+'</div>'+
    copyAssembly+metadata(part)+tagEvidence(part)+(part.profile?btn("similar","Find similar","search","secondary",'data-id="'+part.id+'"'):"")+(usesAirbaseRadarAtlas(part)?'<p>The stock INI assigns a ship-parts atlas. Open this submesh individually and enable Textures to inspect the mapping.</p>':'')+'<div class="text-tools">'+(part.origin==="packed"?"":btn("source",part.origin==="loose"?"Open model":"Open donor INI","go-to-file"))+btn("name","Copy mesh name","symbol-field")+(detail.airfield?btn("airfieldPreview","Open airfield INI preview","open-preview"):"")+'</div>';
  if (assembly || memberRows.length) {
    stage?.select(selectedNode,solo);
    $("solo")?.setAttribute("aria-pressed",String(solo));
    $("partlist")?.querySelectorAll<HTMLElement>("button[data-id]").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.node===selectedNode)));
  }
}
function drawPartList() {
  const owners=tracked ? assemblyMembers(detail,byId).map(m=>m.part) : assembly ? donors.get(detail.uri)??[] : [detail];
  const words=searchPart.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches=(p:KitPart)=>words.every(w=>[...meshPartTags(p),p.section,p.mesh,p.material,...(p.systemLabels??[]),...(p.shapeTags??[])].some(s=>s.toLowerCase().includes(w)));
  const rows:string[]=[];
  function row(p:KitPart,node:string,label:string,child:boolean,count:number) {
    rows.push('<button role="option" data-act="pick" data-id="'+p.id+'" data-node="'+esc(node)+'" class="'+(child?"member-row":"")+'" aria-selected="'+(node===selectedNode)+'">'+
      icon(child?"indent":count?"symbol-namespace":p.role==="Body"?"layers":"symbol-misc")+'<span>'+esc(label)+'</span>'+
      (count?'<small>'+count+' named</small>':'')+(saved.has(p.id)?icon("check"):"")+'</button>');
  }
  for (const p of owners) {
    const members=memberRows.filter(m=>m.owner.id===p.id),matched=matches(p);
    const visible=members.filter(m=>matched || matches(m.part));
    if (!matched && !visible.length) continue;
    row(p,nodeFor(p),p.role==="Body"?(p.family==="Vessels"?"Hull body":"Body"):p.section,false,members.length);
    for (const m of visible) row(m.part,m.node,title(m.part),true,0);
  }
  $("partlist").innerHTML=rows.join("") || '<p class="muted">No matching parts.</p>';
  $("part-total").textContent=num(rows.length);
}
function updateMeshStats(suffix=$("stats").dataset.materialStatus ?? "") {
  const el=$("stats");el.dataset.materialStatus=suffix;
  const count=/Loading materials (\d+)\/(\d+)/.exec(suffix);
  const progress=textured && count?ring("Loading materials",Number(count[1])/Number(count[2]))+" ":"";
  el.innerHTML=progress+num(Math.round(stage.stats().triangles))+" triangles"+(textured?esc(suffix):" · Textures off");
}
async function inspect(p:KitPart,whole=p.role==="Body",initial?:KitPart,subassembly=false) {
  cancelDetail();stopThumbnails();
  const rev=epoch;tracked=subassembly;detail=p;selected=initial;assembly=whole;assemblyLoaded=false;solo=wire=false;textured=whole || !usesAirbaseRadarAtlas(p);searchPart="";
  memberRows=[];selectedNode=initial?nodeFor(initial):"";
  header();
  const inspectorOpen=window.innerWidth>680;
  $("workspace").innerHTML='<div class="detail-title"><div class="crumb">'+btn("back",tabLabel(),"arrow-left")+'<span>/</span><span>'+esc(p.donor)+'</span></div>'+
    '<div class="detail-heading"><div><span class="section-label">'+(assembly?"MODEL ASSEMBLY":"SUBMESH")+'</span><h2>'+esc(tracked?meshAssembly(p).name:title(p))+'</h2></div><span class="source-tag">'+esc(p.source)+'</span></div></div>'+
    '<div class="detail-grid"><section class="viewer"><div class="stage" id="stage"><div id="stage-note" role="status">'+ring("Loading geometry")+' Loading geometry…</div></div>'+
    '<div class="view-tools"><label>View <select id="angle" aria-label="Camera view"><option>Perspective</option><option>Side</option><option>Top</option><option>Front</option></select></label>'+
    '<label id="appearance-control" hidden><span></span> <select id="appearance"></select></label>'+
    tool("fit","Fit model","screen-full")+btn("wire","Wireframe","symbol-structure","toggle",'aria-pressed="false"')+
    btn("texture","Textures","symbol-color","toggle",'aria-pressed="'+textured+'"')+
    btn("solo","Isolate","eye","toggle",'id="solo" aria-pressed="false"'+(assembly?"":" hidden"))+'</div>'+
    '<div class="stage-footer"><span id="stats"></span><span>'+(assembly?"Click a part · ":"")+'Drag to orbit · Scroll to zoom &middot; F to frame selection</span></div></section>'+
    btn("inspector","Inspector","layout-sidebar-right","inspector-toggle",'aria-controls="mesh-inspector" aria-expanded="'+inspectorOpen+'"')+
    '<aside class="inspector" id="mesh-inspector" '+(inspectorOpen?"":"hidden")+'>'+'<section class="part-browser" id="part-browser" '+(assembly?"":"hidden")+'><div class="aside-heading"><h3>'+(tracked?"Subassembly members":assembly?(p.family==="Vessels"?"Parts on this hull":"Parts on this model"):"Meshes in this group")+'</h3><b id="part-total"></b></div><label class="search compact">'+icon("filter")+'<input id="partquery" type="search" aria-label="Filter model parts" placeholder="Filter parts…"></label><div id="partlist" role="listbox" aria-label="Model parts"></div></section>'+
    '<section id="pick"></section>'+(!assembly && donors.get(p.uri)?.some(x=>x.role==="Body")?btn("donor","Inspect donor assembly","layers","donor-link"):"")+'</aside></div>';
  if (assembly) drawPartList();
  updatePart();
  try {
    stage=new KitStage($("stage"),id=>{
      if (!assembly && !memberRows.length) return;
      const hit=memberRows.find(m=>m.node===id)?.part ?? (tracked?byId.get(id):assembly?donors.get(detail.uri)?.find(x=>nodeFor(x)===id):detail);
      if (hit) {selectedNode=id;selected=hit;updatePart();$("partlist").querySelector('[aria-selected="true"]')?.scrollIntoView({block:"nearest"});}
    });
  } catch {
    $("stage-note").textContent="3D rendering unavailable. You can still browse and save parts.";
    const data=await fetchAsset(p.id,tracked?"subassemblyThumbnail":"thumbnail",rev);
    if (rev===epoch && data.image) {
      const img=new Image();img.src=data.image;img.className="static-preview";$("stage").prepend(img);
      if (tracked) return;
      const painted=await fetchAsset(p.id,"texturedThumbnail",rev);
      if (rev===epoch && painted.image) img.src=painted.image;
    }
    return;
  }
  const note=(s:string)=>{if (rev===epoch) {$("stage-note").innerHTML=(s.startsWith("Loading ")?ring(s)+" ":"")+esc(s);$("stage-note").hidden=!s;}};
  const stats=(suffix="")=>updateMeshStats(suffix);
  const choices=assembly && !tracked ? fetchAsset(p.id,"appearance",rev) : Promise.resolve<Reply>({});
  const paintedNodes=new Set<string>();
  async function loadPaint(bindings:{part:KitPart;node:string}[],look:Reply={}) {
    const groups=new Map<string,{part:KitPart;nodes:Set<string>}>();
    for (const {part,node} of bindings) {
      if ((assembly || tracked) && usesAirbaseRadarAtlas(part) && !look.overrides?.[part.id]?.texture) continue;
      const key=JSON.stringify([kitMaterialKey(part),look.overrides?.[part.id]]);
      if (!groups.has(key)) groups.set(key,{part,nodes:new Set()});
      groups.get(key).nodes.add(node);
    }
    const jobs=[...groups.values()];
    const total=jobs.length;
    let done=0,applied=0;
    const update=()=>{
      const el=$("stage");el.dataset.materials=done===total?"complete":"loading";el.dataset.painted=String(paintedNodes.size);
      stats(done<total ? " · Loading materials "+done+"/"+total : applied===total ? " · Textured" :
        applied ? " · "+applied+"/"+total+" materials textured" : " · Diffuse unavailable");
    };
    update();
    const work=async ()=>{
      while (rev===epoch && jobs.length) {
        const {part,nodes}=jobs.shift();
        const override=look.overrides?.[part.id];
        const data=await fetchAsset(part.id,"texture",rev,{appearanceTexture:override?.texture,opaque:override?.opaque});
        if (rev!==epoch) return;
        if (data.paint?.maps.some(Boolean)) {
          try {await stage.applyPaint(nodes,data.paint);for (const node of nodes) paintedNodes.add(node);applied++;}
          catch { /* Keep the mesh interactive if a donor image cannot be decoded. */ }
        }
        else {
          await stage.applyPaint(nodes,{maps:[null],alpha:["opaque"]});
          for (const node of nodes) paintedNodes.delete(node);
        }
        if (rev!==epoch) return;
        done++;update();
      }
    };
    await Promise.all([work(),work()]);
  }
  async function addMembers() {
    const response=await fetchAsset(p.id,assembly?"hullMembers":"members",rev);
    if (rev!==epoch || !response.members?.length) return [];
    const bindings:{part:KitPart;node:string}[]=[];
    for (const member of response.members) {
      const owner=byId.get(member.owner);
      if (!owner) continue;
      const node=owner.id+"/"+member.part.id;
      stage.addMember(member,nodeFor(owner),node);
      member.part.profile ??= byId.get(member.part.id)?.profile;
      member.part.shapeTags ??= byId.get(member.part.id)?.shapeTags;
      byId.set(member.part.id,member.part);
      memberRows.push({owner,node,part:member.part});bindings.push({part:member.part,node});
    }
    $("part-browser").hidden=false;$("solo").hidden=false;
    drawPartList();updatePart();stage.fit();return bindings;
  }
  const loadSingle=()=>fetchAsset(p.id,"geometry",rev).then(async data=>{
    if (rev!==epoch || assemblyLoaded) return;
    if (data.geometry) {
      stage.setMesh(data.geometry,data.scale,data.blurHash);stage.setWire(wire);stage.setTextured(textured);stats();note(assembly?"Loading assembled parts…":"");
      if (!assembly) {const members=await addMembers();if (rev===epoch) void loadPaint([{part:p,node:"mesh"},...(members??[])]);}
    }
    else note(assembly?"Loading assembled parts…":data.error || "Geometry unavailable.");
  });
  if (tracked) {
    const data=await fetchAsset(p.id,"subassembly",rev);
    if (rev!==epoch) return;
    if (!data.members?.length) {note(data.error || "Subassembly unavailable.");return;}
    stage.setSubassembly(data.members);assemblyLoaded=true;
    stage.setWire(wire);stage.setTextured(textured);updatePart();stats();note("");
    void loadPaint(data.members.map(({part})=>({part,node:part.id})));
    return;
  }
  // A 2D card can outlive the assembled scene. Show the root mesh while
  // the inspector requests the rest of the model.
  const single=assembly && lastAssembly?.id===p.id ? undefined : loadSingle();
  if (assembly) {
    const data=lastAssembly?.id===p.id ? lastAssembly : await fetchAsset(p.id,"hull",rev);
    if (rev!==epoch) return;
    if (data.scene?.geometry.length) {
      const length=data.scene.geometry.reduce((n,g)=>n+g.positions.length+g.uvs.length+(g.normals?.length??0),0);
      lastAssembly=length<=32*1024*1024 ? {id:p.id,scene:data.scene} : undefined;
      assemblyLoaded=true;stage.setHull(data.scene);stage.select(selectedNode,solo);stage.setTextured(textured);stats();
      const missing=data.scene.warnings.filter(w=>w.startsWith("Missing mesh ")).length;
      note(missing?num(missing)+" referenced meshes unavailable":"");
      const parts=new Map(donors.get(p.uri).map(part=>[part.section.toLowerCase(),part]));
      const members=await addMembers();if (rev!==epoch) return;
      const bindings=[...data.scene.parts.filter(node=>node.geometry!==undefined && parts.has(node.id)).map(node=>({part:parts.get(node.id),node:node.id})),...(members??[])];
      let look=await choices;
      if (rev!==epoch) return;
      const picker=$<HTMLSelectElement>("appearance");
      if (look.appearances?.length>1) {
        const control=$("appearance-control");
        control.querySelector("span").textContent=look.appearances.some(c=>/^squadron/i.test(c.id))?"Squadron":"Variant";
        picker.replaceChildren(...look.appearances.map(c=>new Option(c.label,c.id)));
        picker.value=look.appearance;
        control.hidden=false;
        picker.onchange=async ()=>{
          picker.disabled=true;
          const next=await fetchAsset(p.id,"appearance",rev,{appearance:picker.value});
          if (rev!==epoch) return;
          if (next.appearance) {
            const changed=bindings.filter(({part})=>JSON.stringify(look.overrides?.[part.id])!==JSON.stringify(next.overrides?.[part.id]));
            look=next;
            if (changed.length) {
              await loadPaint(changed,look);
              if (rev===epoch) {
                stage.releaseUnusedTextures();
                stats(" · "+num(paintedNodes.size)+" textured parts");
              }
            }
          } else {picker.value=look.appearance;notify(next.error || "Could not load this appearance.");}
          picker.disabled=false;
        };
      }
      picker.disabled=true;
      await loadPaint(bindings,look);
      picker.disabled=false;
    } else {await (single??loadSingle());note(("error" in data && data.error) || "Assembly unavailable. The donor parts are listed at right.");if (rev===epoch) void loadPaint([{part:p,node:"mesh"}]);}
  } else await single;
}
app.addEventListener("input",e=>{
  const input=e.target as HTMLInputElement;
  if (input.matches(".rule-picker input")) {
    const query=input.value.trim().toLowerCase();
    for (const row of input.parentElement.querySelectorAll<HTMLElement>(".nation-row")) row.hidden=!row.dataset.value.toLowerCase().includes(query);
    return;
  }
  if (input.id==="query") {state.query=input.value;state.page=0;drawCards();}
  if (input.id==="partquery") {searchPart=input.value;drawPartList();}
});
app.addEventListener("change",e=>{
  const input=e.target as HTMLSelectElement;
  if (input.id==="vanilla-only") {
    state.vanillaOnly=(input as unknown as HTMLInputElement).checked;
    state.page=0;library();$("vanilla-only")?.focus();return;
  }
  if (input.id==="stack-near") {state.stackNear=(input as unknown as HTMLInputElement).checked;state.page=0;drawCards();return;}
  if (input.id==="match-system") {matchSubsystem=(input as unknown as HTMLInputElement).checked;state.page=0;drawCards();return;}
  if (input.id==="angle") {stage?.view(input.value as KitAngle);return;}
  if (input.id==="order") {
    state.order=input.value;state.descending=needsMetrics() || state.order==="duplicates";state.page=0;
    if (state.order==="random") state.seed=crypto.getRandomValues(new Uint32Array(1))[0];
    if (needsMetrics() && inventory==="idle") library();
    else {
      input.nextElementSibling.outerHTML=directionButton();
      drawCards();
    }
    $("order").focus();return;
  }
  if (input.id==="reference") {state[input.id]=input.value;state.page=0;drawCards();}
});
app.addEventListener("click",async e=>{
  const b=(e.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]");
  if (!b || b.disabled) return;
  const a=b.dataset.act,p=byId.get(b.dataset.id)??selected??detail;
  if (cached() && !["next","prev","tab","reload"].includes(a)) return;
  if (starter) {
    if (a==="tab") {state.tab=b.dataset.tab as Tab;state.page=0;drawStarter();}
    if (a==="next" || a==="prev") {state.page+=a==="next"?1:-1;drawStarter();}
    return;
  }
  switch(a) {
    case "similar":findSimilar(p);break;
    case "endSimilar":similar=undefined;Object.assign(state,previousSearch);library();break;
    case "addRule": {
      const picker=$(b.getAttribute("aria-controls"));
      picker.hidden=!picker.hidden;b.setAttribute("aria-expanded",String(!picker.hidden));
      if (!picker.hidden) {
        const list=picker.querySelector(".nation-list");
        if (!list.childElementCount) list.innerHTML=facetRows(b.closest<HTMLElement>("[data-facet]").dataset.facet as Facet);
        picker.querySelector("input").focus();
      }
      break;
    }
    case "include":case "exclude":case "removeRule": {
      const tile=b.closest<HTMLElement>("[data-facet]"),facet=tile.dataset.facet as Facet;
      const rules=facetRules(facet),value=b.closest<HTMLElement>("[data-value]").dataset.value;
      const enable=a!=="removeRule" && !rules[a].includes(value);
      for (const mode of modes) rules[mode]=rules[mode].filter(item=>item!==value);
      if (enable) rules[a].push(value);
      for (const row of tile.querySelectorAll<HTMLElement>(".nation-row")) {
        if (row.dataset.value===value) for (const button of row.querySelectorAll("button")) button.setAttribute("aria-pressed",String(button.dataset.act===a && enable));
      }
      tile.querySelector(".rule-chips").innerHTML=ruleChips(facet);
      if (a==="removeRule") tile.querySelector<HTMLButtonElement>("[data-act=addRule]").focus();
      state.page=0;drawCards();break;
    }
    case "tab":if (loaded) tab(b.dataset.tab as Tab);break;
    case "reload":cancelDetail();detail=selected=undefined;stopThumbnails();queue.invalidate();estimates.clear();refresh();break;
    case "reset":case "clearAdvanced":
      state.vanillaOnly=false;
      if (a==="reset") {similar=undefined;state.query="";}
      state.assemblyType=emptyRules();state.memberTypes=emptyRules();state.category=emptyRules();state.shapeTags=emptyRules();state.systemTags=emptyRules();state.meshRole=emptyRules();state.meshDetail=emptyRules();state.include=[];state.exclude=[];state.donorTypes=emptyRules();state.reference="";state.sources=emptyRules();state.classes=emptyRules();state.page=0;library();break;
    case "direction":
      state.descending=!state.descending;state.page=0;
      b.outerHTML=directionButton();$("workspace").querySelector<HTMLButtonElement>('[data-act="direction"]').focus();
      drawCards();break;
    case "shuffle":state.seed=crypto.getRandomValues(new Uint32Array(1))[0];state.page=0;drawCards();break;
    case "parts":tab("parts");break;
    case "next":case "prev":state.page+=a==="next"?1:-1;drawCards();$("results").scrollIntoView({block:"start"});break;
    case "openAssembly":if (p) void inspect(p,true,undefined,true);break;
    case "inspect":if (p) void inspect(p);break;
    case "donor":{const root=donors.get(p.uri)?.find(x=>x.role==="Body");if (root) void inspect(root,true,p);break;}
    case "airfieldPreview":api.postMessage({type:a,id:detail.id});break;
    case "back":library();break;
    case "pick":selectedNode=b.dataset.node;selected=p;updatePart();break;
    case "inspector": {
      const pane=$("mesh-inspector");
      pane.hidden=!pane.hidden;
      b.setAttribute("aria-expanded",String(!pane.hidden));
      stage?.refreshViewport();
      break;
    }
    case "fit":stage?.fit();break;
    case "solo":solo=!solo;updatePart();break;
    case "wire":wire=!wire;stage?.setWire(wire);b.setAttribute("aria-pressed",String(wire));break;
    case "texture":{
      textured=!textured;stage?.setTextured(textured);b.setAttribute("aria-pressed",String(textured));if (stage) updateMeshStats();break;
    }
    case "pinAssembly":api.postMessage({type:a,id:b.dataset.id,value:!pins.some(item=>item.id==="assembly:"+b.dataset.id)});break;
    case "copyAssembly":api.postMessage({type:a,id:p.id});break;
    case "copy":case "name":api.postMessage({type:"copy",id:p.id,nameOnly:a==="name"});break;
    case "source":api.postMessage({type:"source",id:p.id});break;
    case "copyKit":case "draftKit":api.postMessage({type:a});break;
    case "forgetMissing":api.postMessage({type:"forgetMissing"});break;
    case "save":api.postMessage({type:"save",id:p.id,value:!saved.has(p.id)});break;
  }
});
document.addEventListener("keydown",e=>{
  if (detail && stage && e.key.toLowerCase()==="f" && !e.ctrlKey && !e.metaKey && !e.altKey &&
      !(e.target as HTMLElement).closest("input,textarea,select,[contenteditable=true]")) {
    stage.fit(selectedNode || undefined);e.preventDefault();return;
  }
  if ((e.key==="ArrowDown" || e.key==="ArrowUp") && (e.target as HTMLElement).closest("#partlist")) {
    const rows=Array.from($("partlist").querySelectorAll<HTMLButtonElement>("button"));
    const i=rows.indexOf(e.target as HTMLButtonElement),next=rows[i+(e.key==="ArrowDown"?1:-1)];
    if (next) {e.preventDefault();next.focus();next.click();}return;
  }
  if (e.key==="/" && !e.ctrlKey && !e.metaKey && !(e.target instanceof HTMLInputElement)) {
    e.preventDefault();(detail?$("partquery"):$("query"))?.focus();
  }
  if (e.key==="Escape" && detail && !(e.target instanceof HTMLInputElement)) library();
});
window.addEventListener("message",e=>{
  const m=e.data;
  if (m.type==="similar") {findSimilar(byId.get(m.id));return;}
  if (m.type==="thumbnailProgress") {thumbnailProgress(m.ticket,m);return;}
  if (m.type==="asset") {
    const p=pending.get(m.ticket);
    pending.delete(m.ticket);
    if (p && m.data?.cardBlur) {
      if (cardHashes.size>=8192) cardHashes.delete(cardHashes.keys().next().value);
      cardHashes.set(p.id,m.data.cardBlur);
    }
    p?.resolve(m.data??{});return;
  }
  if (m.type==="notice") {notify(m.text);return;}
  if (m.type==="invalidate") {
    stopThumbnails();
    queue.invalidate(m.changed);estimates.clear();lastAssembly=undefined;
    return;
  }
  if (m.type==="indexProgress") {
    indexLabel=m.done==null ? "Preparing mesh library…" : "Indexing · "+num(m.done)+" INI files";
    const progress=$("index-progress");
    if (progress) progress.textContent=indexLabel;
    return;
  }
  if (m.type==="starter") {
    const lists:import("./stock-index").StarterLists=m.lists;
    bakedCards.clear();
    for (const rows of Object.values(lists)) {
      for (const [,,hash,key] of rows) if (key && hash) bakedCards.set(key,hash);
    }
    if (!loaded) {starter=lists;drawStarter();}
    else for (const img of app.querySelectorAll<HTMLImageElement>("img[data-thumb]")) placeholder(img);
    return;
  }
  if (m.type==="libraryError" || m.type==="library") starter=undefined;
  if (m.type==="libraryError") {loading(m.error,false);return;}
  if (m.type==="library") {
    snapshot=m.cached ? (m.inventory ? "inventory" : "library") : undefined;
    cardHashes=new Map(m.hashes);
    clearTimeout(inventoryRedraw);inventoryRedraw=undefined;
    const focus=detail?.id,pick=selected?.id,wasAssembly=assembly,wasTracked=tracked;
    sortedKey="";searchFields=new WeakMap();assemblyIndex=undefined;
    unavailableBounds.clear();lastAssembly=undefined;inventory="idle";inventoryProgress=undefined;entries=libraryParts(m.packed);pins=m.pins??[];saved=new Set(m.saved);byId=new Map(entries.map(p=>[p.id,p]));donors=new Map();
    if (m.inventory) {
      inventory="ready";
      for (const [id,metric] of Object.entries(m.inventory.metrics)) if (byId.has(id)) Object.assign(byId.get(id),metric);
      for (const p of inventoryParts(m.inventory.groups)) {
        if (byId.has(p.id)) Object.assign(byId.get(p.id),p);
        else {entries.push(p);byId.set(p.id,p);}
      }
    }
    for (const p of entries) {if (!donors.has(p.uri)) donors.set(p.uri,[]);donors.get(p.uri).push(p);}
    loaded=true;stockOnly=!!m.vanillaOnly;
    if (byId.has(focus)) void inspect(byId.get(focus),wasAssembly,byId.get(pick),wasTracked);else library();
  }
  if (m.type==="inventory") {
    sortedKey="";assemblyIndex=undefined;
    inventoryProgress=m.progress;inventory=m.more?"loading":"ready";
    for (const [id,meter] of Object.entries(m.metrics??{})) if (byId.has(id)) {
      const part=byId.get(id);
      searchFields.delete(part);
      Object.assign(part,meter);
    }

    for (const p of inventoryParts(m.groups)) {
      if (byId.has(p.id)) {searchFields.delete(byId.get(p.id));Object.assign(byId.get(p.id),p);continue;}
      entries.push(p);byId.set(p.id,p);if (!donors.has(p.uri)) donors.set(p.uri,[]);donors.get(p.uri).push(p);
    }
    if (!m.more) {clearTimeout(inventoryRedraw);inventoryRedraw=undefined;}
    if (detail) {
      if (selected && byId.get(selected.id)?.profile) selected.profile=byId.get(selected.id).profile;
      updatePart();
    } else if (m.more) {
      // Warm inventory pages arrive in bursts. Merge them immediately, but
      // avoid rebuilding all stacks and replacing the DOM for every packet.
      inventoryRedraw??=window.setTimeout(()=>{
        inventoryRedraw=undefined;
        if (detail || inventory!=="loading" || !$("advanced")) return;
        if (state.tab==="assemblies") assemblyGroups=assemblyIndex??=indexAssemblies(entries);
        if (!collection() || needsMetrics()) drawCards();
      },180);
    } else if (!collection() || needsMetrics()) {
      const input=$("query") as HTMLInputElement,focus=document.activeElement===input,caret=input?.selectionStart;
      library();
      if (focus) {const next=$<HTMLInputElement>("query");next.focus();next.setSelectionRange(caret,caret);}
    }
  }
  if (m.type==="inventoryError") {inventory="error";if (!detail) drawCards();notify(m.text);}
  if (m.type==="pins" || m.type==="saved") {
    if (state.tab==="kit") sortedKey="";
    if (m.type==="pins") pins=m.pins;else saved=new Set(m.ids);
    $("kit-count").textContent=num(saved.size+pins.length);
    if (detail) {if (assembly || memberRows.length) drawPartList();updatePart();} else if (state.tab==="kit") library();else drawCards();
  }
});
loading("Reading the mesh library…");api.postMessage({type:"ready",vanillaOnly:state.vanillaOnly});
