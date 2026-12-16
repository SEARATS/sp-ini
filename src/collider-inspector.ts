import {BoxGeometry,EdgesGeometry,LineBasicMaterial,LineSegments,Scene,SphereGeometry,WireframeGeometry,
  type BufferGeometry,type Camera,type Group,type Mesh,type WebGLRenderer} from "three";
import {colliderDraft,colliderFit,type ColliderFit} from "./collider-fit";
import type {EntityPart} from "./entity-model";

type Row={part:EntityPart;surface:Mesh;fit:ColliderFit};
const percent=(n:number)=>n.toLocaleString(undefined,{style:"percent",maximumFractionDigits:2});
const cache=new WeakMap<BufferGeometry,ColliderFit|undefined>();

export function colliderInspector(draw:()=>void,frame:(node:Group)=>void) {
  const panel=document.getElementById("collider-fit");
  if (!panel) return;
  const summary=panel.querySelector("#fit-summary"),message=panel.querySelector("output");
  const list=panel.querySelector<HTMLSelectElement>("#fit-target"),mode=panel.querySelector<HTMLSelectElement>("#fit-mode");
  const tolerance=panel.querySelector<HTMLInputElement>("#fit-tolerance");
  const draft=panel.querySelector("textarea"),controls=panel.querySelector<HTMLElement>("#fit-controls");
  const status=panel.querySelector<HTMLElement>("#fit-change"),note=panel.querySelector<HTMLElement>("#fit-note");
  const showSource=panel.querySelector<HTMLInputElement>("#fit-source"),showFit=panel.querySelector<HTMLInputElement>("#fit-result");
  const overlay=new Scene();
  overlay.matrixAutoUpdate=false;
  let rows:Row[]=[],names:string[]=[],pending:number,skipped=0,selected:string;
  let current:Row;
  function clear() {
    for (const item of overlay.children) {
      const line=item as LineSegments<BufferGeometry,LineBasicMaterial>;
      line.geometry.dispose();
      line.material.dispose();
    }
    overlay.clear();
    current=undefined;
  }
  function wire(geometry:BufferGeometry,color:number) {
    const line=new LineSegments(geometry,new LineBasicMaterial({color,depthTest:false,depthWrite:false}));
    line.renderOrder=overlay.children.length;
    overlay.add(line);
    return line;
  }
  function preview() {
    clear();
    if (!rows.length) return;
    current=rows.find(r=>r.part.id===list.value) ?? rows[0];
    const {part,surface,fit}=current;
    selected=part.id;
    const {parts,delta}=mode.value==="single" ? {parts:[fit.best],delta:fit.delta} : fit.split(Number(mode.value));
    if (showSource.checked) wire(new EdgesGeometry(surface.geometry,1),0x51caff);
    if (showFit.checked) for (const p of parts) {
      const geometry=p.type==="Box" ? new BoxGeometry() : new SphereGeometry(.5,16,12);
      const line=wire(p.type==="Box" ? new EdgesGeometry(geometry) : new WireframeGeometry(geometry),0xffcc55);
      geometry.dispose();
      line.position.copy(p.center);
      line.quaternion.copy(p.rotation);
      line.scale.copy(p.size);
    }
    status.textContent=(parts.length===1 ? parts[0].type : parts.length+" boxes")+" · "+percent(delta)+" extra volume";
    note.textContent=(part.kinematic ? "Kinematic mesh. " : "")+(part.hullCollider ? "Hull collider. " : "")+
      "Primitive hitboxes use a separate list. Check bindings and layers before registering these sections with ColliderN and updating NumberOfColliders.";
    draft.value=colliderDraft(part.name,parts,names);
    draw();
  }
  function update() {
    const limit=tolerance.valueAsNumber/100;
    const count=rows.filter(r=>r.fit.delta<=limit+1e-10).length;
    summary.textContent=!rows.length ? "No usable mesh colliders." : count+" of "+rows.length+" within "+percent(limit);
    message.textContent="Compared with convex mesh volume."+(skipped ? " "+skipped+" unavailable, flat or too large." : "");
    controls.hidden=!rows.length;
    list.replaceChildren(...rows.map(({part,fit})=>new Option(part.name+" · "+fit.best.type+" +"+percent(fit.delta),part.id)));
    if (rows.some(r=>r.part.id===selected)) list.value=selected;
    preview();
  }
  for (const input of [list,mode,showSource,showFit]) input.onchange=preview;
  tolerance.oninput=()=>{
    panel.querySelector("#fit-limit").textContent=tolerance.value+"%";
    update();
  };
  panel.querySelector<HTMLButtonElement>("#fit-frame").onclick=()=>{if (current) frame(current.surface.parent as Group);};
  panel.querySelector<HTMLButtonElement>("#fit-copy").onclick=async event=>{
    const button=event.currentTarget as HTMLButtonElement;
    try {await navigator.clipboard.writeText(draft.value);button.textContent="Copied";}
    catch {draft.focus();draft.select();button.textContent="Press Ctrl+C";}
    window.setTimeout(()=>button.textContent="Copy draft",1500);
  };
  function reset(error?:string) {
    window.clearTimeout(pending);
    clear();
    rows=[];skipped=0;
    summary.textContent=error || "Loading model…";
    message.textContent="";
    controls.hidden=true;
    list.replaceChildren();
    draft.value="";
  }
  return {
    panel,reset,
    focus(id:string) {
      selected=id;
      mode.value="single";
      showSource.checked=showFit.checked=true;
      if (list.options.length && rows.some(r=>r.part.id===id)) {
        list.value=id;
        preview();
      }
    },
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
        update();
      }
      pending=window.setTimeout(step,0);
    },
    render(renderer:WebGLRenderer,camera:Camera) {
      if (!current || !overlay.children.length) return;
      overlay.matrix.copy(current.surface.matrixWorld);
      overlay.matrixWorldNeedsUpdate=true;
      renderer.render(overlay,camera);
    }
  };
}
