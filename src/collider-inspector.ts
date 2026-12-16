import {BoxGeometry,EdgesGeometry,LineBasicMaterial,LineSegments,Scene,SphereGeometry,WireframeGeometry,
  type BufferGeometry,type Camera,Group,type Mesh,type WebGLRenderer} from "three";
import {colliderDraft,colliderFit,suggestedPrimitive,type ColliderFit} from "./collider-fit";
import type {EntityPart} from "./entity-model";

type Row={part:EntityPart;surface:Mesh;fit:ColliderFit};
const percent=(n:number)=>n.toLocaleString(undefined,{style:"percent",maximumFractionDigits:2});
const cache=new WeakMap<BufferGeometry,ColliderFit|undefined>();

export function colliderInspector(draw:()=>void,frame:(node:Group,...others:Group[])=>void) {
  const panel=document.getElementById("collider-fit");
  if (!panel) return;
  const summary=panel.querySelector("#fit-summary"),message=panel.querySelector("output");
  const list=panel.querySelector<HTMLSelectElement>("#fit-target"),mode=panel.querySelector<HTMLSelectElement>("#fit-mode");
  const tolerance=panel.querySelector<HTMLInputElement>("#fit-tolerance");
  const hideMatches=panel.querySelector<HTMLInputElement>("#fit-hide-matches");
  const draft=panel.querySelector("textarea"),controls=panel.querySelector<HTMLElement>("#fit-controls");
  const status=panel.querySelector<HTMLElement>("#fit-change"),note=panel.querySelector<HTMLElement>("#fit-note");
  const showSource=panel.querySelector<HTMLInputElement>("#fit-source"),showFit=panel.querySelector<HTMLInputElement>("#fit-result");
  const overlay=new Scene();
  overlay.matrixAutoUpdate=false;
  let rows:Row[]=[],names:string[]=[],pending:number,skipped=0,selected:string;
  const proposals=document.getElementById("fit-proposals");
  const all="@qualifying";
  let qualifying:Row[]=[],current:Row[]=[];
  const overlays=new Map<Group,Mesh>();
  function clear() {
    overlay.traverse(item=>{
      if (!(item instanceof LineSegments)) return;
      item.geometry.dispose();
      item.material.dispose();
    });
    overlay.clear();
    overlays.clear();
    proposals.replaceChildren();
    current=[];
  }
  function wire(group:Group,geometry:BufferGeometry,color:number) {
    const line=new LineSegments(geometry,new LineBasicMaterial({color,depthTest:false,depthWrite:false}));
    line.renderOrder=group.children.length;
    group.add(line);
    return line;
  }
  function showRow({part,surface,fit}:Row,batch:boolean) {
    const {parts,delta}=batch || mode.value==="single" ? {parts:[fit.best],delta:fit.delta} : fit.split(Number(mode.value));
    const group=new Group();
    group.matrixAutoUpdate=false;
    overlays.set(group,surface);
    overlay.add(group);
    if (showSource.checked) wire(group,new EdgesGeometry(surface.geometry,1),0x51caff);
    if (showFit.checked) for (const p of parts) {
      const geometry=p.type==="Box" ? new BoxGeometry() : new SphereGeometry(.5,16,12);
      const line=wire(group,p.type==="Box" ? new EdgesGeometry(geometry) : new WireframeGeometry(geometry),0xffcc55);
      geometry.dispose();
      line.position.copy(p.center);
      line.quaternion.copy(p.rotation);
      line.scale.copy(p.size);
    }
    if (batch) {
      const button=document.createElement("button"),extra=document.createElement("span");
      button.textContent=part.name+" → "+fit.best.type;
      extra.textContent="+"+percent(delta);
      button.append(extra);
      button.title=part.meshName+" · Inspect this fit";
      button.onclick=()=>focus(part.id);
      proposals.append(button);
    } else status.textContent=(parts.length===1 ? parts[0].type : parts.length+" boxes")+" · "+percent(delta)+" extra volume";
    return colliderDraft(part.name,parts,names);
  }
  function preview() {
    clear();
    selected=list.value;
    const batch=selected===all;
    current=batch ? qualifying : rows.filter(r=>r.part.id===selected);
    mode.parentElement.hidden=batch || !current.length;
    proposals.hidden=!batch;
    status.textContent=batch ? current.length+" suggested changes" : "";
    draft.value=current.map(row=>showRow(row,batch)).join("\n\n");
    const part=!batch && current[0]?.part;
    note.textContent=(part?.kinematic ? "Kinematic mesh. " : "")+(part?.hullCollider ? "Hull collider. " : "")+
      (batch ? "Showing all single primitives within tolerance, including hidden matches. " : "")+
      "Check bindings and layers before registering the draft with ColliderN and updating NumberOfColliders.";
    for (const node of panel.querySelectorAll<HTMLElement>(".fit-buttons,textarea,#fit-copy,#fit-note")) node.hidden=!current.length;
    draw();
  }
  function update() {
    const visible=hideMatches.checked ? rows.filter(({fit,part})=>!fit.nearPerfect || !suggestedPrimitive(fit.best.type,part.scale)) : rows;
    const limit=tolerance.valueAsNumber/100;
    qualifying=rows.filter(r=>r.fit.delta<=limit+1e-10);
    summary.textContent=!rows.length ? "No usable mesh colliders." :
      qualifying.length+" of "+rows.length+" within "+percent(limit);
    message.textContent=(visible.length<rows.length ? (rows.length-visible.length)+" near-perfect matches hidden from the list. " : "")+
      "Compared with convex mesh volume."+(skipped ? " "+skipped+" unavailable, flat or too large." : "");
    controls.hidden=!rows.length;
    const batch=new Option("All qualifying meshes ("+qualifying.length+")",all);
    list.replaceChildren(batch,...visible.map(({part,fit})=>new Option(part.name+" · "+fit.best.type+" +"+percent(fit.delta),part.id)));
    if (!visible.length) list.prepend(new Option("All individual matches hidden",""));
    if (selected===all || visible.some(r=>r.part.id===selected)) list.value=selected;
    else if (visible.length) list.value=visible[0].part.id;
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
    window.setTimeout(()=>button.textContent="Copy draft",1500);
  };
  function reset(error?:string) {
    window.clearTimeout(pending);
    pending=undefined;
    clear();
    rows=[];qualifying=[];skipped=0;
    summary.textContent=error || "Loading model…";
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
    scan(parts:EntityPart[],surfaces:Map<string,Mesh>) {
      reset();
      names=parts.map(p=>p.name);
      const targets=parts.filter(p=>p.meshCollider && !p.primitive && p.meshName);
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
