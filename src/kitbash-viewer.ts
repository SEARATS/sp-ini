import "./kitbash-viewer.css";
import {KitStage,type KitAngle} from "./kitbash-stage";
import type {KitPart} from "./kitbash-library";
import type {KitAsset} from "./kitbash-assets";
import type {EntityScene} from "./entity-model";
import {kitMaterialKey} from "./kitbash-material-key";

declare function acquireVsCodeApi():{postMessage:(msg:unknown)=>void;getState:()=>Partial<State>;setState:(state:State)=>void};
type Tab="hulls"|"parts"|"kit";
type State={tab:Tab;query:string;source:string;family:string;hullClass:string;reference:string;page:number;order:string};
type Reply=KitAsset & {scene?:EntityScene};
const api=acquireVsCodeApi(),app=document.querySelector<HTMLElement>("#app");
const state:State={tab:"hulls",query:"",source:"",family:"",hullClass:"",reference:"",page:0,order:"name",...api.getState()};
const persist=()=>api.setState(state);
const esc=(value:unknown)=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
const icon=(name:string)=>'<i aria-hidden="true" class="codicon codicon-'+name+'"></i>';
const format=new Intl.NumberFormat(),num=(n:number)=>format.format(n);
const compare=new Intl.Collator(undefined,{numeric:true}).compare;
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const title=(p:KitPart)=>p.role==="Body" ? p.hullName || p.donor : p.mesh.split("/").at(-1);
const btn=(action:string,label:string,glyph:string,cls="",extra="")=>'<button type="button" data-act="'+action+'" class="'+cls+'" '+extra+'>'+icon(glyph)+esc(label)+'</button>';
const tool=(action:string,label:string,glyph:string)=>'<button type="button" data-act="'+action+'" class="icon-btn" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+icon(glyph)+'</button>';
let entries:KitPart[]=[],saved=new Set<string>(),loaded=false;
let inventory:"idle"|"loading"|"ready"|"error"="idle";
let byId=new Map<string,KitPart>(),donors=new Map<string,KitPart[]>();
let detail:KitPart,selected:KitPart,assembly=false,searchPart="",solo=false,wire=false,textured=false;
let stage:KitStage,assemblyLoaded=false,epoch=0,ticket=0,activeThumbs=0,noticeTimer:number;
const pending=new Map<number,{resolve:(r:Reply)=>void;owner:number}>();
const thumbs=new Map<string,string>(),thumbQueue=new Map<string,HTMLImageElement>();
const paintQueue=new Map<string,HTMLImageElement>(),paintedThumbs=new Map<string,boolean>();
let painting="";
const thumbFailures=new Set<string>(),inFlight=new Set<string>();
let observer:IntersectionObserver;
function notify(text:string) {
  const n=$("notice");n.textContent=text;n.classList.add("show");
  clearTimeout(noticeTimer);noticeTimer=window.setTimeout(()=>n.classList.remove("show"),2500);
}
function fetchAsset(id:string,kind:string,owner:number) {
  const key=++ticket;
  const result=new Promise<Reply>(resolve=>pending.set(key,{resolve,owner}));
  api.postMessage({type:"asset",id,kind,ticket:key});return result;
}
function cancelDetail() {
  for (const [key,p] of pending) if (p.owner>0) {
    api.postMessage({type:"cancel",ticket:key});pending.delete(key);p.resolve({});
  }
  epoch++;stage?.dispose();stage=undefined;
}
function thumbResult(id:string,image?:string) {
  if (image) {
    if (!thumbs.has(id) && thumbs.size>=384) {
      const oldest=thumbs.keys().next().value;thumbs.delete(oldest);paintedThumbs.delete(oldest);
    }
    thumbs.set(id,image);
  } else thumbFailures.add(id);
  const elements=app.querySelectorAll<HTMLImageElement>('img[data-thumb="'+id+'"]');
  for (const img of elements) {
    if (image) {
      img.src=image;img.closest(".plate")?.classList.add("ready");
      img.dataset.textured=String(paintedThumbs.get(id)===true);
      if (!paintedThumbs.has(id) && painting!==id) paintQueue.set(id,img);
    }
    else img.closest(".plate")?.classList.add("unavailable");
  }
}
function pumpPaint() {
  if (detail || painting || activeThumbs || thumbQueue.size) return;
  for (const [id,img] of paintQueue) {
    paintQueue.delete(id);
    if (!img.isConnected || paintedThumbs.has(id)) continue;
    painting=id;
    void fetchAsset(id,"texturedThumbnail",0).then(data=>{
      paintedThumbs.set(id,!!data.image);
      if (data.image) thumbResult(id,data.image);
    }).finally(()=>{painting="";pump();});
    break;
  }
}
function pump() {
  while (activeThumbs<2 && thumbQueue.size) {
    const [id,img]=thumbQueue.entries().next().value as [string,HTMLImageElement];
    thumbQueue.delete(id);
    if (!img.isConnected || inFlight.has(id)) continue;
    activeThumbs++;inFlight.add(id);
    void fetchAsset(id,"thumbnail",0).then(data=>thumbResult(id,data.image)).finally(()=>{
      activeThumbs--;inFlight.delete(id);pump();
    });
  }
  pumpPaint();
}
function observeThumbs() {
  observer?.disconnect();thumbQueue.clear();paintQueue.clear();
  observer=new IntersectionObserver(changes=>{
    for (const change of changes) {
      const img=change.target as HTMLImageElement,id=img.dataset.thumb;
      if (!change.isIntersecting) {thumbQueue.delete(id);paintQueue.delete(id);continue;}
      if (thumbs.has(id)) thumbResult(id,thumbs.get(id));
      else if (thumbFailures.has(id)) thumbResult(id);
      else thumbQueue.set(id,img);
    }
    pump();
  },{rootMargin:"80px"});
  app.querySelectorAll<HTMLImageElement>("img[data-thumb]").forEach(img=>observer.observe(img));
}
function header() {
  app.innerHTML='<header class="mast"><div class="brand">'+icon("library")+'<h1>Mesh browser</h1></div>'+
    '<nav aria-label="Library views">'+[["hulls","Hulls","layers"],["parts","Submeshes","symbol-misc"],["kit","My kit","archive"]].map(([id,label,glyph])=>
      '<button data-act="tab" data-tab="'+id+'" aria-current="'+(state.tab===id ? "page":"false")+'">'+icon(glyph)+label+(id==="kit" ? '<b id="kit-count">'+num(saved.size)+'</b>' : "")+'</button>').join("")+
    '</nav>'+tool("reload","Refresh library","refresh")+'</header><section id="workspace"></section>';
}
function filtered() {
  const tokens=state.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const items=entries.filter(p=>{
    if (state.tab==="kit" ? !saved.has(p.id) : state.tab==="hulls" ? p.role!=="Body" || p.family!=="Vessels" : p.role!=="Submodel") return false;
    if (state.source && state.source!==p.source || state.tab==="parts" && state.family && state.family!==p.family) return false;
    if (state.tab==="parts" && state.reference && (state.reference==="model")!==Boolean(p.origin)) return false;
    if (state.tab==="hulls" && state.hullClass && p.hullClass!==state.hullClass) return false;
    return !tokens.length || tokens.every(t=>[p.mesh,p.donor,p.material,p.section,p.root,p.rel,p.source,p.hullName,p.hullClass].some(field=>field?.toLowerCase().includes(t)));
  });
  return items.sort((a,b)=>state.order==="count" && state.tab==="hulls" && donors.get(b.uri).length-donors.get(a.uri).length ||
    compare(title(a),title(b)) || compare(a.donor,b.donor) || compare(a.section,b.section));
}
function options(values:string[],active:string,any:string) {
  return '<option value="">'+esc(any)+'</option>'+values.map(v=>'<option '+(active===v?"selected":"")+' value="'+esc(v)+'">'+esc(v)+'</option>').join("");
}
function library() {
  cancelDetail();detail=selected=undefined;header();
  const hulls=state.tab==="hulls",kit=state.tab==="kit";
  if (!hulls && inventory==="idle") {inventory="loading";api.postMessage({type:"inventory"});}
  const pool=entries.filter(p=>kit ? saved.has(p.id) : hulls ? p.role==="Body" && p.family==="Vessels" : p.role==="Submodel");
  const sources=[...new Set(pool.map(p=>p.source))].sort(),families=[...new Set(pool.map(p=>p.family))].sort();
  $("workspace").innerHTML='<div class="library-title"><div><h2>'+(kit?"My kit":hulls?"Hulls":"Submeshes")+'</h2></div>'+
    (kit ? '<div class="actions">'+btn("draftKit","Open kit INI draft","new-file","primary")+btn("copyKit","Copy sections","copy","secondary")+'</div>' : hulls?"":'<span class="count-summary">'+num(new Set(pool.map(p=>p.uri)).size)+' donors</span>')+'</div>'+
    '<div class="filters"><label class="search">'+icon("search")+'<input id="query" type="search" aria-label="Search library" placeholder="'+(hulls?"Search hulls, donors or materials…":"Search meshes, donors or materials…")+'" value="'+esc(state.query)+'"><kbd>/</kbd></label>'+
    '<select id="source" aria-label="Filter by source">'+options(sources,state.source,"All sources")+'</select>'+
    (state.tab==="parts" ? '<select id="family" aria-label="Filter by donor type">'+options(families,state.family,"All donor types")+'</select>'+
    '<select id="reference" aria-label="Filter by mesh origin"><option value="">All references</option><option value="ini" '+(state.reference==="ini"?"selected":"")+'>INI sections</option><option value="model" '+(state.reference==="model"?"selected":"")+'>Model-only meshes</option></select>' : "")+
    (hulls ? '<select id="hullClass" aria-label="Filter by vessel class">'+options([...new Set(pool.map(p=>p.hullClass).filter(Boolean))].sort(),state.hullClass,"All vessel classes")+'</select>'+
      '<select id="order" aria-label="Sort hulls"><option value="name">Name A–Z</option><option value="count" '+(state.order==="count"?"selected":"")+'>Most submeshes</option></select>' : "")+
    '</div><div id="results"></div>';
  drawCards();persist();
}
const pageSize=24;
function drawCards() {
  const filteredParts=filtered();
  const pages=Math.max(1,Math.ceil(filteredParts.length/pageSize));
  state.page=Math.max(0,Math.min(state.page,pages-1));persist();
  const slice=filteredParts.slice(state.page*pageSize,(state.page+1)*pageSize);
  const showSource=filteredParts.some(p=>p.source!==filteredParts[0]?.source);
  const pagination='<div class="pages"><button data-act="prev" aria-label="Previous page" '+(!state.page?"disabled":"")+'>'+icon("chevron-left")+'</button><span>'+num(state.page+1)+' / '+num(pages)+'</span><button data-act="next" aria-label="Next page" '+(state.page+1===pages?"disabled":"")+'>'+icon("chevron-right")+'</button></div>';
  const missing=state.tab==="kit" ? [...saved].filter(id=>!byId.has(id)).length : 0;
  for (const b of $("workspace").querySelectorAll<HTMLButtonElement>('[data-act="copyKit"],[data-act="draftKit"]')) b.disabled=!saved.size || Boolean(missing);
  $("results").innerHTML='<div class="result-bar"><span>'+num(filteredParts.length)+' '+(state.tab==="hulls"?"hulls":state.tab==="parts"?"submeshes":"saved parts")+
    (state.tab!=="hulls" && inventory==="loading"?' · Reading model contents…':state.tab!=="hulls" && inventory==="error"?' · Model inventory unavailable':'')+'</span>'+pagination+'</div>'+
    (missing && inventory==="ready"?'<div class="unavailable-kit">'+num(missing)+' saved references unavailable. '+btn("forgetMissing","Remove unavailable references","close")+'</div>':"")+
    (slice.length ? '<div class="cards">'+slice.map(p=>{
      const hull=p.role==="Body",has=saved.has(p.id),subCount=(donors.get(p.uri)??[]).filter(x=>x.role==="Submodel").length;
      return '<article class="card"><button class="card-main" data-act="inspect" data-id="'+p.id+'"><div class="plate">'+
        '<img alt="" data-thumb="'+p.id+'"><span class="plate-fallback">'+icon("symbol-misc")+'<small>Preview unavailable</small></span></div>'+
        '<div class="card-text"><strong title="'+esc(title(p))+'">'+esc(title(p))+'</strong><span>'+esc(hull ? [p.hullClass,num(subCount)+" submeshes"].filter(Boolean).join(" · ") : p.hullName || p.donor)+(showSource?' � '+esc(p.source):'')+'</span></div></button>'+
        '<button class="pin" data-act="save" data-id="'+p.id+'" aria-pressed="'+has+'" aria-label="'+(has?"Remove from":"Add to")+' kit" title="'+(has?"Remove from":"Add to")+' kit">'+icon(has?"check":"add")+'</button></article>';
    }).join("")+'</div>' :
    '<div class="empty">'+icon(state.tab==="kit"?"archive":"search")+'<h3>'+(state.tab==="kit" && !saved.size?"Your kit is empty":entries.length?"No matching meshes":"No indexed meshes")+'</h3><p>'+
    (state.tab==="kit" && !saved.size?"Add parts from a hull or the submesh library.":entries.length?"Try a shorter search or clear the filters.":"Open a Sea Power project or configure the game directory to browse donor meshes.")+'</p>'+
    (state.query || state.source || state.family || state.hullClass || state.reference ? btn("reset","Clear filters","clear-all","secondary") : state.tab==="kit"?btn("parts","Browse submeshes","library","secondary"):"")+'</div>');
  observeThumbs();
}
function loading(text:string) {header();$("workspace").innerHTML='<div class="empty"><i class="codicon codicon-loading spin"></i><p>'+esc(text)+'</p></div>';}
function refresh() {loading("Reading the mesh library…");api.postMessage({type:"reload"});}
function tab(value:Tab) {state.tab=value;state.query=state.source=state.family=state.hullClass=state.reference="";state.page=0;library();}
function savedButton(p:KitPart) {
  return btn("save",saved.has(p.id)?"In my kit":"Add to kit",saved.has(p.id)?"check":"add","primary",'data-id="'+p.id+'" aria-pressed="'+saved.has(p.id)+'"');
}
function metadata(p:KitPart) {
  const rows=[["Mesh",p.mesh],["Donor",p.donor],["Resource root",p.folder+p.root],["Material",p.material],["Diffuse override",p.diffuse],["Source",p.rel]];
  return '<dl>'+rows.filter(([,v])=>v).map(([k,v])=>'<dt>'+esc(k)+'</dt><dd title="'+esc(v)+'">'+esc(v)+'</dd>').join("")+'</dl>';
}
function updatePart() {
  if (!selected) return;
  $("pick").innerHTML='<span class="section-label">'+(assembly?"SELECTED PART":"MESH REFERENCE")+'</span><h3>'+esc(assembly?selected.section:title(selected))+'</h3>'+
    '<div class="actions">'+savedButton(selected)+btn("copy","Copy INI","copy","secondary")+'</div>'+
    metadata(selected)+'<div class="text-tools">'+(selected.origin==="packed"?"":btn("source",selected.origin==="loose"?"Open model":"Open donor INI","go-to-file"))+btn("name","Copy mesh name","symbol-field")+'</div>';
  if (assembly) {
    stage?.select(selected.section.toLowerCase(),solo);
    $("solo")?.setAttribute("aria-pressed",String(solo));
    $("partlist")?.querySelectorAll<HTMLElement>("button[data-id]").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.id===selected.id)));
  }
}
function drawPartList() {
  const parts=donors.get(detail.uri)??[],words=searchPart.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches=parts.filter(p=>words.every(w=>[p.section,p.mesh,p.material].some(s=>s.toLowerCase().includes(w))));
  $("partlist").innerHTML=matches.map(p=>'<button role="option" data-act="pick" data-id="'+p.id+'" aria-selected="'+(p.id===selected.id)+'">'+
    icon(p.role==="Body"?"layers":"symbol-misc")+'<span>'+esc(p.role==="Body"?"Hull body":p.section)+'</span>'+(saved.has(p.id)?icon("check"):"")+'</button>').join("") || '<p class="muted">No matching parts.</p>';
  $("part-total").textContent=num(matches.length);
}
async function inspect(p:KitPart,whole=p.role==="Body",initial?:KitPart) {
  cancelDetail();observer?.disconnect();thumbQueue.clear();
  const rev=epoch;detail=p;selected=initial??p;assembly=whole;assemblyLoaded=false;solo=wire=false;textured=true;searchPart="";
  header();
  const inspectorOpen=window.innerWidth>680;
  $("workspace").innerHTML='<div class="detail-title"><div class="crumb">'+btn("back",state.tab==="hulls"?"Hulls":state.tab==="parts"?"Submeshes":"My kit","arrow-left")+'<span>/</span><span>'+esc(p.donor)+'</span></div>'+
    '<div class="detail-heading"><div><span class="section-label">'+(assembly?"HULL ASSEMBLY":"SUBMESH")+'</span><h2>'+esc(title(p))+'</h2></div><span class="source-tag">'+esc(p.source)+'</span></div></div>'+
    '<div class="detail-grid"><section class="viewer"><div class="stage" id="stage"><div id="stage-note" role="status">Loading geometry…</div></div>'+
    '<div class="view-tools"><label>View <select id="angle" aria-label="Camera view"><option>Perspective</option><option>Side</option><option>Top</option><option>Front</option></select></label>'+
    tool("fit","Fit model","screen-full")+btn("wire","Wireframe","symbol-structure","toggle",'aria-pressed="false"')+
    btn("texture","Textures","symbol-color","toggle",'aria-pressed="true"')+
    (assembly?btn("solo","Isolate","eye","toggle",'id="solo" aria-pressed="false"'):"")+'</div>'+
    '<div class="stage-footer"><span id="stats"></span><span>'+(assembly?"Click a part · ":"")+'Drag to orbit · Scroll to zoom</span></div></section>'+
    btn("inspector","Inspector","layout-sidebar-right","inspector-toggle",'aria-controls="mesh-inspector" aria-expanded="'+inspectorOpen+'"')+
    '<aside class="inspector" id="mesh-inspector" '+(inspectorOpen?"":"hidden")+'>'+(assembly?'<section class="part-browser"><div class="aside-heading"><h3>Parts on this hull</h3><b id="part-total"></b></div><label class="search compact">'+icon("filter")+'<input id="partquery" type="search" aria-label="Filter hull parts" placeholder="Filter parts…"></label><div id="partlist" role="listbox" aria-label="Hull parts"></div></section>':"")+
    '<section id="pick"></section>'+(!assembly && donors.get(p.uri)?.some(x=>x.role==="Body")?btn("donor","Inspect donor assembly","layers","donor-link"):"")+'</aside></div>';
  if (assembly) drawPartList();
  updatePart();
  try {
    stage=new KitStage($("stage"),id=>{
      if (!assembly) return;
      const hit=donors.get(detail.uri)?.find(x=>x.section.toLowerCase()===id);
      if (hit) {selected=hit;updatePart();$("partlist").querySelector('[aria-selected="true"]')?.scrollIntoView({block:"nearest"});}
    });
  } catch {
    $("stage-note").textContent="3D rendering unavailable. You can still browse and save parts.";
    const data=await fetchAsset(p.id,"thumbnail",rev);
    if (rev===epoch && data.image) {
      const img=new Image();img.src=data.image;img.className="static-preview";$("stage").prepend(img);
      const painted=await fetchAsset(p.id,"texturedThumbnail",rev);
      if (rev===epoch && painted.image) img.src=painted.image;
    }
    return;
  }
  const note=(s:string)=>{if (rev===epoch) {$("stage-note").textContent=s;$("stage-note").hidden=!s;}};
  const stats=(suffix="")=>{const n=stage.stats();$("stats").textContent=num(Math.round(n.triangles))+" triangles"+suffix;};
  async function loadPaint(bindings:{part:KitPart;node:string}[]) {
    const groups=new Map<string,{part:KitPart;nodes:Set<string>}>();
    for (const {part,node} of bindings) {
      const key=kitMaterialKey(part);
      if (!groups.has(key)) groups.set(key,{part,nodes:new Set()});
      groups.get(key).nodes.add(node);
    }
    const jobs=[...groups.values()];
    const total=jobs.length;
    let done=0,applied=0;
    const update=()=>{
      const el=$("stage");el.dataset.materials=done===total?"complete":"loading";el.dataset.painted=String(applied);
      stats(done<total ? " · Loading materials "+done+"/"+total : applied===total ? " · Textured" :
        applied ? " · "+applied+"/"+total+" materials textured" : " · Diffuse unavailable");
    };
    update();
    const work=async ()=>{
      while (rev===epoch && jobs.length) {
        const {part,nodes}=jobs.shift();
        const data=await fetchAsset(part.id,"texture",rev);
        if (rev!==epoch) return;
        if (data.paint?.maps.some(Boolean)) {
          try {await stage.applyPaint(nodes,data.paint);applied++;}
          catch { /* Keep the mesh interactive if a donor image cannot be decoded. */ }
        }
        if (rev!==epoch) return;
        done++;update();
      }
    };
    await Promise.all([work(),work()]);
  }
  const single=fetchAsset(p.id,"geometry",rev).then(data=>{
    if (rev!==epoch || assemblyLoaded) return;
    if (data.geometry) {
      stage.setMesh(data.geometry);stage.setWire(wire);stage.setTextured(textured);stats();note(assembly?"Loading assembled parts…":"");
      if (!assembly) void loadPaint([{part:p,node:"mesh"}]);
    }
    else note(assembly?"Loading assembled parts…":data.error || "Geometry unavailable.");
  });
  if (assembly) {
    const data=await fetchAsset(p.id,"hull",rev);
    if (rev!==epoch) return;
    if (data.scene?.geometry.length) {
      assemblyLoaded=true;stage.setHull(data.scene);stage.select(selected.section.toLowerCase(),solo);stage.setTextured(textured);stats();
      const missing=data.scene.warnings.filter(w=>w.startsWith("Missing mesh ")).length;
      note(missing?num(missing)+" referenced meshes unavailable":"");
      const parts=new Map(donors.get(p.uri).map(part=>[part.section.toLowerCase(),part]));
      void loadPaint(data.scene.parts.filter(node=>node.geometry!==undefined && parts.has(node.id)).map(node=>({part:parts.get(node.id),node:node.id})));
    } else {await single;note(data.error || "Assembly unavailable. The donor parts are listed at right.");if (rev===epoch) void loadPaint([{part:p,node:"mesh"}]);}
  } else await single;
}
app.addEventListener("input",e=>{
  const input=e.target as HTMLInputElement;
  if (input.id==="query") {state.query=input.value;state.page=0;drawCards();}
  if (input.id==="partquery") {searchPart=input.value;drawPartList();}
});
app.addEventListener("change",e=>{
  const input=e.target as HTMLSelectElement;
  if (input.id==="angle") {stage?.view(input.value as KitAngle);return;}
  if (input.id==="source" || input.id==="family" || input.id==="hullClass" || input.id==="order" || input.id==="reference") {state[input.id]=input.value;state.page=0;drawCards();}
});
app.addEventListener("click",async e=>{
  const b=(e.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]");
  if (!b || b.disabled) return;
  const a=b.dataset.act,p=byId.get(b.dataset.id)??selected;
  switch(a) {
    case "tab":if (loaded) tab(b.dataset.tab as Tab);break;
    case "reload":cancelDetail();detail=selected=undefined;thumbs.clear();thumbFailures.clear();paintedThumbs.clear();refresh();break;
    case "reset":state.source=state.family=state.query=state.hullClass=state.reference="";state.page=0;library();break;
    case "parts":tab("parts");break;
    case "next":case "prev":state.page+=a==="next"?1:-1;drawCards();$("workspace").scrollTop=0;break;
    case "inspect":if (p) void inspect(p);break;
    case "donor":{const root=donors.get(p.uri)?.find(x=>x.role==="Body");if (root) void inspect(root,true,p);break;}
    case "back":library();break;
    case "pick":selected=p;updatePart();break;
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
      textured=!textured;stage?.setTextured(textured);b.setAttribute("aria-pressed",String(textured));break;
    }
    case "copy":case "name":api.postMessage({type:"copy",id:p.id,nameOnly:a==="name"});break;
    case "source":api.postMessage({type:"source",id:p.id});break;
    case "copyKit":case "draftKit":api.postMessage({type:a});break;
    case "forgetMissing":api.postMessage({type:"forgetMissing"});break;
    case "save":api.postMessage({type:"save",id:p.id,value:!saved.has(p.id)});break;
  }
});
document.addEventListener("keydown",e=>{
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
  if (m.type==="asset") {const p=pending.get(m.ticket);pending.delete(m.ticket);p?.resolve(m.data??{});return;}
  if (m.type==="notice") {notify(m.text);return;}
  if (m.type==="libraryError") {loading(m.error);return;}
  if (m.type==="library") {
    const focus=detail?.id,pick=selected?.id,wasAssembly=assembly;
    inventory="idle";entries=m.entries;saved=new Set(m.saved);byId=new Map(entries.map(p=>[p.id,p]));donors=new Map();
    for (const p of entries) {if (!donors.has(p.uri)) donors.set(p.uri,[]);donors.get(p.uri).push(p);}
    loaded=true;
    if (byId.has(focus)) void inspect(byId.get(focus),wasAssembly,byId.get(pick));else library();
  }
  if (m.type==="inventory") {
    inventory="ready";
    for (const p of m.entries as KitPart[]) {
      if (byId.has(p.id)) continue;
      entries.push(p);byId.set(p.id,p);if (!donors.has(p.uri)) donors.set(p.uri,[]);donors.get(p.uri).push(p);
    }
    if (!detail && state.tab!=="hulls") {
      const input=$("query") as HTMLInputElement,focus=document.activeElement===input,caret=input?.selectionStart;
      library();
      if (focus) {const next=$<HTMLInputElement>("query");next.focus();next.setSelectionRange(caret,caret);}
    }
  }
  if (m.type==="inventoryError") {inventory="error";if (!detail) drawCards();notify(m.text);}
  if (m.type==="saved") {
    saved=new Set(m.ids);$("kit-count").textContent=num(saved.size);
    if (detail) {if (assembly) drawPartList();updatePart();} else drawCards();
  }
});
loading("Reading the mesh library…");api.postMessage({type:"ready"});
