import {transform} from "./entity-viewer";
import {mirrorPose} from "./mirror";
import {Mesh,MathUtils,Scene,type Group,type PerspectiveCamera,type WebGLRenderer} from "three";
import {TransformControls,type TransformControlsMode} from "three/examples/jsm/controls/TransformControls.js";
import type {EntityPart} from "./entity-model";
import type {TransformPatch} from "./submodel-edits";

const names={translate:"Position",rotate:"Rotation",scale:"Scale"} as const;
type Pose=Pick<EntityPart,"position"|"rotation"|"scale">;
function pose(part:Pose):Pose {
  return {position:[...part.position],rotation:[...part.rotation],scale:[...part.scale]};
}
// Store one snapshot per gesture, never one per pointer movement.
export class TransformHistory {
  private past:Pose[]=[];
  private future:Pose[]=[];
  private start?:Pose;
  begin(value:Pose) {this.start??=pose(value);}
  finish(value:Pose) {
    const start=this.start;
    this.start=undefined;
    if (!start || (["position","rotation","scale"] as const).every(k=>start[k].every((v,i)=>v===value[k][i]))) return;
    this.past.push(start);
    if (this.past.length>100) this.past.shift();
    this.future=[];
  }
  step(value:Pose,redo:boolean) {
    this.finish(value);
    const next=(redo?this.future:this.past).pop();
    if (next) (redo?this.past:this.future).push(pose(value));
    return next;
  }
}

function show(node:Group,p:Pose) {
  transform(node,p.position,p.rotation);
  node.scale.fromArray(p.scale);
  node.updateMatrixWorld(true);
}

export function localValues(node:Pick<Group,"position"|"rotation"|"scale">,mode:TransformControlsMode) {
  const {position:p,rotation:r,scale:s}=node;
  return mode==="translate"?[-p.x,p.y,p.z]:mode==="rotate"?
    [r.x,-r.y,-r.z].map(MathUtils.radToDeg):[s.x,s.y,s.z];
}

export function submodelEditor(camera:PerspectiveCamera,canvas:HTMLCanvasElement,
  render:()=>void,orbit:(enabled:boolean)=>void,playback:()=>void,
  select:(id:string)=>void,frame:(node:Group)=>void,send:(message:unknown)=>void) {
  const panel=document.getElementById("transform");
  if (!panel) return;
  const toggle=document.querySelector<HTMLButtonElement>("#edit-part");
  const body=document.getElementById("edit-panel");
  const target=document.querySelector<HTMLSelectElement>("#edit-target");
  const note=document.getElementById("edit-note");
  const apply=document.querySelector<HTMLButtonElement>("#apply-part");
  const reset=document.querySelector<HTMLButtonElement>("#reset-part");
  const mirror=document.querySelector<HTMLSelectElement>("#mirror-axis");
  const copy=document.querySelector<HTMLButtonElement>("#mirror-copy");
  let ghost:Mesh;
  function clearMirror() {
    ghost?.removeFromParent();
    ghost=undefined;
    mirror.value="";
    copy.disabled=true;
  }
  mirror.onchange=()=>{
    ghost?.removeFromParent();
    ghost=undefined;
    const node=nodes.get(current?.id);
    const mesh=node?.children.find(c=>c instanceof Mesh && c.userData.partId===current.id) as Mesh;
    if (mesh && mirror.value && !mirror.disabled) {
      ghost=mesh.clone(false);
      ghost.raycast=()=>{};
      const reflected=mirrorPose(current,Number(mirror.value));
      transform(ghost,reflected.position,reflected.rotation);
      ghost.scale.fromArray(reflected.scale);
      node.parent.add(ghost);
    }
    copy.disabled=!ghost;
    render();
  };
  copy.onclick=()=>{
    if (!ghost || waiting || copy.disabled) return;
    const mirrorAxis=Number(mirror.value);
    waiting=true;
    refresh();
    send({type:"editTransform",version,id:current.id,mirrorAxis});
  };
  const tools=Array.from(panel.querySelectorAll<HTMLButtonElement>("[data-tool]"));
  const overlay=new Scene();
  const gizmo=new TransformControls(camera,canvas);
  gizmo.setSize(.77);
  gizmo.enabled=false;
  overlay.add(gizmo.getHelper());
  let navigating=false,enabled=false,waiting=false,version:number,mode:TransformControlsMode="translate";
  let parts=new Map<string,EntityPart>(),nodes:Map<string,Group>;
  let current:EntityPart,draft:Pose,history:TransformHistory;
  const key=()=>mode==="translate"?"position":mode==="rotate"?"rotation":"scale";
  function patch() {
    const changes:TransformPatch={};
    if (current) for (const [field,label] of [["position","Position"],["rotation","Rotation"],["scale","Scale"]] as const) {
      if (draft[field].some((v,i)=>v!==current[field][i])) changes[label]=draft[field];
    }
    return changes;
  }
  function refresh() {
    const dirty=Object.keys(patch()).length>0;
    const valid=inputs.every(input=>input.validity.valid);
    mirror.disabled=!current || !!current.inheritedKeys || current.collider || !current.meshName || dirty || !valid || waiting;
    if (mirror.disabled) clearMirror();
    mirror.title=current?.inheritedKeys ? "Mirroring requires a complete local section" : mirror.disabled ? "Apply or reset edits and select a mesh first" : "Reflect across the parent origin";
    apply.disabled=!dirty || !valid || waiting;
    reset.disabled=(!dirty && valid) || waiting;
    target.disabled=dirty || waiting || !valid;
    note.textContent=waiting?"Updating preview…":!valid?"Enter a number for each axis.":
      navigating?"Drag to orbit · Scroll to zoom":mode==="translate"?"Position in parent coordinates":mode==="rotate"?"Local rotation in degrees":current.collider?"Collider size in model units":"Local scale · 1 = original size";
  }
  const inputs=["X","Y","Z"].map((axis,i)=>{
    const label=document.createElement("label"),input=document.createElement("input");
    label.textContent=axis;
    input.type="number";input.step="any";input.required=true;
    input.addEventListener("blur",()=>{if (current) history.finish(draft);});
    input.addEventListener("input",()=>{
      if (!current || waiting) return;
      if (input.validity.valid) {
        history.begin(draft);
        draft[key()][i]=input.valueAsNumber;
        show(nodes.get(current.id),draft);
        render();
      }
      refresh();
    });
    label.append(input);
    document.getElementById("edit-values").append(label);
    return input;
  });
  function sync() {
    inputs.forEach((input,i)=>{
      input.value=String(draft[key()][i]);
      input.setAttribute("aria-label",names[mode]+" "+"XYZ"[i]);
    });
    refresh();
  }
  function detach() {
    clearMirror();
    if (gizmo.dragging) {gizmo.reset();gizmo.dragging=false;}
    gizmo.detach();
    gizmo.enabled=false;
    orbit(true);
    if (current && nodes?.has(current.id)) show(nodes.get(current.id),current);
    current=undefined;
  }
  function choose(id:string) {
    if (panel.hidden || !enabled || !parts.has(id) || current?.id===id) return;
    detach();
    current=parts.get(id);
    history=new TransformHistory();
    target.value=id;
    draft=pose(current);
    const node=nodes.get(id);
    show(node,draft);
    gizmo.enabled=!navigating;
    gizmo.attach(node);
    gizmo.getHelper().visible=!navigating;
    sync();
    render();
  }
  function activate(on:boolean) {
    enabled=on;
    toggle.setAttribute("aria-pressed",String(on));
    body.hidden=!on;
    if (on) {
      choose(target.value);
      select(target.value);
    } else detach();
    playback();
    render();
  }
  toggle.onclick=()=>{
    if (enabled && target.disabled) {note.textContent="Apply or reset before leaving edit mode.";return;}
    activate(!enabled);
  };
  target.onchange=()=>{choose(target.value);select(target.value);};
  const viewButton=document.getElementById("edit-view");
  const frameButton=document.getElementById("edit-frame");
  function setTool(tool:TransformControlsMode | "view") {
    if (!current || waiting || gizmo.dragging) return;
    navigating=tool==="view";
    if (tool!=="view") {
      mode=tool;
      gizmo.setMode(mode);
      gizmo.setSpace(mode==="translate"?"world":"local");
    }
    gizmo.enabled=!navigating;
    gizmo.getHelper().visible=!navigating;
    document.getElementById("edit-values").hidden=navigating;
    viewButton.setAttribute("aria-pressed",String(navigating));
    for (const button of tools) button.setAttribute("aria-pressed",String(button.dataset.tool===tool));
    sync();
    render();
  }
  for (const button of tools) button.onclick=()=>setTool(button.dataset.tool as TransformControlsMode);
  viewButton.onclick=()=>setTool("view");
  frameButton.onclick=()=>{
    if (current && !waiting && !gizmo.dragging) frame(nodes.get(current.id));
  };
  const shortcuts=new Map(Array.from(panel.querySelectorAll<HTMLButtonElement>("[aria-keyshortcuts]"),
    button=>[button.getAttribute("aria-keyshortcuts").toLowerCase(),button] as const));
  document.addEventListener("keydown",event=>{
    if (!enabled || panel.hidden || !current || waiting || gizmo.dragging || event.defaultPrevented ||
        event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest("input,textarea,select,[role=textbox]"))) return;
    const button=shortcuts.get(event.key.toLowerCase());
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) button.click();
  },true);
  function historyStep(redo:boolean) {
    if (!current || waiting || gizmo.dragging) return;
    const next=history.step(draft,redo);
    if (next) {
      draft=next;
      show(nodes.get(current.id),draft);
      sync();render();
    } else if (!inputs.every(i=>i.validity.valid)) sync();
    else if (Object.keys(patch()).length) note.textContent=redo?"No further changes to redo.":"No earlier changes to undo.";
    else send({type:"transformHistory",version,redo});
  }
  document.getElementById("undo-part").onclick=()=>historyStep(false);
  document.getElementById("redo-part").onclick=()=>historyStep(true);
  document.addEventListener("keydown",event=>{
    if (!enabled || panel.hidden || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    if (event.target instanceof HTMLInputElement && !inputs.includes(event.target)) return;
    const key=event.key.toLowerCase();
    if (key!=="z" && key!=="y") return;
    event.stopImmediatePropagation();
    event.preventDefault();
    historyStep(key==="y" || event.shiftKey);
  },true);
  reset.onclick=()=>{
    history.begin(draft);
    draft=pose(current);
    history.finish(draft);
    show(nodes.get(current.id),draft);
    sync();render();
  };
  apply.onclick=()=>{
    if (!current || apply.disabled) return;
    waiting=true;
    refresh();
    send({type:"editTransform",id:current.id,version,patch:patch()});
  };
  panel.addEventListener("keydown",event=>{
    if (event.key==="Enter" && event.target instanceof HTMLInputElement) apply.click();
  });
  document.addEventListener("keydown",event=>{
    if (!enabled || panel.hidden || event.key!=="Escape" || event.target instanceof HTMLInputElement && !inputs.includes(event.target)) return;
    event.stopImmediatePropagation();
    if (waiting) return;
    if (gizmo.dragging) gizmo.reset();
    else if (!reset.disabled) reset.click();
    else activate(false);
  },true);
  gizmo.addEventListener("mouseDown",()=>history.begin(draft));
  gizmo.addEventListener("mouseUp",()=>history.finish(draft));
  gizmo.addEventListener("dragging-changed",event=>orbit(!event.value));
  gizmo.addEventListener("change",()=>{if (gizmo.object) render();});
  gizmo.addEventListener("objectChange",()=>{
    if (!current) return;
    const values=localValues(gizmo.object,mode);
    if (!values.every(Number.isFinite)) {show(nodes.get(current.id),draft);return;}
    values.forEach((v,i)=>draft[key()][i]=Number(v.toFixed(7)));
    sync();
  });
  // A handle click belongs to the gizmo even when the pointer barely moved.
  let handle=false;
  canvas.addEventListener("pointerdown",()=>{handle=gizmo.dragging;});
  canvas.addEventListener("click",event=>{if (handle) {event.stopImmediatePropagation();handle=false;}},true);
  canvas.addEventListener("pointercancel",()=>{if (gizmo.dragging) {gizmo.reset();gizmo.dragging=false;}});
  return {
    get editing(){return enabled;},
    suspend(on:boolean) {if (ghost) ghost.visible=!on;gizmo.enabled=!on && enabled && !!current && !navigating;},
    render(renderer:WebGLRenderer) {
      if (!enabled || !current) return;
      renderer.clearDepth();
      renderer.render(overlay,camera);
    },
    pick(id:string) {
      if (panel.hidden) return true;
      if (!enabled) {if (parts.has(id)) target.value=id;return true;}
      if (current?.id===id) return true;
      if (target.disabled) {note.textContent="Apply or reset before switching parts.";return false;}
      if (!parts.has(id)) return false;
      choose(id);
      return true;
    },
    loading(){
      panel.hidden=true;detach();parts.clear();waiting=false;
    },
    failed(message:string){waiting=false;refresh();note.textContent=message;},
    ready(serial:number,allowed:string[],all:EntityPart[],groups:Map<string,Group>,selected:string) {
      version=serial;nodes=groups;
      const ids=new Set(allowed);
      parts=new Map(all.filter(p=>ids.has(p.id) && groups.has(p.id)).map(p=>[p.id,p]));
      const last=target.value;
      target.replaceChildren();
      for (const collider of [false,true]) {
        const group=document.createElement("optgroup");
        group.label=collider?"Colliders":"Submodels";
        for (const part of parts.values()) if (!!part.collider===collider)
          group.append(new Option(part.name+(collider ? " · "+(part.primitive==="box"?"Box":"Sphere") : ""),part.id));
        if (group.childElementCount) target.append(group);
      }
      panel.hidden=!parts.size;
      if (!parts.size) {if (enabled) activate(false);return;}
      target.value=parts.has(selected)?selected:parts.has(last)?last:target.options[0].value;
      if (enabled) {choose(target.value);select(target.value);}
    }
  };
}
