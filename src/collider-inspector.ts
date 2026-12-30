import {BoxGeometry,EdgesGeometry,LineBasicMaterial,LineSegments,Scene,SphereGeometry,WireframeGeometry,
  type BufferGeometry,type Camera,PerspectiveCamera,Group,Mesh,MeshBasicMaterial,DoubleSide,Vector3,type Raycaster,type WebGLRenderer} from "three";
import {colliderDraft,colliderFit,suggestedPrimitive,type ColliderFit} from "./collider-fit";
import type {EntityPart} from "./entity-model";

type FitTarget={id:string;line:LineSegments;face:Mesh};
type Row={part:EntityPart;surface:Mesh;fit:ColliderFit};
const percent=(n:number)=>n.toLocaleString(undefined,{style:"percent",maximumFractionDigits:2});
const cache=new WeakMap<BufferGeometry,ColliderFit|undefined>();

// The overlay draws through the model. Prefer a wire within five CSS pixels
// even when another collider's face is nearer, then fall back to the nearest face.
export function pickFit(ray:Raycaster,targets:readonly FitTarget[],height:number) {
  const camera=ray.camera;
  if (!(camera instanceof PerspectiveCamera)) return;
  const scale=height*camera.projectionMatrix.elements[5]/2;
  const a=new Vector3(),b=new Vector3(),hit=new Vector3();
  let edge:string,face:string,pixels=5,depth=Infinity,distance=Infinity;
  for (const target of targets) {
    const {line,id}=target,positions=line.geometry.getAttribute("position");
    for (let i=0;i<positions.count;i+=2) {
      a.fromBufferAttribute(positions,i).applyMatrix4(line.matrixWorld);
      b.fromBufferAttribute(positions,i+1).applyMatrix4(line.matrixWorld);
      const separation=Math.sqrt(Math.max(0,ray.ray.distanceSqToSegment(a,b,undefined,hit)));
      const z=-hit.applyMatrix4(camera.matrixWorldInverse).z;
      if (z<camera.near || z>camera.far) continue;
      const px=separation*scale/z;
      if (px<pixels || (px===pixels && z<depth)) {edge=id;pixels=px;depth=z;}
    }
    if (edge) continue;
    const first=ray.intersectObject(target.face,false).find(h=>{
      const z=-hit.copy(h.point).applyMatrix4(camera.matrixWorldInverse).z;
      return z>=camera.near && z<=camera.far;
    });
    if (first && first.distance<distance) {face=id;distance=first.distance;}
  }
  return edge ?? face;
}

export function colliderInspector(draw:()=>void,frame:(node:Group,...others:Group[])=>void,open:(id:string)=>void) {
  const panel=document.getElementById("collider-fit");
  if (!panel) return;
  const summary=panel.querySelector("#fit-summary"),message=panel.querySelector("output");
  const list=panel.querySelector<HTMLSelectElement>("#fit-target"),mode=panel.querySelector<HTMLSelectElement>("#fit-mode");
  const tolerance=panel.querySelector<HTMLInputElement>("#fit-tolerance");
  const hideMatches=panel.querySelector<HTMLInputElement>("#fit-hide-matches");
  const matchCount=panel.querySelector("#fit-match-count");
  const draft=panel.querySelector("textarea"),controls=panel.querySelector<HTMLElement>("#fit-controls");
  const status=panel.querySelector<HTMLElement>("#fit-change"),note=panel.querySelector<HTMLElement>("#fit-note");
  const showSource=panel.querySelector<HTMLInputElement>("#fit-source"),showFit=panel.querySelector<HTMLInputElement>("#fit-result");
  const overlay=new Scene();
  overlay.matrixAutoUpdate=false;
  let rows:Row[]=[],names:string[]=[],pending:number,skipped=0,selected:string;
  const proposals=document.getElementById("fit-proposals");
  const selectAll=panel.querySelector<HTMLInputElement>("#fit-all");
  // Follow the tolerance until a manual selection is made. Preserve it across
  // individual inspections and never silently include newly eligible parts.
  let included:Set<string>|undefined;
  const all="@qualifying";
  let qualifying:Row[]=[],current:Row[]=[];
  const overlays=new Map<Group,Mesh>();
  const targets:FitTarget[]=[];
  const faceMaterial=new MeshBasicMaterial({side:DoubleSide});
  const details=new Map<string,string>();
  const go=panel.querySelector<HTMLButtonElement>("#fit-open");
  go.onclick=()=>open(selected);
  function clear() {
    targets.length=0;
    details.clear();
    overlay.traverse(item=>{
      if (!(item instanceof LineSegments)) return;
      item.geometry.dispose();
      item.material.dispose();
    });
    overlay.clear();
    overlays.clear();
    current=[];
  }
  function wire(group:Group,id:string,shape:BufferGeometry,color:number,sphere=false) {
    const geometry=sphere ? new WireframeGeometry(shape) : new EdgesGeometry(shape,1);
    const line=new LineSegments(geometry,new LineBasicMaterial({color,depthTest:false,depthWrite:false}));
    line.renderOrder=group.children.length;
    // Share the displayed transform and geometry, including split and rotated drafts.
    const face=new Mesh(shape,faceMaterial);
    face.visible=false;
    line.add(face);
    targets.push({id,line,face});
    group.add(line);
    return line;
  }
  function showRow({part,surface,fit}:Row,batch:boolean) {
    const {parts,delta}=batch || mode.value==="single" ? {parts:[fit.best],delta:fit.delta} : fit.split(Number(mode.value));
    const group=new Group();
    group.matrixAutoUpdate=false;
    overlays.set(group,surface);
    overlay.add(group);
    const triangles=(surface.geometry.index ?? surface.geometry.getAttribute("position")).count/3;
    const shape=parts.length===1 ? parts[0].type : parts.length+" boxes";
    details.set(part.id,"Original · "+triangles+" triangles\nFit · "+shape+" · +"+percent(delta)+" volume");
    if (showSource.checked) wire(group,part.id,surface.geometry,0x51caff);
    if (showFit.checked) for (const p of parts) {
      const geometry=p.type==="Box" ? new BoxGeometry() : new SphereGeometry(.5,16,12);
      const line=wire(group,part.id,geometry,0xffcc55,p.type!=="Box");
      geometry.dispose();
      line.position.copy(p.center);
      line.quaternion.copy(p.rotation);
      line.scale.copy(p.size);
    }
    if (!batch) status.textContent=shape+" · "+percent(delta)+" extra volume";
    return colliderDraft(part.name,parts,names);
  }
  function choices() {
    proposals.replaceChildren(...qualifying.map(({part,fit,surface})=>{
      const row=document.createElement("div"),check=document.createElement("input");
      check.type="checkbox";check.checked=!included || included.has(part.id);
      check.setAttribute("aria-label","Include "+part.name+" in draft");
      check.onchange=()=>{
        included??=new Set(qualifying.map(r=>r.part.id));
        if (check.checked) included.add(part.id);else included.delete(part.id);
        preview();
      };
      const button=document.createElement("button"),extra=document.createElement("span");
      const triangles=(surface.geometry.index ?? surface.geometry.getAttribute("position")).count/3;
      button.textContent=part.name+" → "+fit.best.type;
      extra.textContent="+"+percent(fit.delta);
      button.append(extra);
      button.title=[part.meshName,triangles+" triangles",part.hullCollider && "Hull collider",part.kinematic && "Kinematic mesh",
        "Click to inspect · Ctrl/Cmd+click to open INI"].filter(Boolean).join("\n");
      button.onclick=event=>event.ctrlKey || event.metaKey ? open(part.id) : focus(part.id);
      row.append(check,button);
      return row;
    }));
  }
  selectAll.onchange=()=>{
    included=selectAll.checked ? undefined : new Set();
    choices();preview();
  };
  function preview() {
    clear();
    selected=list.value;
    const batch=selected===all;
    current=batch ? qualifying.filter(r=>!included || included.has(r.part.id)) : rows.filter(r=>r.part.id===selected);
    selectAll.hidden=!batch || !qualifying.length;
    selectAll.checked=current.length>0 && current.length===qualifying.length;
    selectAll.indeterminate=current.length>0 && current.length<qualifying.length;
    mode.parentElement.hidden=batch || !current.length;
    proposals.hidden=!batch;
    go.hidden=batch || !current[0]?.part.source;
    status.textContent=batch ? current.length+" of "+qualifying.length+" in draft" : "";
    draft.value=current.map(row=>showRow(row,batch)).join("\n\n");
    const part=!batch && current[0]?.part;
    note.textContent=[part?.kinematic && "Kinematic mesh.",part?.hullCollider && "Hull collider.",
      current.length && "Shape draft only. Registration, parent and references are unchanged."].filter(Boolean).join(" ");
    note.hidden=!note.textContent;
    for (const node of panel.querySelectorAll<HTMLElement>(".fit-buttons,textarea,#fit-copy")) node.hidden=!current.length;
    draw();
  }
  function update() {
    const remaining=rows.filter(({fit,part})=>!fit.nearPerfect || !suggestedPrimitive(fit.best.type,part.scale));
    matchCount.textContent=" ("+(rows.length-remaining.length)+")";
    const visible=hideMatches.checked ? remaining : rows;
    const limit=tolerance.valueAsNumber/100;
    qualifying=rows.filter(r=>r.fit.delta<=limit+1e-10);
    summary.textContent=!rows.length ? "No usable mesh colliders." :
      qualifying.length+" of "+rows.length+" within "+percent(limit);
    message.textContent=skipped ? skipped+" unavailable, flat or too large." : "";
    message.hidden=!skipped;
    controls.hidden=!rows.length;
    const batch=new Option("All qualifying meshes ("+qualifying.length+")",all);
    list.replaceChildren(batch,...visible.map(({part,fit})=>new Option(part.name+" · "+fit.best.type+" +"+percent(fit.delta),part.id)));
    choices();
    list.value=visible.some(r=>r.part.id===selected) ? selected : all;
    preview();
  }
  hideMatches.onchange=()=>{if (rows.length && !pending) update();};
  for (const input of [list,mode,showSource,showFit]) input.onchange=preview;
  tolerance.oninput=()=>{
    panel.querySelector("#fit-limit").textContent=tolerance.value+"%";
    if (rows.length && !pending) update();
  };
  panel.querySelector<HTMLButtonElement>("#fit-frame").onclick=()=>{
    const [first,...others]=current.map(r=>r.surface.parent as Group);
    if (first) frame(first,...others);
  };
  panel.querySelector<HTMLButtonElement>("#fit-copy").onclick=async event=>{
    const button=event.currentTarget as HTMLButtonElement;
    try {await navigator.clipboard.writeText(draft.value);button.textContent="Copied";}
    catch {draft.focus();draft.select();button.textContent="Press Ctrl+C";}
    window.setTimeout(()=>button.textContent="Copy primitive sections",1500);
  };
  function reset(error?:string) {
    window.clearTimeout(pending);
    pending=undefined;
    clear();
    rows=[];qualifying=[];skipped=0;included=undefined;proposals.replaceChildren();
    summary.textContent=error || "Loading model…";
    matchCount.textContent="";
    message.hidden=true;
    message.textContent="";
    controls.hidden=true;
    list.replaceChildren();
    draft.value="";
  }
  function focus(id:string) {
    selected=id;
    hideMatches.checked=false;
    mode.value="single";
    showSource.checked=showFit.checked=true;
    if (!pending && rows.length) update();
  }
  return {
    panel,reset,focus,
    details,
    pick:(ray:Raycaster,height:number)=>pickFit(ray,targets,height),
    inspect(id:string) { if (selected===all && details.has(id)) focus(id); },
    scan(parts:EntityPart[],surfaces:Map<string,Mesh>) {
      reset();
      names=parts.map(p=>p.name);
      const targets=parts.filter(p=>p.meshCollider && !p.inactiveReason && !p.primitive && p.meshName);
      if (!targets.length) {summary.textContent="No mesh colliders in this model.";return;}
      summary.textContent="Checking "+targets.length+" mesh colliders…";
      message.textContent="";
      let index=0;
      function step() {
        const until=performance.now()+5;
        do {
          const part=targets[index++],surface=surfaces.get(part.id),g=surface?.geometry;
          if (g && !cache.has(g)) {
            try {cache.set(g,colliderFit(g.getAttribute("position").array));}
            catch {cache.set(g,undefined);}
          }
          const fit=g && cache.get(g);
          if (fit) rows.push({part,surface,fit});
          else skipped++;
        } while (index<targets.length && performance.now()<until);
        if (index<targets.length) {pending=window.setTimeout(step,0);return;}
        rows.sort((a,b)=>a.fit.delta-b.fit.delta);
        pending=undefined;
        update();
      }
      pending=window.setTimeout(step,0);
    },
    render(renderer:WebGLRenderer,camera:Camera) {
      if (!overlays.size) return;
      for (const [group,surface] of overlays) {
        group.matrix.copy(surface.matrixWorld);
        group.matrixWorldNeedsUpdate=true;
      }
      renderer.render(overlay,camera);
    }
  };
}
