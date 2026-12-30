import type { colliderInspector } from "./collider-inspector";
import { visibleRoutePoints } from "./entity-model";
import { Matrix4, Raycaster, Vector2, Vector3, type Object3D, type PerspectiveCamera } from "three";
import { previewLayer } from "./preview-display";
import type { EntityPart, EntityObject } from "./entity-model";
import {objectColor,type PreviewColor} from "./preview-colors";
import { isPlacementField,type IniSource } from "./ini";
import {particleDetails,type EntityEmitter} from "./entity-particles";

type Inspectable = EntityPart | EntityObject | EntityEmitter;

export function sourceLocation(source: IniSource, documentUri: string) {
  const line="line "+(source.line+1);
  if (source.uri===documentUri) return line;
  const file=decodeURIComponent(new URL(source.uri).pathname.split("/").pop());
  return file+" · "+line;
}

function geometryLabel(part: EntityPart) {
  if (!part.collider) return "Mesh="+(part.meshName || "Dummy");
  if (part.primitive) return part.primitive === "sphere" ? "Sphere" : "Box";
  return part.meshName ? "Mesh · "+part.meshName : "Mesh";
}

const hoverPriority: Record<PreviewColor,number> = { weapon:0, sensor:2, flight:2, magazine:2, object:2, hull:3, unassigned:4, collider:4 };

// Three returns triangles nearest first. A stable sort keeps that order within a priority.
export function hoverStack(hits: readonly {object:Object3D}[], parts: ReadonlyMap<string,Inspectable>, emitter?:Inspectable): Inspectable[] {
  const ranked = new Map<Inspectable,number>();
  let mesh: Inspectable;
  for (const {object} of hits) {
    const part = parts.get(object.userData.partId);
    if (!part || ranked.has(part)) continue;
    const role: PreviewColor = object.userData.previewRole;
    if (role) {
      // Flight overlays are drawn over the deck, including its system colliders.
      const priority=object.userData.deckPoint ? -2 : object.userData.routeKind ? -1 :
        object.userData.deckZone==="Deck" ? 6 : object.userData.deckZone ? 2.5 : hoverPriority[role];
      ranked.set(part,priority);
    }
    else mesh ??= part;
  }
  // Emitter bounds and trails can cover a whole mast. Keep precise markers reachable.
  if (emitter) ranked.set(emitter,2.25);
  if (!ranked.size) return mesh ? [mesh] : [];
  return [...ranked.entries()].sort((a,b)=>a[1]-b[1]).map(([part])=>part);
}

// Flight paths can render a single pixel wide. Measure pointer distance in CSS
// pixels so the target stays usable when orbiting below deck or fitting a circuit.
export function nearbyFlightWidgets(widgets:Iterable<Object3D>, parts:ReadonlyMap<string,Inspectable>, camera:PerspectiveCamera,
  pointer:Vector2, width:number, height:number) {
  const hits:{object:Object3D; pixels:number; depth:number}[]=[];
  const view=new Matrix4(), a=new Vector3(), b=new Vector3(), start=new Vector3(), end=new Vector3();
  const clip=(z:number)=>Math.max(-camera.far,Math.min(-camera.near,z));
  for (const object of widgets) {
    const {deckPoint,routeKind,partId}=object.userData;
    if (!(deckPoint || routeKind) || !object.layers.isEnabled(routeKind ? previewLayer.route : previewLayer.widget)) continue;
    const obj=parts.get(partId);
    if (!obj || !("group" in obj)) continue;
    view.multiplyMatrices(camera.matrixWorldInverse,object.parent.matrixWorld);
    const points=visibleRoutePoints(obj.route) ?? [obj.position];
    let pixels=Infinity, depth=Infinity;
    for (let i=0;i<points.length;i++) {
      const [x,y,z]=points[i];
      b.set(-x,y,z).applyMatrix4(view);
      if (i===0) a.copy(b);
      if (Math.min(a.z,b.z)<=-camera.near && Math.max(a.z,b.z)>=-camera.far) {
        const dz=b.z-a.z;
        start.lerpVectors(a,b,dz ? (clip(a.z)-a.z)/dz : 0).applyMatrix4(camera.projectionMatrix);
        end.lerpVectors(a,b,dz ? (clip(b.z)-a.z)/dz : 1).applyMatrix4(camera.projectionMatrix);
        const ax=(start.x-pointer.x)*width/2, ay=(start.y-pointer.y)*height/2;
        const dx=(end.x-start.x)*width/2, dy=(end.y-start.y)*height/2;
        const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy || 1)));
        const distance=Math.hypot(ax+t*dx,ay+t*dy);
        if (distance<pixels) { pixels=distance; depth=-Math.max(a.z,b.z); }
      }
      a.copy(b);
    }
    if (pixels<=5) hits.push({object,pixels,depth});
  }
  return hits.sort((a,b)=>a.pixels-b.pixels || a.depth-b.depth);
}

export function inspectEntity(canvas: HTMLCanvasElement, camera: PerspectiveCamera, model: () => Object3D, widgets:()=>Iterable<Object3D>, open: (id: string | string[]) => void,
  select: (id: string) => void, highlight: (ids:string[])=>void, inMode: (id:string)=>boolean,
  particleAt:(pointer:Vector2,width:number,height:number)=>string | undefined,fit?:ReturnType<typeof colliderInspector>) {
  const tip = document.querySelector<HTMLElement>("#part-tip");
  const parts = new Map<string,Inspectable>();
  const ray = new Raycaster(), pointer = new Vector2();
  ray.layers.enable(previewLayer.collider);
  ray.layers.enable(previewLayer.widget);
  ray.layers.enable(previewLayer.route);
  ray.layers.enable(previewLayer.zone);
  const modifier = /Mac/i.test(navigator.platform) ? "⌘" : "Ctrl";
  const openHint = modifier+"+click to open INI";
  let scheduled = 0, press: PointerEvent;
  let documentUri: string;

  function owners(part:Inspectable) {
    return ("referencedBy" in part ? part.referencedBy || [] : []).map(name=>parts.get("object:"+name.toLowerCase()))
      .filter((owner):owner is EntityObject=>!!owner && "group" in owner && inMode(owner.id))
      .sort((a,b)=>hoverPriority[objectColor(a.group)]-hoverPriority[objectColor(b.group)]);
  }
  function targetId(hits:Inspectable[],shift:boolean) {
    if (fit) return shift ? hits.find(part=>"collider" in part && !part.collider)?.id : hits[0]?.id;
    if (shift) return hits.find(part=>"collider" in part && part.collider)?.id;
    const first=hits[0];
    if (!first) return;
    const targets=owners(first);
    return targets.length>1 ? targets.map(part=>part.id) : targets[0]?.id ?? first.id;
  }
  function hint(hits:Inspectable[]) {
    if (fit && fit.details.has(hits[0]?.id)) return modifier+"+click to open collider"+(hits.length>1 ? " · Shift+click to open visual mesh" : "");
    const action=!fit && hits[0] && owners(hits[0]).length>1 ? modifier+"+click to choose system" : openHint;
    if (!hits.some(part=>"collider" in part && part.collider)) return action;
    return action+" · Shift+click: collider";
  }
  function arcText(obj:EntityObject) {
    return [obj.viewArcs && "ViewArcs="+obj.viewArcs,obj.firingArcs && "FiringArcs="+obj.firingArcs,obj.elevationArc && "ElevationArc="+obj.elevationArc].filter(Boolean);
  }

  function description(part: Inspectable) {
    const {source} = part;
    if ("systems" in part) return [part.name,part.resource,particleDetails(part),source && sourceLocation(source,documentUri)].filter(Boolean).join("\n");
    const label=source.detail || ("group" in part ? part.system : undefined);
    const detail = "group" in part ? [isPlacementField(part.placement.split("=",1)[0]) ? "" : part.placement,...arcText(part)]
      .filter(line=>line && line.replace(/\s/g,"")!==label?.replace(/\s/g,"")).join("\n") :
      geometryLabel(part);
    const references = "referencedBy" in part ? part.referencedBy?.filter(name=>inMode("object:"+name.toLowerCase())) : [];
    const usedBy = references?.length ? ["Used by "+references.map(name=>{
      const owner = parts.get("object:"+name.toLowerCase());
      return owner && "group" in owner ? [owner.system ? name+" ("+owner.system+")" : name,...arcText(owner)].join("\n") : name;
    }).join(", ")] : [];
    return [["["+(part.id === "models" ? source.header : part.name)+"]",label].filter(Boolean).join(" "), detail,"inactiveReason" in part && part.inactiveReason,fit?.details.get(part.id),...usedBy,
      sourceLocation(source,documentUri)].filter(Boolean).join("\n");
  }
  function hitsAt(event: MouseEvent) {
    if (!parts.size || !model()) return [];
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX-rect.left)/rect.width*2-1, 1-(event.clientY-rect.top)/rect.height*2);
    const emitter=fit ? undefined : parts.get(particleAt(pointer,rect.width,rect.height));
    ray.setFromCamera(pointer,camera);
    ray.params.Line.threshold = 0;
    const exact=ray.intersectObject(model(),true).filter(({object})=>{
      for (let node=object;node;node=node.parent) if (!node.visible) return false;
      return true;
    });
    if (fit) {
      const collider=parts.get(fit.pick(ray,rect.height));
      const visual=exact.map(({object})=>parts.get(object.userData.partId))
        .find(part=>part && "collider" in part && !part.collider);
      return [collider,visual].filter(Boolean);
    }
    if (exact.some(({object})=>object.userData.deckPoint || object.userData.routeKind)) return hoverStack(exact,parts,emitter);
    return hoverStack([...nearbyFlightWidgets(widgets(),parts,camera,pointer,rect.width,rect.height),...exact],parts,emitter);
  }
  let hovered: PointerEvent, stack: Inspectable[] = [], pressedId: string;
  function hide() {
    hovered=undefined;
    stack=[];
    cancelAnimationFrame(scheduled);
    tip.hidden = true;
    canvas.classList.remove("source-link");
    highlight([]);
  }
  canvas.addEventListener("pointermove",event=>{
    cancelAnimationFrame(scheduled);
    if (event.buttons || !parts.size) { hide(); return; }
    scheduled = requestAnimationFrame(()=>{
      const hits = hitsAt(event);
      if (!hits.length) { hide(); return; }
      if (hovered && stack[0] && hits.length===stack.length && stack.every(part=>hits.includes(part))) {
        const index=hits.indexOf(stack[0]);
        hits.push(...hits.splice(0,index));
      }
      hovered=event;
      stack=hits;
      show(event,hits);
    });
  });
  function show(event:PointerEvent,hits:Inspectable[]) {
    highlight("collider" in hits[0] && hits[0].collider ? hits.filter(part=>"collider" in part && part.collider).map(part=>part.id) : [hits[0].id]);
    const cycle=!fit && hits.length>1 ? "[ / ] Cycle "+hits.length+" parts\n" : "";
    tip.textContent = hits.map(description).join("\n\n")+"\n"+cycle+hint(hits);
    tip.scrollTop = 0;
    tip.hidden = false;
    tip.style.left = Math.max(0,Math.min(event.clientX+12,innerWidth-tip.offsetWidth))+"px";
    tip.style.top = Math.max(0,Math.min(event.clientY+14,innerHeight-tip.offsetHeight))+"px";
    canvas.classList.toggle("source-link", !!((event.ctrlKey || event.metaKey || event.shiftKey) && targetId(hits,event.shiftKey)));
  }
  window.addEventListener("keydown",event=>{
    if (!hovered || fit || stack.length<2 || event.ctrlKey || event.metaKey || event.altKey ||
        event.defaultPrevented || (event.key!=="[" && event.key!=="]") ||
        (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]"))) return;
    event.preventDefault();
    if (event.key==="]") stack.push(stack.shift());
    else stack.unshift(stack.pop());
    show(hovered,stack);
  });
  canvas.addEventListener("wheel",event=>{
    if (tip.hidden || !event.altKey || tip.scrollHeight <= tip.clientHeight) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? tip.clientHeight : 1;
    tip.scrollTop += event.deltaY * step;
  },{capture:true,passive:false});
  canvas.addEventListener("pointerleave",hide);
  canvas.addEventListener("pointercancel",()=>{press=undefined;hide();});
  canvas.addEventListener("pointerdown",event=>{
    pressedId=hovered && Math.hypot(event.clientX-hovered.clientX,event.clientY-hovered.clientY)<=2 ? stack[0]?.id : undefined;
    hide(); press=undefined;
    if (event.button !== 0) return;
    press=event;
    if ((event.ctrlKey || event.metaKey || event.shiftKey) && targetId(hitsAt(event),event.shiftKey)) event.stopImmediatePropagation();
  },true);
  canvas.addEventListener("click",event=>{
    if (event.button !== 0 || !press || Math.hypot(press.clientX-event.clientX,press.clientY-event.clientY)>4) return;
    // The click event can round CSS coordinates that pointerdown preserved.
    const hits=hitsAt(press);
    const index=hits.findIndex(hit=>hit.id===pressedId);
    if (index>0) hits.push(...hits.splice(0,index));
    const part=hits[0];
    press=undefined;
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      const id=targetId(hits,event.shiftKey);
      if (id) { select(event.shiftKey && typeof id==="string" ? id : part.id); open(id); }
    }
    else if (fit) fit.inspect(part?.id);
    else select(part?.id);
  });
  return {
    setParts(next: Inspectable[], uri: string) {
      documentUri=uri;
      hide(); press=undefined; parts.clear();
      for (const part of next) if (part.source) parts.set(part.id,part);
    },
    link(label: HTMLElement, id: string) {
      const part=parts.get(id);
      if (!part) return;
      label.tabIndex=0;
      label.dataset.partId=id;
      label.title=description(part)+"\n"+hint([part]);
      if (("collider" in part && part.collider) || "group" in part) {
        label.addEventListener("pointerenter",()=>highlight([id]));
        label.addEventListener("pointerleave",()=>highlight([]));
        label.addEventListener("focus",()=>highlight([id]));
        label.addEventListener("blur",()=>highlight([]));
      }
      function navigate(event:MouseEvent | KeyboardEvent) {
        const current=parts.get(id);
        if (!current || !(event.ctrlKey || event.metaKey || event.shiftKey) || event.target instanceof HTMLInputElement) return;
        const target=targetId([current],event.shiftKey);
        if (!target) return;
        event.preventDefault(); event.stopImmediatePropagation(); open(target);
      }
      label.addEventListener("click",navigate);
      label.addEventListener("keydown",event=>{
        if (event.key === "Enter") navigate(event);
      });
    },
    refreshLinks(root:HTMLElement) {
      for (const label of root.querySelectorAll<HTMLElement>("[data-part-id]")) {
        const part=parts.get(label.dataset.partId);
        if (part) label.title=description(part)+"\n"+hint([part]);
      }
    },
    hide
  };
}
