import {Mesh,Raycaster,Vector2,type Camera,type Object3D} from "three";
import {previewLayer} from "./preview-display";
import {meshFilter} from "./kit-search";
import {placementGhost,placementPoint} from "./kit-placement";
import {snapTarget,type SnapHint,type SnapKind} from "./kit-snap";
import type {EntityScene,Vector} from "./entity-model";

type Item={id:string;mesh:string;donor:string;count?:number};
export function kitDrop(canvas:HTMLCanvasElement,camera:Camera,root:()=>Object3D,
  version:()=>number,busy:()=>boolean,post:(message:object)=>void,draw:()=>void) {
  const panel=document.getElementById("my-kit");
  if (!panel) return;
  const list=document.getElementById("kit-saved"),note=panel.querySelector("small");
  const toggle=document.getElementById("kit-toggle"),body=document.getElementById("kit-body");
  const input=panel.querySelector<HTMLInputElement>("#kit-search"),matches=document.getElementById("kit-matches");
  const mode=panel.querySelector<HTMLSelectElement>("#kit-mode"),snap=panel.querySelector<HTMLInputElement>("#kit-snap");
  const targets=document.getElementById("kit-targets"),enabled=new Set<SnapKind>();
  const names:Record<SnapKind,string>={vertex:"Vertex",edge:"Edge midpoint",face:"Face center",hole:"Hole center",coplanar:"Coplanar center"};
  const prompt="Click to place · Esc to cancel";
  const marker=document.createElement("div");
  const dots:HTMLElement[]=[];
  function showHints(hints:SnapHint[],r:DOMRect,e:Pick<MouseEvent,"clientX"|"clientY">) {
    const used:{x:number;y:number}[]=[];
    for (const {point,kind} of hints) {
      const screen=point.clone().project(camera);
      const x=r.left+(screen.x+1)*r.width/2,y=r.top+(1-screen.y)*r.height/2;
      if (Math.abs(screen.z)>1 || Math.hypot(x-e.clientX,y-e.clientY)>64 ||
          used.some(p=>Math.hypot(x-p.x,y-p.y)<7)) continue;
      const dot=dots[used.length]??=document.createElement("div");
      if (!dot.parentNode) marker.before(dot);
      dot.className="kit-snap-dot "+kind;
      dot.style.left=x+"px";dot.style.top=y+"px";
      dot.hidden=false;
      used.push({x,y});
    }
    for (let i=used.length;i<dots.length;i++) dots[i].hidden=true;
  }
  marker.id="kit-anchor";marker.hidden=true;
  const position=document.createElement("span");
  position.id="kit-position";
  position.hidden=true;
  panel.ownerDocument.querySelector("aside [role=status]")?.before(position);
  panel.ownerDocument.body.append(marker);
  const results=matches.querySelector("div");
  let items:Item[]=[],missing=0,ticket=0,timer:number,query="";
  const cache=new Map<string,string>(),pending=new Set<string>();
  function thumbnails() {
    if (panel.hidden || body.hidden) return;
    for (const img of panel.querySelectorAll("img")) {
      const id=img.dataset.id;
      if (cache.has(id)) {
        const url=cache.get(id);
        if (url && img.getAttribute("src")!==url) img.src=url;
        img.hidden=!url;
        continue;
      }
      if (pending.size>=3 || pending.has(id) || !img.offsetWidth) continue;
      const box=img.getBoundingClientRect(),viewport=img.closest("div").getBoundingClientRect();
      if (box.bottom<viewport.top || box.top>viewport.bottom) continue;
      pending.add(id);post({type:"kitThumb",id});
    }
  }
  list.onscroll=results.onscroll=thumbnails;
  const ray=new Raycaster();
  ray.layers.set(previewLayer.mesh);
  let selected:string,drag:{x:number;y:number;pointer:number};
  let ghost:ReturnType<typeof placementGhost>,placementTicket=0,frame=0;
  let pointer:{clientX:number;clientY:number};
  function hide() {
    pointer=undefined;
    position.hidden=marker.hidden=true;
    for (const dot of dots) dot.hidden=true;
    cancelAnimationFrame(frame);frame=0;
    if (ghost?.mesh.visible) {ghost.move();draw();}
  }
  function pick(id?:string) {
    hide();
    ghost?.dispose();ghost=undefined;
    if (selected || id) post({type:"kitPlacement",id,ticket:++placementTicket});
    selected=id;
    for (const row of body.querySelectorAll("button")) row.setAttribute("aria-pressed",String(row.dataset.id===id));
    canvas.classList.toggle("placing",!!id);
    note.textContent=id?"Loading preview… · Esc to cancel":missing?"Open Mesh Browser to refresh saved references.":items.length || input.value?"Drag onto the model or click to place":"Use + to add parts or search the library.";
  }
  function hitPoint(e:Pick<MouseEvent,"clientX"|"clientY">) {
    const model=root();
    if (!model || !ghost || busy()) return;
    const r=canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
    const surfaces:Mesh[]=[];
    model.traverseVisible(node=>{
      if (node instanceof Mesh && node.userData.partId && !node.userData.previewRole && node.material.visible!==false)
        surfaces.push(node);
    });
    const hints:SnapHint[]=[];
    const hit=snapTarget(ray,surfaces,enabled,32/(r.height*camera.projectionMatrix.elements[5]),hints);
    showHints(hints,r,e);
    marker.classList.toggle("snapped",!!hit?.kind);
    const hint=hit?.kind?names[hit.kind]+" · Click to place":prompt;
    if (note.textContent!==hint) note.textContent=hint;
    position.hidden=marker.hidden=!hit;
    if (!hit) return;
    const screen=hit.point.clone().project(camera);
    marker.style.left=r.left+(screen.x+1)*r.width/2+"px";
    marker.style.top=r.top+(1-screen.y)*r.height/2+"px";
    // Use the same root-local coordinates as the insertion, including the surface offset.
    const point=placementPoint(ghost.mesh,hit.point,hit.normal,mode.value==="surface");
    position.textContent="X "+point[0]+"   Y "+point[1]+"   Z "+point[2];
    return point;
  }
  function follow(e:Pick<MouseEvent,"clientX"|"clientY">) {
    if (!selected) return;
    pointer=e;
    if (!ghost || frame) return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if (!pointer || !ghost) return;
      const point=hitPoint(pointer);
      if (!point && !ghost.mesh.visible) return;
      ghost.move(point);
      draw();
    });
  }
  function place(id:string,e:MouseEvent) {
    if (!root() || busy()) {note.textContent="Finish pending edits and wait for the preview.";return;}
    if (!ghost) {
      if (selected!==id) pick(id);
      follow(e);
      return;
    }
    const point=hitPoint(e);
    if (!point) {hide();note.textContent="Choose a visible model surface.";return;}
    pick();
    note.textContent="Adding to INI…";
    post({type:"insertKit",version:version(),id,point});
  }
  canvas.addEventListener("pointermove",follow);
  canvas.addEventListener("pointerleave",hide);
  mode.onchange=snap.onchange=targets.onchange=()=>{
    targets.hidden=!snap.checked;
    enabled.clear();
    if (snap.checked) for (const option of targets.querySelectorAll<HTMLInputElement>("input:checked"))
      enabled.add(option.value as SnapKind);
    layout();
    if (pointer) follow(pointer);
    if (ghost) note.textContent=prompt;
  };
  window.addEventListener("blur",()=>{drag=undefined;if (selected) pick();});
  canvas.addEventListener("pointerdown",e=>{
    if (!selected || e.button!==0) return;
    e.preventDefault();e.stopImmediatePropagation();place(selected,e);
  },true);
  window.addEventListener("keydown",e=>{
    if((selected || drag) && e.key==="Escape"){drag=undefined;pick();e.preventDefault();e.stopImmediatePropagation();}
  },true);
  function rows(container:HTMLElement,parts:Item[]) {
    container.replaceChildren();
    for(const item of parts) {
      const row=document.createElement("button");
      row.dataset.id=item.id;
      const img=document.createElement("img"),text=document.createElement("span"),donor=document.createElement("small");
      img.alt="";img.draggable=false;img.dataset.id=item.id;
      text.textContent=item.mesh;
      donor.textContent=item.count ? item.count+" parts · "+item.donor : item.donor;
      if (item.count) {
        const icon=document.createElement("i");
        icon.className="codicon codicon-layers";
        icon.setAttribute("aria-label","Assembly");
        text.prepend(icon," ");
      }
      row.append(img,text,donor);
      row.setAttribute("aria-pressed",String(item.id===selected));
      row.title=(item.count?"Assembly · ":"")+item.mesh+" · "+donor.textContent;
      row.onpointerdown=e=>{
        if (e.button!==0 || !e.isPrimary) return;
        row.setPointerCapture(e.pointerId);
        drag={x:e.clientX,y:e.clientY,pointer:e.pointerId};
      };
      row.onpointermove=e=>{
        if (drag?.pointer!==e.pointerId || Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<=4) return;
        if (selected!==item.id) pick(item.id);
        if (document.elementFromPoint(e.clientX,e.clientY)===canvas) follow(e);
        else hide();
      };
      row.onpointercancel=()=>{drag=undefined;pick();};
      row.onlostpointercapture=()=>{drag=undefined;};
      row.onpointerup=e=>{
        if (drag?.pointer!==e.pointerId) return;
        const moved=Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4;
        drag=undefined;
        if (!moved) pick(selected===item.id?undefined:item.id);
        else if (document.elementFromPoint(e.clientX,e.clientY)===canvas) place(item.id,e);
        else pick();
      };
      row.onclick=e=>{if (!e.detail) pick(selected===item.id?undefined:item.id);};
      container.append(row);
    }
    thumbnails();
  }
  function layout() {
    const room=window.innerHeight-panel.getBoundingClientRect().top-90;
    body.style.maxHeight=Math.max(110,room)+"px";
    const next=!panel.hidden && !body.hidden && room>=260 ? input.value.trim() : "";
    if (query!==next) {
      query=next;
      clearTimeout(timer);
      ticket++;
      matches.hidden=!query;
      results.textContent=query?"Searching…":"";
      if (!query) post({type:"kitSearch",query:"",ticket});
      else timer=window.setTimeout(()=>post({type:"kitSearch",query,ticket}),180);
    }
    thumbnails();
  }
  function filter() {
    pick();
    const matches=meshFilter(input.value);
    const saved=items.filter(p=>matches(p));
    rows(list,saved);
    if (!saved.length && input.value.trim()) list.textContent="No matches in My kit";
    layout();
  }
  document.getElementById("kit-add").onclick=()=>post({type:"kitBrowse"});
  toggle.onclick=()=>{
    body.hidden=!body.hidden;
    toggle.setAttribute("aria-expanded",String(!body.hidden));
    pick();layout();
  };
  input.oninput=filter;
  new ResizeObserver(layout).observe(document.getElementById("transform"));
  window.addEventListener("resize",layout);
  return (message:{type:string;items?:Item[];enabled?:boolean;missing?:number;id?:string;image?:string;ticket?:number;more?:boolean;error?:boolean;
    geometry?:EntityScene["geometry"][number];scale?:Vector;explicitScale?:boolean})=>{
    if (message.type==="kitCancel") {drag=undefined;pick();return;}
    if (message.type==="kitPlacement") {
      if (message.ticket!==placementTicket || message.id!==selected || !root()) return;
      if (!message.geometry) {pick();note.textContent="Mesh unavailable. Refresh the Mesh Browser.";return;}
      ghost=placementGhost(root(),message.geometry,message.scale,message.explicitScale);
      note.textContent=prompt;
      if (pointer) follow(pointer);
      return;
    }
    if (message.type==="kitThumb") {
      pending.delete(message.id);
      if (cache.size>=80) cache.delete(cache.keys().next().value);
      cache.set(message.id,message.image || "");
      thumbnails();return;
    }
    if (message.type==="kitResults") {
      if (ticket!==message.ticket) return;
      if (drag) return;
      const match=meshFilter(input.value);
      const displayed=new Set(items.filter(item=>match(item)).map(item=>item.id));
      const more=message.items.filter(item=>!displayed.has(item.id));
      rows(results,more);
      if (!more.length) results.textContent=message.error?"Search unavailable":message.more?"Searching models…":"No other matches";
      return;
    }
    panel.hidden=!message.enabled;
    items=message.items;missing=message.missing;
    toggle.querySelector("span").textContent="My kit ("+items.length+")";
    clearTimeout(timer);
    ticket++;
    matches.hidden=true;
    results.replaceChildren();
    query="";
    filter();
  };
}
