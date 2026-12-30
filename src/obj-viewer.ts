import {capturePreview,clearance} from "./preview-measure";
import {waitForTextures} from "./entity-viewer";
import {kitDrop} from "./kit-drop";
import {screenshotControls} from "./screenshot-camera";
import {colliderInspector} from "./collider-inspector";
import {clipTime,clipTimeline,previewClips,toggleClip} from "./preview-clips";
import {hullLift} from "./hull-lift";
import {PlaneGeometry,DoubleSide} from "three";
import {updatedParts} from "./preview-transforms";
import {submodelEditor} from "./submodel-editor";
import {editTaxiways} from "./taxi-editor";
import type {TaxiLayout} from "./taxiways";
import "./obj-viewer.css";
import {perspectiveFitDistance,placeOrbitCamera,saveOrbit} from "./preview-camera";
import type { ModelSourceChoice } from "./entity-resources";
import { previewFbx } from "./fbx-scene";
import { loadObjDiffuseMaps, previewObj } from "./obj-geometry";
import { isMissingTextureColor, markMissingMaps, type MissingTextureColor } from "./missing-textures";
import { objLayout, type OutlineNode, type PreviewPart } from "./model-outline";
import { meshFlagMatcher } from "./mesh-flags";
import { orderedSiblings } from "./mesh-order";
import { meshMoveButtons } from "./mesh-move-buttons";
import { colliderType, type MeshTags } from "./mesh-names";
import { applyDisplay, placeAircraftMarker, previewLayer, type DisplaySettings } from "./preview-display";
import { assembledEntity, bindEntitySpins, elevatorClips, entityBounds, entityGeometry, entityTexture, patchEntity, poseDoors, poseElevator } from "./entity-viewer";
import { doorDuration,type HangarDoors,type EntityObject,type EntityScene } from "./entity-model";
import { EntityStream } from "./entity-stream";
import { particlePreview,pickEmitter } from "./particle-preview";
import { DeckPlayback, FlightNetwork, type TrafficFilters } from "./flight-traffic";
import type { Craft } from "./flight-speeds";
import { entityModes, excludedOverlays, type EntityMode } from "./entity-mode";
import { previewColors, selectedWidgetColor, sensorArcColors, weaponArcColors } from "./preview-colors";
import { inspectEntity } from "./entity-inspect";
import {placeSystemArcs,systemArcs} from "./system-arcs";
import { Vector3, Texture, TextureLoader, Box3, BoxGeometry, Color, Group, LoadingManager, Mesh, MeshBasicMaterial, MeshPhongMaterial, SRGBColorSpace, PerspectiveCamera, Scene, Sphere, WebGLRenderer } from "three";
import { previewDaylight, fitEntityShadows, renderDaylight } from "./preview-lighting";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

type SavedDisplay = Partial<DisplaySettings> & {mode?: EntityMode; animations?:boolean; particles?:boolean; particleRenderMode?:"particles"|"widget"; hiddenEmitters?:string[]; particleTreeOpen?:boolean; aircraft?:boolean; trafficFilters?:TrafficFilters; elevatorPoses?:Record<string,string>; doorPoses?:Record<string,string>; hidden?: string[]; wireframe?: boolean; entity?: string; appearance?: string; loadout?:string; loadoutYear?:number; modelSources?:Record<string,string>};
declare function acquireVsCodeApi(): { postMessage(message: unknown): void; getState(): SavedDisplay | undefined; setState(value: SavedDisplay): void };
const vscode = acquireVsCodeApi();
const status = document.querySelector("[role=status]");
const fit = document.querySelector("button");
const canvas = document.querySelector("canvas");
const outline = document.querySelector<HTMLDetailsElement>("#outline");
const search = document.querySelector<HTMLInputElement>("#tree-search");
const priorExpansion = new Map<HTMLDetailsElement,boolean>();
function filterHierarchy() {
  if (!search) return;
  const query = search.value.trim().toLowerCase();
  const items = outline.querySelectorAll<HTMLLIElement>("li[data-search]");
  for (const item of Array.from(items).reverse()) {
    const branch = item.querySelector<HTMLDetailsElement>(":scope > details");
    const childMatches = branch?.querySelector(":scope > ul > li:not(.filtered-out):not([hidden])");
    item.classList.toggle("filtered-out", !item.dataset.search.includes(query) && !childMatches);
    if (!branch) continue;
    if (query && !priorExpansion.has(branch)) priorExpansion.set(branch,branch.open);
    branch.open = (query && !!childMatches) || (priorExpansion.get(branch) ?? branch.open);
  }
  if (!query) priorExpansion.clear();
}
search?.addEventListener("input", filterHierarchy);
search?.addEventListener("keydown", event => {
  if (event.key === "Escape" && search.value) {
    event.stopPropagation();
    search.value = "";
    filterHierarchy();
  }
});
const textureSelect = document.querySelector<HTMLSelectElement>("#missing-texture");
let missingTextureColor: MissingTextureColor = "grey";
textureSelect.onchange = () => vscode.postMessage({type:"setMissingTextureColor", value:textureSelect.value});
const scene = new Scene();
const sun = previewDaylight(scene);
const camera = new PerspectiveCamera(42, 1, 0.01, 10000);
const bounds = new Sphere();
let renderer, controls, model;
let editor:ReturnType<typeof submodelEditor>;
let taxi:ReturnType<typeof editTaxiways>,taxiData:TaxiLayout;
const objectLabels = new Map<string,HTMLElement>();
const trafficGroup=new Group(), tokenShape=new BoxGeometry();
const tokenMaterials={launch:new MeshBasicMaterial({color:0x66dcb1}),recovery:new MeshBasicMaterial({color:0xe1acfc})};
const noseMaterial=new MeshBasicMaterial({color:0x182026});
const activity=document.getElementById("flight-activity");
const craftLabels:Record<Craft,string>={vtol:"VTOL",stol:"STOL",helicopter:"Helo",plane:"Plane"};
scene.add(trafficGroup);
let network:FlightNetwork, traffic:DeckPlayback, layoutKey:string;
let connectedObjects:ReadonlySet<string>;
function trafficVisible() {
  return aircraftToggle.checked && (mode==="Everything" || mode==="Flight") && (!pickedObject || !hidden.has(pickedObject));
}
function drawTraffic(dt:number) {
  trafficGroup.visible=!!(traffic?.playable && trafficVisible());
  if (!trafficGroup.visible) {activity.hidden=true;return;}
  const root=active.view.nodes.get("models");
  if (!root) return;
  traffic.tick(dt);
  const flights=traffic.visibleFlights;
  while (trafficGroup.children.length<flights.length) {
    const cube=new Mesh(tokenShape,tokenMaterials.launch);
    cube.layers.set(previewLayer.aircraft);
    cube.renderOrder=15;
    const nose=new Mesh(tokenShape,noseMaterial);
    nose.layers.set(previewLayer.aircraft);
    nose.scale.set(0.48,0.025,0.12);
    nose.position.set(0,0.5,0.37);
    nose.renderOrder=16;
    cube.add(nose);
    trafficGroup.add(cube);
  }
  trafficGroup.children.forEach((child,i)=>{
    const cube=child as Mesh, flight=flights[i];
    cube.visible=!!flight && (flight.trip.operation==="recovery" || flight.returnTime===undefined);
    if (!flight) return;
    cube.material=tokenMaterials[flight.trip.operation];
    placeAircraftMarker(cube,root,flight.position,flight.heading);
  });
  activity.hidden=!traffic.focus || !flights.length;
  if (!activity.hidden) {
    const {craft,operation}=flights[0].trip;
    const text=craftLabels[craft]+" · "+(flights[0].holding ? "Holding" : operation==="launch" ? "Launch" : "Recovery");
    const name=flights[0].aircraft.name;
    const label=name ? text+" · "+name : text;
    if (activity.textContent!==label) activity.textContent=label;
  }
}
function focusTraffic() {
  if (!network || (pickedObject && !network.links.has(pickedObject) && !network.deck.spots.some(s=>"object:"+s.name===pickedObject))) traffic=undefined;
  else if (traffic?.focus!==pickedObject || traffic?.network!==network) traffic=new DeckPlayback(network,pickedObject,effectiveTrafficFilters());
  refreshConnections(true);
  drawTraffic(0);
  syncPlayback();
}
function refreshConnections(force=false) {
  const anchor=network?.links.has(hoveredWidget) ? hoveredWidget : pickedObject;
  const related=network?.related(anchor);
  if (!force && related===connectedObjects) return;
  connectedObjects=related;
  for (const label of elevatorPanel.querySelectorAll<HTMLElement>("[data-elevator]"))
    label.classList.toggle("connected-object",!!related?.has(label.dataset.elevator));
  for (const [id,label] of objectLabels) label.classList.toggle("connected-object",!!related?.has(id));
  active?.view.widgets.forEach(styleWidget);
}
let active: {id:string; scene:EntityScene; view:ReturnType<typeof assembledEntity>};
let bright:string[] = [], pickedObject:string;
let hoveredWidget:string;
const arcGuides=new Map<string,{guides:ReturnType<typeof systemArcs>;object:EntityObject}>();
const arcValues=document.querySelector<HTMLElement>("#arc-values");
function syncArcs() {
  const unused=new Set(arcGuides.keys());
  for (const obj of active.scene.objects || []) {
    const anchor=active.view.widgets.get(obj.id);
    if (!anchor || !(obj.firingArcs || obj.elevationArc || obj.viewArcs)) continue;
    let entry=arcGuides.get(obj.id);
    unused.delete(obj.id);
    if (!entry || entry.object.firingArcs!==obj.firingArcs || entry.object.elevationArc!==obj.elevationArc ||
      entry.object.viewArcs!==obj.viewArcs || entry.object.unitRelativeView!==obj.unitRelativeView) {
      if (entry) removeArc(obj.id);
      const guides=systemArcs(obj);
      if (!guides.length) continue;
      entry={guides,object:obj};
      arcGuides.set(obj.id,entry);
      for (const {line} of guides) scene.add(line);
    }
    placeSystemArcs(entry.guides,active.view.model,anchor);
  }
  unused.forEach(removeArc);
}
function removeArc(id:string) {
  const entry=arcGuides.get(id);
  if (!entry) return;
  for (const {line} of entry.guides) {
    scene.remove(line); line.geometry.dispose(); line.material.dispose();
  }
  arcGuides.delete(id);
}
function showArcValues() {
  const obj=active?.scene.objects?.find(obj=>obj.id===pickedObject);
  arcValues.replaceChildren();
  if (!obj) return;
  const [horizontal,vertical]=obj.viewArcs?.split("|") ?? [];
  for (const [label,value,color] of [["FiringArcs",obj.firingArcs,weaponArcColors.bearing],["ElevationArc",obj.elevationArc,weaponArcColors.elevation],["ViewArcs horizontal",horizontal,sensorArcColors.bearing],["ViewArcs vertical",vertical,sensorArcColors.elevation]] as const) {
    if (!value) continue;
    const span=document.createElement("span");
    span.style.color="#"+color.toString(16); span.textContent=label+"="+value; arcValues.append(span,"  ");
  }
}
const white=new Color(0xffffff);
const connectedBlue=new Color(0x85c4ff);
function styleWidget(node) {
  const {partId,deckPoint,pathWidth,color}=node.userData;
  const selected=partId===pickedObject, hovered=partId===hoveredWidget, connected=connectedObjects?.has(partId);
  node.material.color.set(selected ? selectedWidgetColor : color);
  if (hovered) node.material.color.lerp(white,0.55);
  else if (!selected && connected) node.material.color.lerp(connectedBlue,0.48);
  // Shared routes often overlap exactly. Paint the active states over their idle siblings.
  const emphasis=hovered ? 0.75 : selected ? 0.5 : connected ? 0.25 : 0;
  node.renderOrder=(deckPoint ? 14 : pathWidth ? 9 : 10)+emphasis;
}
function highlight(ids:string[]) {
  const next=ids.filter(id=>active?.view.surfaces.get(id)?.layers.isEnabled(previewLayer.collider));
  const widget=active?.view.widgets.get(ids[0]);
  const nextWidget=widget?.layers.mask || network?.links.has(ids[0]) ? ids[0] : undefined;
  if (nextWidget===hoveredWidget && next.length===bright.length && next.every((id,i)=>id===bright[i])) return;
  const previous=active?.view.widgets.get(hoveredWidget);
  hoveredWidget=nextWidget;
  refreshConnections();
  if (previous) styleWidget(previous);
  if (widget) styleWidget(widget);
  for (const id of new Set([...bright,...next])) {
    const surface=active?.view.surfaces.get(id);
    if (!surface) continue;
    const rank=next.indexOf(id);
    surface.material.color.set(previewColors[surface.userData.previewRole]).lerp(white,rank===0 ? 0.36 : rank>0 ? 0.15 : 0);
    if (rank===0) surface.layers.enable(previewLayer.highlight);
    else surface.layers.disable(previewLayer.highlight);
  }
  bright=next;
  if (renderer) render();
}
const openPart=(id:string)=>vscode.postMessage({type:"openEntityPart",id});
const fitTool=colliderInspector(draw,frameSelected,openPart);
const inspector = inspectEntity(canvas,camera,()=>model,()=>active?.view.widgets.values() ?? [],openPart,id=>selectObject(id,true),highlight,
  id=>!excluded.has(id),(pointer,width,height)=>pickEmitter(particles,camera,pointer,width,height),fitTool);
function selectObject(id: string | undefined, reveal: boolean) {
  if (presenting) return;
  const selected = objectLabels.get(id);
  if (id && !selected) return;
  if (editor && !editor.pick(id)) return;
  comparing=[];
  pickedObject=id;
  focusTraffic();
  showArcValues();
  for (const label of objectLabels.values()) label.classList.toggle("selected-object",label === selected);
  if (reveal && selected) {
    for (let el: HTMLElement = selected; el; el=el.parentElement) if (el instanceof HTMLDetailsElement) el.open=true;
    selected.scrollIntoView({block:"nearest"});
  }
  if (renderer) draw();
}
const saved = vscode.getState();
const animationToggle = document.querySelector<HTMLInputElement>("#animations");
animationToggle.checked = saved?.animations ?? true;
const particleToggle = document.querySelector<HTMLInputElement>("#particles");
particleToggle.checked = saved?.particles ?? true;
const particleMode=document.querySelector<HTMLSelectElement>("#particle-mode");
const particleTree=document.querySelector<HTMLDetailsElement>("#particle-filter details");
particleTree.open=saved?.particleTreeOpen ?? false;
particleMode.value=saved?.particleRenderMode==="particles" ? "particles" : "debug";
const hiddenEmitters=new Set(saved?.hiddenEmitters);
particleTree.ontoggle=()=>vscode.setState({...vscode.getState(),particleTreeOpen:particleTree.open});
let particles:ReturnType<typeof particlePreview>, particleKey:string;
function setParticles(id?:string, data:EntityScene["particles"]=[]) {
  const key=JSON.stringify([id,data]);
  if (key===particleKey) return;
  particleKey=key;
  if (particles) { scene.remove(particles.group); dispose(particles.group); }
  particles=data.length ? particlePreview(data) : undefined;
  if (particles) scene.add(particles.group);
  const list=particleTree.querySelector("ul");
  list.replaceChildren();
  for (const [name,row] of particles?.rows ?? []) {
    const item=document.createElement("li"), label=document.createElement("label"), check=document.createElement("input");
    check.type="checkbox";
    check.checked=!hiddenEmitters.has(name);
    check.onchange=()=>{
      if (check.checked) hiddenEmitters.delete(name); else hiddenEmitters.add(name);
      changed();
    };
    label.title=row.description;
    label.append(check,name);
    inspector.link(label,"particle:"+name);
    item.append(label);
    list.append(item);
  }
}
const aircraftToggle=document.querySelector<HTMLInputElement>("#aircraft");
aircraftToggle.checked=saved?.aircraft ?? true;
const trafficFilters:TrafficFilters=saved?.trafficFilters ?? {};
const aircraftTypes=document.getElementById("aircraft-types");
let craftTypes:Craft[]=[];
let modelChoices:string[]=[];
function effectiveTrafficFilters():TrafficFilters {
  return {...trafficFilters,disabledCraft:craftTypes.length>1 ? trafficFilters.disabledCraft : [],
    disabledAircraft:trafficFilters.disabledAircraft?.filter(name=>modelChoices.includes(name))};
}
function restartTraffic() {
  traffic=undefined;
  focusTraffic();
  changed();
}
for (const input of document.querySelectorAll<HTMLInputElement>("[data-flight-phase]")) {
  const phase=input.dataset.flightPhase as "launch"|"recovery"|"holding";
  input.checked=trafficFilters[phase]!==false;
  input.onchange=()=>{trafficFilters[phase]=input.checked;restartTraffic();};
}
function showAircraftTypes() {
  craftTypes=[...new Set(network?.trips().map(t=>t.craft))];
  modelChoices=[];
  const disabledCraft=new Set(trafficFilters.disabledCraft), disabledAircraft=new Set(trafficFilters.disabledAircraft);
  function checkbox<T extends string>(value:T,title:string,disabled:Set<T>,save:()=>void) {
    const input=document.createElement("input");
    input.type="checkbox";
    input.setAttribute("aria-label",title);
    input.checked=!disabled.has(value);
    input.onchange=()=>{
      if (input.checked) disabled.delete(value); else disabled.add(value);
      save();restartTraffic();
    };
    return input;
  }
  const rows:HTMLElement[]=[];
  let count=0;
  for (const craft of craftTypes) {
    const names=[...new Set(network.deck.aircraft.filter(a=>a.craft===craft && a.name).map(a=>a.name))];
    count+=Math.max(1,names.length);
    const row=document.createElement("li");
    const title=craftLabels[craft]+(names.length===1 ? " · "+names[0] : "");
    const label=document.createElement("label");
    if (craftTypes.length>1) label.append(checkbox(craft,title,disabledCraft,()=>{trafficFilters.disabledCraft=[...disabledCraft];}));
    label.append(title);
    row.append(label);
    if (names.length>1) {
      modelChoices.push(...names);
      row.className="aircraft-model-row";
      const trigger=document.createElement("button"),list=document.createElement("div");
      list.className="aircraft-model-options";
      list.popover="auto";
      list.setAttribute("role","group");
      list.setAttribute("aria-label",title+" models");
      trigger.type="button";
      trigger.popoverTargetElement=list;
      const value=document.createElement("span");
      trigger.append(value);
      function showSelection() {
        const enabled=names.filter(n=>!disabledAircraft.has(n));
        value.textContent=enabled.length===names.length ? "All" : !enabled.length ? "None" :
          enabled.length===1 ? enabled[0] : enabled.length+" of "+names.length;
        trigger.setAttribute("aria-label",title+" models: "+value.textContent);
        trigger.title=trigger.getAttribute("aria-label");
      }
      showSelection();
      list.onchange=showSelection;
      list.addEventListener("beforetoggle",event=>{
        if ((event as ToggleEvent).newState!=="open") return;
        const box=trigger.getBoundingClientRect();
        const below=window.innerHeight-box.bottom;
        const opensAbove=below<Math.min(list.children.length*26+12,200) && box.top>below;
        list.style.left=box.left+"px";
        list.style.maxWidth=window.innerWidth-box.left-4+"px";
        list.style.maxHeight=Math.min(200,(opensAbove ? box.top : below)-4)+"px";
        list.style.top=opensAbove ? "auto" : box.bottom+"px";
        list.style.bottom=opensAbove ? window.innerHeight-box.top+"px" : "auto";
      });
      for (const name of names) {
        const option=document.createElement("label");
        option.append(checkbox(name,name,disabledAircraft,()=>{trafficFilters.disabledAircraft=[...disabledAircraft];}),name);
        list.append(option);
      }
      row.append(trigger,list);
    }
    rows.push(row);
  }
  aircraftTypes.hidden=count<=1;
  aircraftTypes.querySelector("ul").replaceChildren(...rows);
}
let sampleSpins:ReturnType<typeof bindEntitySpins>, animationFrame:number, previousFrame:number;
let animationSeconds = 0;
document.addEventListener("keydown",event=>{if (event.key==="Escape" && (pickedObject || comparing.length)) selectObject(undefined,false);});
function animate(now:number) {
  const delta=(now-previousFrame)/1000;
  if (animationToggle.checked) animationSeconds += delta;
  if (particles && particleToggle.checked && particleMode.value==="particles") particles.clock.value+=delta;
  drawTraffic(delta);
  previousFrame = now;
  if (animationToggle.checked) sampleSpins?.(animationSeconds);
  for (const [name,lift] of liftStates) {
    if (!lift.play) continue;
    const pose=trafficGroup.visible && traffic.elevators.get(name.toLowerCase());
    if (pose) lift.play(pose.time,pose.motion);
    else if (animationToggle.checked) lift.play(animationSeconds-lift.started);
  }
  for (const state of doorStates.values()) if (state.value==="animate") drawDoors(state);
  if (settings.arcs) for (const [id,{guides}] of arcGuides)
    placeSystemArcs(guides,active.view.model,active.view.widgets.get(id));
  const movingParts = (animationToggle.checked && (sampleSpins || liftStates.size || doorStates.size)) ||
    (trafficGroup.visible && (liftStates.size || doorStates.size));
  if (sun.castShadow && movingParts) renderer.shadowMap.needsUpdate = true;
  render();
  animationFrame = requestAnimationFrame(animate);
}
const chooser=document.getElementById("clip");
const pickerDetails=document.querySelector<HTMLDetailsElement>("#clip-picker");
const finishTogether=document.querySelector<HTMLInputElement>("#clip-sync");
const loopClip=document.querySelector<HTMLInputElement>("#clip-loop");
const timeline=document.getElementById("timeline");
const slider=document.querySelector<HTMLInputElement>("#scrub");
const play=document.getElementById("clip-play");
let clips:ReturnType<typeof previewClips>=[];
let selectedClips:typeof clips=[];
let playback:ReturnType<typeof clipTimeline>, tick=0;
function updateClipPicker() {
  const disabled=!!editor?.editing || !clips.length;
  pickerDetails.inert=disabled;
  pickerDetails.setAttribute("aria-disabled",String(disabled));
  if (disabled) pickerDetails.open=false;
  pickerDetails.querySelector("summary").textContent=editor?.editing ? "Exit editing to scrub"
    : !clips.length ? "No supported clips" : selectedClips.length ? "Animations ("+selectedClips.length+")" : "Choose animations…";
  chooser.querySelectorAll("input").forEach((box,i)=>box.checked=selectedClips.includes(clips[i]));
}
function pauseClip() {
  cancelAnimationFrame(tick);
  tick=0;
  if (play) play.textContent="Play";
}
function releaseClip() {
  pauseClip();
  playback?.restore();
  playback=undefined;
  selectedClips=[];
  if (timeline) timeline.hidden=true;
  if (chooser) updateClipPicker();
  elevatorPanel.inert=false;
}
function sampleClip(t:number) {
  slider.value=String(Math.min(playback.duration,t));
  playback.sample(+slider.value,finishTogether.checked);
  document.getElementById("clip-time").textContent=(+slider.value).toFixed(2)+" / "+playback.duration.toFixed(2)+" s";
  renderer.shadowMap.needsUpdate=true;
  syncArcs();
  draw();
}
if (chooser) {
  chooser.onchange=event=>{
    const box=event.target as HTMLInputElement;
    const time=playback ? +slider.value : 0;
    pauseClip();
    playback?.restore();
    selectedClips=toggleClip(selectedClips,clips[Number(box.value)],box.checked);
    playback=clipTimeline(active.view.nodes,selectedClips);
    if (!playback) {releaseClip(); syncPlayback(); syncArcs(); draw(); return;}
    updateClipPicker();
    cancelAnimationFrame(animationFrame);
    slider.max=String(playback.duration);
    document.getElementById("clip-sync-row").hidden=selectedClips.length<2;
    timeline.hidden=false;
    elevatorPanel.inert=true;
    sampleClip(time);
  };
  finishTogether.onchange=()=>sampleClip(+slider.value);
  slider.oninput=()=>{pauseClip();sampleClip(+slider.value);};
  play.onclick=()=>{
    if (tick) {pauseClip();return;}
    let start=performance.now()-(+slider.value>=+slider.max ? 0 : +slider.value*1000);
    play.textContent="Pause";
    const step=(now:number)=>{
      const elapsed=Math.max(0,(now-start)/1000);
      const time=clipTime(elapsed,playback.duration,loopClip.checked);
      if (elapsed>=playback.duration) start=now-time*1000;
      sampleClip(time);
      if (time>=playback.duration) pauseClip();
      else tick=requestAnimationFrame(step);
    };
    tick=requestAnimationFrame(step);
  };
  document.getElementById("clip-reset").onclick=()=>{releaseClip();syncPlayback();syncArcs();draw();};
  document.getElementById("edit-part")?.addEventListener("click",releaseClip,true);
}
function syncPlayback() {
  cancelAnimationFrame(animationFrame);
  if (chooser) updateClipPicker();
  const playable=!!sampleSpins || [...doorStates.values()].some(s=>s.value==="animate") || [...liftStates.values()].some(lift=>lift.play);
  document.getElementById("animation-filter").hidden = !playable;
  const hasParticles=!!particles?.rows.size;
  let playingParticles=false;
  for (const [name,row] of particles?.rows ?? []) {
    const visible=particleToggle.checked && !hiddenEmitters.has(name);
    row.effect.visible=visible && particleMode.value==="particles";
    row.debug.visible=visible && particleMode.value==="debug";
    playingParticles ||= row.effect.visible;
  }
  document.getElementById("particle-filter").hidden = !hasParticles;
  document.getElementById("aircraft-filter").hidden=!network?.deck.spots.some(s=>s.types.length);
  // Editing and scrubbing pause the clock, but emitter visibility still follows the controls.
  if (editor?.editing || playback) return;
  if (((playable && animationToggle.checked) || playingParticles || (traffic?.playable && trafficVisible())) && !document.hidden) {
    previousFrame = performance.now();
    animationFrame = requestAnimationFrame(animate);
  }
}
animationToggle.onchange = particleMode.onchange = particleToggle.onchange = aircraftToggle.onchange = changed;
document.addEventListener("visibilitychange",syncPlayback);
let mode: EntityMode = entityModes.includes(saved?.mode) ? saved.mode : "Everything";
let excluded = new Set<string>();
const modeSelect = document.querySelector<HTMLSelectElement>("#entity-mode");
modeSelect.value = mode;
modeSelect.onchange = () => {
  mode = modeSelect.value as EntityMode;
  if (active) {
    excluded = excludedOverlays(active.scene, mode);
    if (excluded.has(pickedObject)) selectObject(undefined,false);
    inspector.refreshLinks(outline);
  }
  changed();
};
let selectedEntity = saved?.entity, selectedAppearance = saved?.appearance, selectedLoadout=saved?.loadout;
let selectedSources:Record<string,string> = saved?.modelSources ?? {};
let initializedEntity = saved?.entity;
const picker = document.querySelector<HTMLElement>("#entity-pickers");
const entitySelect = picker.querySelector<HTMLSelectElement>("#entity"), appearanceSelect = picker.querySelector<HTMLSelectElement>("#appearance");
const loadoutSelect=picker.querySelector<HTMLSelectElement>("#loadout");
const yearSelect=picker.querySelector<HTMLSelectElement>("#loadout-year");
let loadoutYear=saved?.loadoutYear;
function showLoadout(info:import("./aircraft-loadouts").LoadoutInfo,year?:number) {
  loadoutYear=year;
  yearSelect.hidden=yearSelect.labels[0].hidden=!info?.years.length;
  yearSelect.replaceChildren(new Option("First listed",""),...(info?.years??[]).map(y=>new Option(String(y),String(y))));
  yearSelect.value=year?String(year):"";
  const details=picker.querySelector<HTMLDetailsElement>("#loadout-stores");
  details.hidden=!info;
  if(!info)return;
  const list=details.querySelector("div");
  list.replaceChildren();
  const stores=new Map<string,typeof info.mounts>();
  for(const m of info.mounts) {
    if(!stores.has(m.store))stores.set(m.store,[]);
    stores.get(m.store).push(m);
  }
  const count=(rows:typeof info.mounts)=>rows.reduce((n,m)=>n+m.count,0);
  details.querySelector("summary").textContent="Stores · "+count(info.mounts);
  if(!stores.size)list.textContent="No hardpoint stores";
  for(const [name,rows] of stores) {
    const row=document.createElement("div"),qty=document.createElement("strong"),stations=document.createElement("small");
    qty.textContent=count(rows)+" ×";
    stations.textContent=rows.map(m=>m.system.replace(/^weaponsystem/i,"WS")+" / "+m.station+(m.rack?" · "+m.rack:"")).join(", ");
    row.append(qty,name,stations);list.append(row);
  }
}
const warnings = document.querySelector<HTMLDetailsElement>("#entity-warnings");
const elevatorPanel=document.querySelector<HTMLDetailsElement>("#elevators");
const liftStates=new Map<string,{value:string; started:number; play?:ReturnType<typeof poseElevator>}>();
interface DoorState {doors:HangarDoors;value:string;started:number;opening:number;closing:number}
const doorStates=new Map<string,DoorState>();
function drawDoors(state:DoorState) {
  const {doors,opening,closing,value}=state;
  const parked=(open:boolean)=>{
    const motion=open ? "open" : "close",other=open ? "close" : "open";
    if (doors[motion].length) poseDoors(active.view.nodes,doors,motion,open ? opening : closing);
    else poseDoors(active.view.nodes,doors,other,0);
  };
  if (value!=="animate") return parked(value==="open");
  if (traffic?.playable && trafficVisible()) {
    const pose=traffic.doors.get(doors.id);
    if (pose && doors[pose.motion].length) poseDoors(active.view.nodes,doors,pose.motion,pose.time);
    else parked(pose?.motion==="open");
  } else if (opening+closing>0) {
    const t=(animationSeconds-state.started)%(opening+closing);
    if (t<opening) poseDoors(active.view.nodes,doors,"open",t);
    else poseDoors(active.view.nodes,doors,"close",t-opening);
  } else parked(false);
}
function showElevators(next:EntityScene,same:boolean) {
  const previous=new Map(liftStates);
  liftStates.clear();
  const lifts=next.elevators ?? [];
  const rows=lifts.filter(lift=>lift.part).map(lift=>{
    const part=next.parts.find(p=>p.id===lift.part);
    const select=document.createElement("select");
    const canPlay=elevatorClips(lift).length>0;
    if (canPlay) select.add(new Option("Animate","animate"));
    select.add(new Option("Model pose",""));
    select.add(new Option("Highlight platform","platform"));
    for (const motion of ["raise","lower"] as const) {
      const steps=lift[motion];
      steps.forEach((pose,i)=>{
        const label=i===steps.length-1 ? (motion==="raise" ? "Raised" : "Lowered") :
          (motion==="raise" ? "Raise" : "Lower")+" · step "+(i+1);
        select.add(new Option(label+" ("+pose.time+" s)",motion+"/"+i));
      });
    }
    const prior=same ? previous.get(lift.name) : undefined;
    const restored=prior?.value ?? (!same && saved?.entity===active.id ? saved.elevatorPoses?.[lift.name] : undefined);
    if ([...select.options].some(option=>option.value===restored)) select.value=restored;
    function apply(started:number) {
      const play=poseElevator(active.view,part,lift,select.value);
      liftStates.set(lift.name,{value:select.value,started,play});
      play?.(animationSeconds-started);
    }
    apply(prior?.value===select.value ? prior.started : animationSeconds);
    select.onchange=()=>{
      apply(animationSeconds);
      fitEntityShadows(sun,model);
      syncArcs();
      syncPlayback();
      changed();
    };
    const row=document.createElement("li"), label=document.createElement("label");
    label.dataset.elevator="object:"+lift.name.toLowerCase();
    label.onpointerenter=()=>highlight([label.dataset.elevator]);
    label.onpointerleave=()=>highlight([]);
    label.append(lift.name,select);
    row.append(label);
    return row;
  });
  const previousDoors=new Map(doorStates);
  doorStates.clear();
  for (const lift of lifts) {
    const doors=lift.doors;
    if (!doors || doorStates.has(doors.id)) continue;
    const prior=same ? previousDoors.get(doors.id) : undefined;
    const select=document.createElement("select");
    for (const [label,id] of [["Animate","animate"],["Open","open"],["Closed","closed"]]) select.add(new Option(label,id));
    const restored=prior?.value ?? (saved?.entity===active.id ? saved.doorPoses?.[doors.id] : undefined);
    if ([...select.options].some(o=>o.value===restored)) select.value=restored;
    const state={doors,value:select.value,started:prior?.started ?? animationSeconds,opening:doorDuration(doors,"open"),closing:doorDuration(doors,"close")};
    doorStates.set(doors.id,state);
    drawDoors(state);
    select.onchange=()=>{
      state.value=select.value;state.started=animationSeconds;drawDoors(state);
      changed();
    };
    const row=document.createElement("li"),label=document.createElement("label");
    label.append(lifts.filter(e=>e.doors?.id===doors.id).map(e=>e.name).join(", ")+" doors",select);
    row.append(label);rows.push(row);
  }
  elevatorPanel.querySelector("ul").replaceChildren(...rows);
  elevatorPanel.hidden=!rows.length;
}
const meshWireframe=saved?.meshWireframe ?? saved?.wireframe ?? false;
const meshSelect=document.querySelector<HTMLSelectElement>("#meshWireframe");
const settings: DisplaySettings = {
  meshes: saved?.meshes ?? true, colliders: saved?.colliders ?? true, objects:saved?.objects ?? true, arcs:saved?.arcs ?? true,
  deckZones:saved?.deckZones ?? true, taxiPaths:saved?.taxiPaths ?? true, airPaths:saved?.airPaths ?? false,
  meshColored:!meshWireframe && (saved?.meshColored ?? meshSelect.value==="colored"),
  elevatorStyle:saved?.elevatorStyle ?? "colored",
  meshWireframe, colliderWireframe: saved?.colliderWireframe ?? true
};
document.getElementById("open-unit-card")?.addEventListener("click",()=>vscode.postMessage({type:"openUnitCard"}));
document.getElementById("open-collider-fit")?.addEventListener("click",()=>vscode.postMessage({type:"openColliderFit"}));
if (fitTool || (!saved && document.body.classList.contains("shot-plan"))) {
  Object.assign(settings,{meshes:true,meshColored:false,meshWireframe:false,colliders:false,objects:false,arcs:false,
    deckZones:false,taxiPaths:false,airPaths:false});
  animationToggle.checked=particleToggle.checked=aircraftToggle.checked=false;
}
const elevatorStyle=document.querySelector<HTMLSelectElement>("#elevator-style");
elevatorStyle.value=settings.elevatorStyle;
elevatorStyle.onclick=event=>event.stopPropagation();
elevatorStyle.onchange=()=>{
  settings.elevatorStyle=elevatorStyle.value as DisplaySettings["elevatorStyle"];
  changed();
};
const hidden = new Set<string>(saved?.hidden);
const categories = new Map<string, boolean>();
let updateRows: (() => void)[] = [];
let matchFlags = meshFlagMatcher([]);
let meshTags: MeshTags = new Map();
let canEditTags = false;
let meshOrder:string[] = [], redrawOrder:() => void;
let updateFlagRows: (() => void)[] = [];
function inCategory(part: PreviewPart) {
  if (excluded.has(part.id)) return false;
  if (part.routeKind) return (part.routeKind==="deckZones" || settings.objects) && settings[part.routeKind];
  if (part.widget) return settings.objects || (settings.arcs && arcGuides.has(part.id));
  return part.collider ? settings.colliders : settings.meshes;
}
const selectionGold=new Color(0xffda78).multiplyScalar(0.008);
let comparing:string[]=[];
const comparisonGold=selectionGold.clone().multiplyScalar(6);
let presenting=false;
let shotName:string;
const shots=screenshotControls(
  (extent,direction)=>fitExtent(bounds.clone().union(extent),direction),draw);
canvas.addEventListener("dblclick",event=>{
  if (!presenting && active) {
    const shot=shots.pick(event,camera);
    if (shot) startPresentation(shot);
  }
});
const contrast=document.querySelector<HTMLInputElement>("#contrast");
const present=document.querySelector<HTMLButtonElement>("#present");
const water=document.querySelector<HTMLInputElement>("#water");
const sea=document.querySelector<HTMLInputElement>("#sea-state");
const knots=document.querySelector<HTMLInputElement>("#knots");
const plane=new Mesh(new PlaneGeometry(1,1),new MeshBasicMaterial({color:0x369fcb,opacity:.32,transparent:true,depthWrite:false,side:DoubleSide}));
plane.rotation.x=-Math.PI/2;
plane.visible=false;
if (water) {
  scene.add(plane);
  water.onchange=()=>{document.getElementById("water-inputs").hidden=!water.checked;draw();};
  knots.oninput=sea.oninput=()=>draw();
  contrast.onchange=()=>draw();
  present.onclick=()=>startPresentation();
  window.addEventListener("keydown",event=>{
    if (!presenting) return;
    event.stopImmediatePropagation();
    if (event.key==="Escape") {
      presenting=false;
      shotName=undefined;
      canvas.style.pointerEvents="";
      editor?.suspend(false);
      document.body.classList.remove("presenting");
      resize();
      updateDisplay();
    }
  },true);
}
function startPresentation(shot?:string) {
  if (!active) return;
  presenting=true;
  shotName=shot;
  if (shot) canvas.style.pointerEvents="none";
  (document.activeElement as HTMLElement)?.blur();
  editor?.suspend(true);
  document.body.classList.add("presenting");
  resize();
  updateDisplay();
}
function waterline() {
  const hull=active?.scene.hull;
  plane.visible=!!hull && water.checked && !presenting && model.visible;
  if (!plane.visible) return;
  const amount=hullLift(hull,Math.max(0,+knots.value),Math.min(9,Math.max(0,Math.round(+sea.value))));
  plane.scale.setScalar(bounds.radius*2.4);
  plane.position.set(bounds.center.x,model.position.y-amount,bounds.center.z);
  const label=document.getElementById("lift"),text="Estimated lift "+amount.toFixed(4)+" model units";
  if (label.textContent!==text) label.textContent=text;
}
function updateDisplay() {
  for (const kind of ["taxiPaths","airPaths"]) document.querySelector<HTMLInputElement>("#"+kind).disabled=!settings.objects;
  updateRows.forEach(update => update());
  if (model) {
    if (presenting) applyDisplay(model,categories,hidden,{...settings,meshes:true,meshColored:false,meshWireframe:false,elevatorStyle:"shaded",colliders:false,objects:false,deckZones:false});
    else applyDisplay(model, categories, excluded.size ? new Set([...hidden,...excluded]) : hidden, {...settings, missingTextureColor});
    if (sun.castShadow) renderer.shadowMap.needsUpdate = true;
    draw();
  }
}
function changed() {
  drawTraffic(0);
  syncPlayback();
  updateDisplay();
  const elevatorPoses=Object.fromEntries([...liftStates].map(([name,lift])=>[name,lift.value]));
  const doorPoses=Object.fromEntries([...doorStates].map(([id,s])=>[id,s.value]));
  vscode.setState({...settings, mode, doorPoses, animations:animationToggle.checked, particles:particleToggle.checked,
    particleRenderMode:particleMode.value==="debug" ? "widget" : "particles", hiddenEmitters:[...hiddenEmitters], particleTreeOpen:particleTree.open,
    aircraft:aircraftToggle.checked, trafficFilters, elevatorPoses, hidden: [...hidden], entity:selectedEntity, appearance:selectedAppearance, loadout:selectedLoadout, loadoutYear, modelSources:selectedSources});
}
entitySelect.onchange = () => vscode.postMessage({type:"selectEntity",entity:entitySelect.value});
yearSelect.onchange = loadoutSelect.onchange = appearanceSelect.onchange = () => {
  loadoutYear=Number(yearSelect.value)||undefined;
  vscode.postMessage({type:"selectEntity",entity:entitySelect.value,appearance:appearanceSelect.value,loadout:loadoutSelect.value,loadoutYear,modelSources:selectedSources});
};
function showModelSources(choices: ModelSourceChoice[]) {
  selectedSources = Object.fromEntries(choices.filter(c=>c.selected).map(c=>[c.key,c.selected]));
  const sources = document.querySelector<HTMLDetailsElement>("#model-sources");
  sources.hidden = !choices.length;
  sources.querySelector("ul").replaceChildren(...choices.map(choice=>{
    const item = document.createElement("li");
    if (choice.files.length === 1) {
      item.textContent = choice.key + " · " + choice.files[0].label;
    } else {
      const label = document.createElement("label");
      label.append(choice.key);
      const select = document.createElement("select");
      select.add(new Option("Auto (" + choice.files[0].label + " first)", ""));
      for (const file of choice.files) select.add(new Option(file.label,file.id));
      select.value = choice.selected;
      select.onchange = () => {
        if (select.value) selectedSources[choice.key] = select.value;
        else delete selectedSources[choice.key];
        changed();
        vscode.postMessage({type:"selectEntity",entity:selectedEntity,appearance:selectedAppearance,loadout:selectedLoadout,loadoutYear,modelSources:selectedSources});
      };
      label.append(select);
      item.append(label);
    }
    return item;
  }));
}
for (const category of ["meshes","colliders","objects","arcs","taxiPaths","airPaths","deckZones"] as const) {
  const input = document.querySelector<HTMLInputElement>("#"+category);
  input.checked = settings[category];
  input.onchange = () => { settings[category] = input.checked; changed(); };
}
for (const key of ["meshWireframe","colliderWireframe"] as const) {
  const mode = document.querySelector<HTMLSelectElement>("#"+key);
  mode.value = key==="meshWireframe" && settings.meshColored ? "colored" : settings[key] ? "wireframe" : "shaded";
  mode.onchange = () => {
    settings[key] = mode.value === "wireframe";
    if (key==="meshWireframe") settings.meshColored=mode.value==="colored";
    if (streamFramed) { stream.updateRenderMode({...settings,missingTextureColor}); paintStream(); }
    changed();
  };
}

const renderControls=new Map([...document.querySelectorAll<HTMLElement>(".render-controls")].map(home=>{
  const label=home.querySelector("label"), input=label.querySelector("input"), select=home.querySelector("select");
  return [input.id,{home,label,input,select}];
}));
function showOutline(nodes: OutlineNode[], note = "", uri?: string, preserve=false) {
  redrawOrder = () => showOutline(nodes,note,uri,true);
  const expanded=new Map(Array.from(outline.querySelectorAll<HTMLDetailsElement>("details[data-branch]"),el=>[el.dataset.branch,el.open]));
  const scroll=outline.scrollTop;
  const entityTrees = nodes.some(node=>node.tree);
  for (const {home,label,input,select} of renderControls.values()) {
    home.hidden=entityTrees || !select;
    if (!entityTrees && !home.contains(input)) {
      label.prepend(input);
      if (select) home.append(select);
    }
  }
  const message = outline.querySelector("p");
  message.textContent = note;
  message.hidden = !note;
  updateRows = [];
  updateFlagRows = [];
  categories.clear();
  objectLabels.clear();
  function rows(siblings:OutlineNode[], path:string, depth:number) {
    const sorted = orderedSiblings(siblings,entityTrees ? [] : meshOrder), keys = sorted.map(s => s.key);
    return sorted.map(({node,key}) => row(node,path,depth,key,keys));
  }
  function row(node: OutlineNode, path: string, depth: number, key:string, siblings:string[]): {item: HTMLLIElement; subtree: PreviewPart[]} {
    const item = document.createElement("li");
    const fullPath = path ? path + " / " + node.name : node.name;
    const label = document.createElement(node.children.length || node.tree ? "summary" : "span");
    if (search) item.dataset.search = fullPath.toLowerCase();
    label.title = fullPath;
    if (node.entityId) {
      inspector.link(label,node.entityId);
      objectLabels.set(node.entityId,label);
      label.addEventListener("click",event=>{
        if (!event.ctrlKey && !event.metaKey && !(event.target instanceof HTMLInputElement)) selectObject(node.entityId,false);
      });
      label.addEventListener("keydown",event=>{
        if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) selectObject(node.entityId,false);
      });
    }
    const content = document.createElement("span");
    content.className = "row";
    label.append(content);
    if (uri) item.dataset.vscodeContext = JSON.stringify({ spIniExportUri:uri, spIniFbxUri: uri, spIniModelId: node.modelId, spIniLeaf: !node.children.length });
    const children = rows(node.children,fullPath,depth + 1);
    const subtree: PreviewPart[] = [...node.parts, ...children.flatMap(child => child.subtree)];
    const targets = node.parts.length ? node.parts : subtree;
    const classify = () => {
      for (const part of node.parts) {
        if (part.names) part.collider = colliderType(meshTags, ...part.names);
        categories.set(part.id, part.collider);
      }
      if (!node.colliderStyle) content.classList.toggle("collider", !!node.parts.length && node.parts.every(part => part.collider));
    };
    classify();
    const check = document.createElement("input");
    check.type = "checkbox";
    check.setAttribute("aria-label", "Visibility of " + fullPath);
    check.title = "Show or hide " + node.name;
    check.onclick = event => event.stopPropagation();
    check.onchange = () => {
      const route=node.parts[0]?.routeKind;
      if (route && check.checked && !settings[route]) {
        for (const obj of active?.scene.objects ?? []) if (obj.route?.kind===route || (route==="deckZones" && obj.zone)) hidden.add(obj.id);
        settings[route]=true;
        document.querySelector<HTMLInputElement>("#"+route).checked=true;
      }
      for (const part of targets.filter(inCategory)) {
        if (check.checked) hidden.delete(part.id);
        else hidden.add(part.id);
      }
      changed();
    };
    if (targets.length && !node.tree) content.append(check);
    if (node.colliderStyle) content.classList.add(node.colliderStyle);
    content.append(node.name || "(unnamed)");
    if (!entityTrees && canEditTags && siblings.length > 1) content.append(meshMoveButtons(node.name,key,siblings,
      direction => vscode.postMessage({type:"moveMesh",key,siblings,direction})));
    if (node.meshName || (!entityTrees && node.parts.length)) {
      const badges = document.createElement("span");
      badges.className = "mesh-flags";
      content.append(badges);
      const edit = document.createElement("button");
      if (node.tagNames) {
        edit.className = "codicon codicon-edit edit-tags";
        edit.title = "Edit mesh tags";
        edit.setAttribute("aria-label", "Edit tags for " + node.name);
        edit.onclick = event => {
          event.preventDefault(); event.stopPropagation();
          vscode.postMessage({type:"editMeshTags", names:node.tagNames, objectName:node.name});
        };
        content.append(edit);
      }
      const title = label.title;
      const update = () => {
        edit.hidden = !canEditTags;
        const flags = matchFlags(...(node.tagNames ?? [node.name, node.meshName]));
        badges.hidden = !flags.length;
        badges.replaceChildren(...flags.map(flag => {
          const icon = document.createElement("span");
          icon.className = "codicon codicon-" + flag.icon;
          icon.title = flag.label;
          icon.setAttribute("role", "img");
          icon.setAttribute("aria-label", flag.label);
          return icon;
        }));
        label.title = [title, flags.map(flag => flag.label).join(", ")].filter(Boolean).join("\n");
      };
      updateFlagRows.push(() => { classify(); update(); });
      update();
    }
    updateRows.push(() => {
      const active = targets.filter(inCategory);
      const visible = active.filter(part => !hidden.has(part.id)).length;
      check.checked = visible > 0 && visible === active.length;
      check.indeterminate = visible > 0 && visible < active.length;
      const kind=node.parts[0]?.routeKind;
      check.disabled = !active.length && !(kind && (kind==="deckZones" || settings.objects) && !excluded.has(node.entityId));
      if (entityTrees) {
        const matches = node.entityId && !excluded.has(node.entityId);
        item.hidden = mode !== "Everything" && !matches && children.every(child=>child.item.hidden);
      } else {
        item.hidden = !subtree.some(inCategory) && !(subtree.length === 0 && settings.meshes && settings.colliders);
      }
    });
    if (node.children.length || node.tree) {
      const branch = document.createElement("details");
      branch.dataset.branch=fullPath;
      branch.open = (preserve ? expanded.get(fullPath) : undefined) ?? (depth === 0 && nodes.length === 1);
      const list = document.createElement("ul");
      list.append(...children.map(child => child.item));
      branch.append(label, list);
      item.append(branch);
      const controls=node.tree && depth===0 && renderControls.get(node.name.toLowerCase());
      if (controls) {
        item.classList.add("check-disclosure","render-branch");
        item.prepend(controls.input);
        if (controls.select) item.append(controls.select);
      }
    } else {
      if (uri) label.tabIndex = 0;
      item.append(label);
    }
    return {item, subtree};
  }
  outline.querySelector(":scope > ul").replaceChildren(...rows(nodes,"",0).map(row => row.item));
  priorExpansion.clear();
  if (search?.value) filterHierarchy();
  if (preserve) outline.scrollTop=scroll;
  updateDisplay();
}

function draw() {
  inspector.hide();
  render();
}
function render() {
  if (taxi) {
    renderer.clear();
    taxi.render(renderer,scene,active?.view.nodes.get("models"));
    return;
  }
  editor?.beforeRender();
  if (particles) {
    particles.group.visible=!presenting && !!model?.visible && particleToggle.checked;
    if (model) particles.group.position.copy(model.position);
    particles.height.value=canvas.height;
  }
  arcValues.hidden=!arcValues.childElementCount || !settings.arcs || hidden.has(pickedObject);
  renderer.clear();
  camera.layers.set(previewLayer.mesh);
  waterline();
  const throughShot=shotName && shots.camera(shotName);
  if (throughShot) {
    const {innerWidth:w,innerHeight:h}=window;
    const height=Math.min(h,w/throughShot.aspect),width=height*throughShot.aspect;
    const x=(w-width)/2,y=(h-height)/2;
    renderer.setClearAlpha(1);
    renderer.clear();
    renderer.setClearAlpha(0);
    renderer.setScissor(x,y,width,height);
    renderer.setScissorTest(true);
    renderer.clear();
    renderer.setViewport(x,y,width,height);
    try {renderDaylight(renderer,scene,throughShot);}
    finally {renderer.setScissorTest(false);renderer.setViewport(0,0,w,h);}
    return;
  }
  // Keep the surface's texture, cutout mask and lighting intact.
  const emissions=new Map<Color,Color>();
  if (!presenting && active) for (const id of comparing.length ? comparing : contrast?.checked && pickedObject ? [pickedObject] : []) {
    const surface=active.view.nodes.get(id)?.children.find(n=>n instanceof Mesh && n.userData.partId===id && n.layers.isEnabled(previewLayer.mesh)) as Mesh;
    if (!(surface?.material instanceof MeshPhongMaterial)) continue;
    const emission=surface.material.emissive;
    if (emissions.has(emission)) continue;
    emissions.set(emission,emission.clone());
    emission.add(comparing.length ? comparisonGold : selectionGold);
  }
  try {renderDaylight(renderer,scene,camera);}
  finally {for (const [emission,saved] of emissions) emission.copy(saved);}
  if (presenting) return;
  if (active && settings.deckZones) {
    camera.layers.set(previewLayer.zone);
    renderer.render(scene,camera);
  }
  if (settings.colliders) {
    renderer.clearDepth();
    camera.layers.set(previewLayer.collider);
    renderer.render(scene,camera);
    if (bright.length) {
      camera.layers.set(previewLayer.highlight);
      const w=canvas.clientWidth,h=canvas.clientHeight;
      // A one-pixel rim stays visible even when the collider is already white.
      for (const [x,y] of [[-1,0],[1,0],[0,-1],[0,1],[0,0]]) {
        renderer.clearDepth();
        renderer.setViewport(x,y,w,h);
        renderer.render(scene,camera);
      }
    }
  }
  if (active && liftStates.size) {
    camera.layers.set(previewLayer.elevator);
    renderer.render(scene,camera);
  }
  if (active && settings.objects && (settings.taxiPaths || settings.airPaths)) {
    camera.layers.set(previewLayer.route);
    renderer.render(scene,camera);
  }
  if (selectedEntity && (settings.objects || settings.arcs || trafficGroup.visible)) {
    renderer.clearDepth();
    camera.layers.disableAll();
    if (settings.objects) camera.layers.enable(previewLayer.widget);
    if (trafficGroup.visible) camera.layers.enable(previewLayer.aircraft);
    if (settings.arcs) {
      camera.layers.enable(previewLayer.arc);
      for (const [id,{guides}] of arcGuides) {
        for (const {line,color} of guides) {
          line.visible=!hidden.has(id) && !excluded.has(id);
          line.material.color.setHex(color).multiplyScalar(arcGuides.has(pickedObject) && pickedObject!==id ? 0.45 : 1);
          line.renderOrder=pickedObject===id ? 13 : 12;
        }
      }
    }
    renderer.render(scene,camera);
  }
  camera.layers.set(previewLayer.mesh);
  fitTool?.render(renderer,camera);
  editor?.render(renderer);
  if (shots.overlay) {
    renderer.clearDepth();
    renderer.render(shots.overlay,camera);
  }
}

function frame(fitVisibleRoutes=false) {
  const extent = fitVisibleRoutes && active && settings.objects && settings.airPaths ? entityBounds(active.view.model,true) : bounds;
  fitExtent(extent);
}

function frameSelected(node:Group,...others:Group[]) {
  node.updateWorldMatrix(true,true);
  const extent=entityBounds(node);
  for (const other of others) {
    other.updateWorldMatrix(true,true);
    extent.union(entityBounds(other));
  }
  if (extent.isEmpty()) {
    node.getWorldPosition(extent.center);
    extent.radius=bounds.radius*.1;
  }
  fitExtent(extent,camera.position.clone().sub(controls.target));
}

function fitExtent(extent:Sphere,direction?:Vector3) {
  const distance=perspectiveFitDistance(camera,Math.max(extent.radius,0.001), (window.innerWidth - panelInset()) / (window.innerHeight - topInset()));
  placeOrbitCamera(camera,controls,extent.center,distance,direction);
  camera.near = Math.min(bounds.radius,distance) / 1000;
  camera.far = Math.max(bounds.radius * 1000, distance * 2);
  controls.maxDistance = camera.far / 2;
  camera.updateProjectionMatrix();
  controls.update();
  draw();
}

// Keep the orbit target centered in the unobstructed area without resizing the canvas.
function topInset() {
  return fitTool && window.innerWidth < 620 ? fitTool.panel.getBoundingClientRect().bottom : 0;
}

function panelInset() {
  if (fitTool) return window.innerWidth < 620 ? 0 : fitTool.panel.getBoundingClientRect().right;
  if (presenting || !search || !outline.open || window.innerWidth < 620) return 0;
  return outline.getBoundingClientRect().right + 14;
}

function resize() {
  if (!window.innerHeight || !window.innerWidth) return;
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  const {innerWidth: width, innerHeight: height} = window;
  camera.setViewOffset(width,height,-panelInset()/2,-topInset()/2,width,height);
  draw();
}

function dispose(group, keep=new Set<unknown>()) {
  group.traverse(child => {
    if (!keep.has(child.geometry)) child.geometry?.dispose();
    if (child.material) [child.material].flat().forEach(material => {
      for (const value of Object.values(material)) if (value instanceof Texture && !keep.has(value)) value.dispose();
      material.dispose();
    });
  });
}

let revision = 0;
let streamVersion:number, stream:EntityStream, streamFramed=false, streamMoved=false, paintFrame=0;
let retained:Pick<EntityStream,"cachedGeometry"|"cachedTextures">;
function paintStream() {
  if (!paintFrame) paintFrame=requestAnimationFrame(()=>{ paintFrame=0; if (controls) render(); });
}
let restoreOrbit:(()=>void)|undefined;
let streamedMeshes=0,streamedTextures=0;
function showStream(refit=false) {
  if (!streamFramed) {
    streamFramed=true;
    if (model) {
      restoreOrbit=saveOrbit(camera,controls,bounds);
      model.visible=false;
    }
    scene.add(stream.group);
    refit=true;
  }
  if (refit && !streamMoved) {
    bounds.copy(entityBounds(stream.group));
    bounds.radius ||= 1;
    frame();
  } else paintStream();
}
function clearStream() {
  restoreOrbit?.();
  restoreOrbit=undefined;
  stream?.dispose();
  stream=undefined;
  if (model) model.visible=true;
  streamFramed=false;
  streamMoved=false;
}
async function loadEntity(id:string, next:EntityScene, documentUri:string, incoming?:EntityStream) {
  const current=++revision, same=active?.id===id;
  let staged:ReturnType<typeof assembledEntity>;
  try {
    const manager=incoming?.display ? incoming.manager : new LoadingManager();
    const loader=new TextureLoader(manager);
    manager.onProgress=paintStream;
    manager.onLoad=()=>{if (model) { markMissingMaps(model); updateDisplay(); }};
    const patched=same && patchEntity(active.view,active.scene,next,loader);
    if (!patched) {
      const priorBuffers=new Map(active?.scene.geometry.map((g,i)=>[g,active.view.meshes[i]]));
      const priorTextures=new Map(active?.scene.textures.map((t,i)=>[t,active.view.textures[i]]));
      const buffers=incoming?.display ? incoming.buffers : next.geometry.map(g=>priorBuffers.get(g) ?? entityGeometry(g));
      const maps=incoming?.display ? incoming.maps : next.textures.map(t=>priorTextures.get(t) ?? entityTexture(loader,t));
      staged=assembledEntity(next,manager,buffers,maps);
      if (incoming?.texturesSettled) markMissingMaps(staged.model);
    }
    const view=staged || active.view;
    const extent=entityBounds(view.model);
    if (!Number.isFinite(extent.radius) || extent.isEmpty()) throw Error("No drawable geometry in this model.");
    inspector.hide();
    if (staged) {
      if (same) staged.model.position.copy(model.position);
      else staged.model.position.sub(extent.center);
      extent.center.add(staged.model.position);
      if (model) { scene.remove(model); dispose(model,new Set<unknown>([...staged.meshes,...staged.textures])); }
      model=staged.model;
      scene.add(model);
    }
    bounds.copy(extent);
    bounds.radius ||= 1;
    const oldVisibility=new Map((same ? active.scene.parts : []).map(p=>[p.id,p.visible]));
    if (!same && initializedEntity!==id) hidden.clear();
    for (const part of !active && initializedEntity===id ? [] : next.parts) {
      if (oldVisibility.has(part.id) && oldVisibility.get(part.id)!==part.visible && part.visible) hidden.delete(part.id);
      if (!part.visible && oldVisibility.get(part.id)!==false) hidden.add(part.id);
    }
    fitEntityShadows(sun,model);
    initializedEntity=id;
    active={id,scene:next,view};
    fitTool?.scan(next.parts,view.surfaces);
    document.getElementById("water-controls").hidden=!next.hull;
    const key=JSON.stringify([id,next.flightDeck,next.elevators,next.objects?.filter(o=>o.route || o.zone).map(o=>[o.id,o.route,o.zone])]);
    if (key!==layoutKey) {
      layoutKey=key;
      network=next.flightDeck && new FlightNetwork(next.flightDeck,next.objects ?? [],next);
      showAircraftTypes();
    }
    if (incoming) retained={cachedGeometry:incoming.cachedGeometry,cachedTextures:incoming.cachedTextures};
    if (!same) animationSeconds = 0;
    showElevators(next,same);
    clips=previewClips(next.elevators ?? [],view.nodes,next.aircraftClips);
    chooser.replaceChildren(...clips.map((clip,i)=>{
      const label=document.createElement("label"), box=document.createElement("input"), duration=document.createElement("small");
      box.type="checkbox";
      box.value=String(i);
      duration.textContent=clip.duration.toFixed(2)+" s";
      label.append(box,clip.label,duration);
      return label;
    }));
    document.getElementById("deckZones-filter").hidden = !next.objects?.some(obj=>obj.zone);
    for (const kind of ["taxiPaths","airPaths"] as const)
      document.getElementById(kind+"-filter").hidden = !next.objects?.some(obj=>obj.route?.kind===kind);
    sampleSpins = bindEntitySpins(view.nodes,next.spins);
    inspector.setParts([...next.parts,...(next.objects || []),...(next.particles || [])],documentUri);
    setParticles(id,next.particles);
    sampleSpins?.(animationSeconds);
    syncPlayback();
    excluded=excludedOverlays(next,mode);
    if (excluded.has(pickedObject)) pickedObject=undefined;
    syncArcs();
    if (staged) {
      showOutline(view.outline,"",undefined,same);
      if (!same || !objectLabels.has(pickedObject)) pickedObject=undefined;
      if (pickedObject) selectObject(pickedObject,false);
    } else {
      inspector.refreshLinks(outline);
    }
    focusTraffic();
    showArcValues();
    changed();
    if (!same && streamMoved && staged) {
      camera.position.add(staged.model.position);
      controls.target.add(staged.model.position);
      controls.update();
    } else if (!same) frame();
    canvas.setAttribute("aria-label",[id,selectedAppearance].filter(Boolean).join(" · ")+" 3D preview");
    fit.hidden=false;
    document.body.classList.remove("loading");
    status.textContent="Drag to orbit · Scroll to zoom";
    return true;
  } catch (error) {
    if (staged && staged.model!==model) dispose(staged.model);
    if (current===revision) { document.body.classList.remove("loading"); status.textContent=error.message; }
  } finally {
    if (incoming) {
      if (!staged || staged.model!==model) restoreOrbit?.();
      restoreOrbit=undefined;
      incoming.dispose(!!staged && staged.model===model);
      stream=undefined;
      if (model) model.visible=true;
      paintStream();
    }
  }
}

let meshMaterialMaps = new Map<string,string>();
let lastModelSource: {data: any; layout?: ReturnType<typeof objLayout>};
async function applyMeshMaterials(group:Group) {
  const assigned = new Map<string,MeshPhongMaterial>(), textures = new Map<string,Promise<Texture>>();
  for (const [name,url] of meshMaterialMaps) {
    if (url && !textures.has(url)) textures.set(url,new TextureLoader().loadAsync(url));
    const material = new MeshPhongMaterial();
    if (url) { material.map = await textures.get(url); material.map.colorSpace = SRGBColorSpace; }
    else material.userData.missingDiffuse = true;
    assigned.set(name,material);
  }
  const originals = new Set<MeshPhongMaterial>(), retained = new Set<MeshPhongMaterial>(), used = new Set<MeshPhongMaterial>();
  group.traverse(node=>{
    if (!(node instanceof Mesh)) return;
    const replacement = assigned.get(node.name) ?? assigned.get(node.geometry.name);
    for (const material of [node.material].flat()) (replacement ? originals : retained).add(material);
    if (replacement) { node.material = replacement; used.add(replacement); }
  });
  const retainedTextures = new Set([...retained].flatMap(material=>Object.values(material).filter(value=>value instanceof Texture)));
  for (const material of originals) if (!retained.has(material)) {
    for (const value of Object.values(material)) if (value instanceof Texture && !retainedTextures.has(value)) value.dispose();
    material.dispose();
  }
  for (const material of assigned.values()) if (!used.has(material)) material.dispose();
  const activeMaps = new Set([...used].map(m=>m.map));
  for (const pending of textures.values()) { const map = await pending; if (!activeMaps.has(map)) map.dispose(); }
}

async function load(data, layout?: ReturnType<typeof objLayout>) {
  const current = ++revision;
  sampleSpins = undefined;
  setParticles();
  network=undefined; traffic=undefined; layoutKey=undefined; trafficGroup.visible=false;
  liftStates.clear();doorStates.clear();
  syncPlayback();
  let next;
  try {
    let loading = false;
    const manager = new LoadingManager();
    manager.onStart = () => { loading = true; };
    manager.onLoad = () => {
      loading = false;
      if (current === revision && next && model === next) { markMissingMaps(next); updateDisplay(); }
    };
    if (data.type === "fbx") {
      if (data.error) throw Error(data.error);
      const base = new URL(".", data.url).href;
      if (data.scene) next = previewFbx(data.scene, base, manager);
      else {
        const response = await fetch(data.url, { cache: "no-store" });
        if (!response.ok) throw Error("Could not read FBX (" + response.status + ").");
        const buffer = await response.arrayBuffer();
        if (current !== revision) return;
        try {
          next = new FBXLoader(manager).parse(buffer, base);
          if (new Box3().setFromObject(next).isEmpty()) throw Error("Empty FBX preview");
        } catch {
          if (next) dispose(next);
          vscode.postMessage({type:"fbxFallback", revision:data.revision});
          return;
        }
      }
    } else {
      next = previewObj(data.text, layout);
      if (data.url) await loadObjDiffuseMaps(next, data.url, manager);
      if (current !== revision) { dispose(next); return; }
    }
    if (meshMaterialMaps.size) {
      await applyMeshMaterials(next);
      if (current !== revision) { dispose(next); return; }
    }
    const nextBounds = new Box3().setFromObject(next).getBoundingSphere(bounds.clone());
    if (!Number.isFinite(nextBounds.radius) || nextBounds.isEmpty()) throw Error("No drawable geometry in this model.");
    if (model) { scene.remove(model); dispose(model); }
    model = next;
    bounds.copy(nextBounds);
    if (data.nodes) showOutline(data.nodes,"",fbxUri);
    if (!loading) markMissingMaps(model);
    bounds.radius ||= 1;
    model.position.sub(bounds.center);
    bounds.center.set(0,0,0);
    scene.add(model);
    applyDisplay(model, categories, hidden, {...settings, missingTextureColor});
    frame();
    fit.hidden = false;
    status.textContent = "Drag to orbit · Scroll to zoom";
  } catch (error) {
    if (current !== revision) return;
    if (next && next !== model) dispose(next);
    draw();
    fit.hidden = !model;
    status.textContent = (model ? "Preview is stale. " : "") + error.message;
  }
}

try {
  renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.autoClear = false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  canvas.addEventListener("contextmenu", event => {
    if (!document.body.dataset.vscodeContext) return;
    // OrbitControls consumes the canvas event. Forward it to VS Code outside the controls.
    event.preventDefault();
    event.stopImmediatePropagation();
    document.body.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY, button: event.button
    }));
  });
  if (!fitTool) editor=submodelEditor(camera,canvas,()=>{renderer.shadowMap.needsUpdate=true;draw();},
    enabled=>{controls.enabled=enabled;},syncPlayback,id=>{
      const part=active?.scene.parts.find(p=>p.id===id);
      if (part?.collider) {
        settings.colliders=true;
        document.querySelector<HTMLInputElement>("#colliders").checked=true;
        hidden.delete(id);
        changed();
      }
      selectObject(id,false);
    },frameSelected,message=>vscode.postMessage(message),id=>{
      // Role colors and wireframes obscure the saved tint after applying the edit.
      hidden.delete(id);
      settings.meshes=true;
      document.querySelector<HTMLInputElement>("#meshes").checked=true;
      meshSelect.value="shaded";
      settings.meshColored=settings.meshWireframe=false;
      changed();
    });
  controls = new OrbitControls(camera, canvas);
  controls.addEventListener("start",()=>{if (streamFramed) streamMoved=true;});
  controls.addEventListener("change", draw);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  resize();
  window.addEventListener("resize", resize);
  if (search) outline.addEventListener("toggle", resize);
  fit.addEventListener("click",()=>{if (!shots.fit()) frame(true);});
} catch {
  status.textContent = "The model preview needs WebGL 2. Check graphics acceleration in VS Code.";
}

const palette=kitDrop(canvas,camera,()=>active?.view.nodes.get("models"),()=>streamVersion,
  ()=>!active || !!stream || (editor?.editing && document.querySelector<HTMLSelectElement>("#edit-target").disabled),
  message=>vscode.postMessage(message),draw);
const taxiButton=document.createElement("button");
taxiButton.textContent="Edit flight deck";
taxiButton.hidden=true;
document.getElementById("open-unit-card")?.after(taxiButton);
taxiButton.onclick=()=>{
  if (!taxiData || taxi || !active || stream) return;
  const version=streamVersion;
  editor?.suspend(true);
  taxi=editTaxiways(taxiData,active.scene.elevators,pickedObject?.replace(/^object:/,""),draw,
    layout=>vscode.postMessage({type:"applyTaxi",version,layout}),
    ()=>{taxi=undefined;editor?.suspend(false);draw();},active.view.nodes.get("models"));
  draw();
};
let fbxUri: string;
window.addEventListener("message", ({ data }) => {
  if (data.type==="taxiResult") {taxi?.result(data.error);return;}
  if(data.type==="previewQuery"){
    void (async()=>{
      const respond=(value:object)=>vscode.postMessage({type:"previewResult",id:data.id,...value});
      try {
        const current=active,action=data.action;
        if(!current || !controls || stream || streamVersion!==data.version) throw Error("Preview is loading.");
        if(action.type==="capture") await waitForTextures(current.view.textures);
        if(current!==active || streamVersion!==data.version) throw Error("Preview changed. Retry.");
        const result=action.type==="capture"
          ? capturePreview(renderer,scene,camera,bounds,current.view.nodes,action,render)
          : clearance(current.view.nodes,action.first,action.second);
        respond({result});
      } catch(error) {respond({error:error.message});}
    })();
    return;
  }
  if (["kitPalette","kitResults","kitThumb","kitPlacement"].includes(data.type)) {palette?.(data);return;}
  if (data.type==="kitSelected") {
    selectObject(data.id,false);
    const edit=document.getElementById("edit-part");
    if (!editor?.editing && active?.view.nodes.has(data.id)) edit.click();
    return;
  }
  if (data.type==="focusFlight") {
    modeSelect.value="Flight";
    modeSelect.dispatchEvent(new Event("change"));
    selectObject(data.id==="flightdeck" ? undefined : "object:"+data.id,true);
    return;
  }
  if (data.type === "missingTextureColor" && isMissingTextureColor(data.value)) {
    textureSelect.value = missingTextureColor = data.value;
    textureSelect.title = data.project ? "Saved in project settings" : "Applies to this window. Open a folder to save a project setting.";
    updateDisplay();
    return;
  }
  if (data.type === "meshMaterials") {
    meshMaterialMaps = new Map(data.maps);
    if (lastModelSource && controls) void load(lastModelSource.data,lastModelSource.layout);
    return;
  }
  if (data.type === "meshFlags") {
    meshTags = new Map(data.entries.map(([name, flags]) => [name, new Map(flags)]));
    matchFlags = meshFlagMatcher(data.rules, meshTags);
    const orderChanged = canEditTags !== data.editable || JSON.stringify(meshOrder) !== JSON.stringify(data.order ?? []);
    meshOrder = data.order ?? [];
    canEditTags = data.editable;
    const error = document.getElementById("sidecar-error");
    error.textContent = data.error;
    error.hidden = !data.error;
    if (orderChanged && redrawOrder) redrawOrder();
    else updateFlagRows.forEach(update => update());
    updateDisplay();
    return;
  }
  if (data.type==="focusCollider") {fitTool?.focus(data.id);return;}
  if (data.type==="compareMeshes" && !fitTool && active) {
    comparing=data.ids;
    const box=new Box3();
    for (const id of comparing) {
      const node=active.view.nodes.get(id);
      if (node) {
        node.updateWorldMatrix(true,true);
        box.expandByObject(node);
      }
    }
    if (!box.isEmpty()) fitExtent(box.getBoundingSphere(new Sphere()),camera.position.clone().sub(controls.target));
    else draw();
    return;
  }
  if (data.type==="entityTransforms") {
    const resync=()=>vscode.postMessage({type:"transformResync",version:data.version});
    if (!active || stream || data.previous!==streamVersion) {resync();return;}
    streamVersion=data.version;
    palette?.({type:"kitCancel"});
    releaseClip();
    editor?.loading();
    const next={...active.scene,parts:updatedParts(active.scene.parts,data.changes)};
    void loadEntity(active.id,next,data.documentUri).then(applied=>{
      if (!applied) resync();
      else if (streamVersion===data.version)
        editor?.ready(data.version,data.editable,next.parts,active.view.nodes,pickedObject);
    });
    return;
  }
  if (data.type==="transformError") {editor?.failed(data.message);return;}
  if (data.type === "entityLoading" || data.type === "entityError") {
    if (data.type==="entityError" && data.version!==streamVersion) return;
    if (data.version<streamVersion) return;
    taxiButton.hidden=true;
    palette?.({type:"kitCancel"});
    releaseClip();
    editor?.loading();
    streamVersion=data.version;
    comparing=[];
    fitTool?.reset(data.type==="entityError" ? data.message : undefined);
    clearStream();
    if (controls) paintStream();
    revision++;
    document.body.classList.toggle("loading", data.type === "entityLoading");
    status.textContent = data.message || (model ? "Refreshing entity…" : "Reading entity catalogue…");
    if (data.type==="entityLoading" && controls && !model && data.parts && settings.colliders) {
      stream=new EntityStream(data.parts,true,new LoadingManager());
      const count=stream.showPrimitives(settings,hidden);
      if (count) {
        showStream();
        status.textContent=count+" primitive colliders · Reading entity catalogue…";
      }
    }
    return;
  }
  if (data.type==="entityChunk") {
    if (data.version!==streamVersion || !controls) return;
    const chunk=data.chunk;
    if (chunk.kind==="parts") {
      const moved=streamMoved;
      clearStream();
      streamMoved=moved;
      streamedMeshes=streamedTextures=0;
      status.textContent="Loading base mesh…";
      const manager=new LoadingManager();
      const batch=stream=new EntityStream(chunk.parts,active?.id!==data.entity,manager);
      manager.onProgress=()=>{if (stream===batch && streamFramed) paintStream();};
      if (batch.showPrimitives(settings,hidden)) showStream();
    } else if (stream) {
      if (chunk.kind==="texture") streamedTextures++;
      else streamedMeshes++;
      const part=stream.parts.find(p=>p.id===chunk.part);
      const stage=chunk.kind==="texture"?"Applying texture":part?.collider?"Loading collider":"Loading mesh";
      status.textContent=stage+" · "+(part?.name??chunk.part)+" · "+streamedMeshes+" meshes · "+streamedTextures+" textured";
      const visible=stream.append(chunk,settings,hidden,retained);
      if (visible) showStream(chunk.part==="models");
      else if (streamFramed) paintStream();
    }
    return;
  }
  if (data.type==="entityResolving") {
    if (data.version===streamVersion) status.textContent=data.message || "Resolving model sources…";
    return;
  }
  if (data.type === "entityChoices") {
    if (data.version!==streamVersion) return;
    outline.querySelector("summary").textContent = "Entity hierarchy";
    document.getElementById("arc-filter").hidden = false;
    selectedEntity = data.entity; selectedAppearance = data.appearance; selectedLoadout=data.loadout;
    for (const [select,choices,value] of [[entitySelect,data.entities,selectedEntity],[appearanceSelect,data.appearances,selectedAppearance],[loadoutSelect,data.loadouts ?? [],selectedLoadout]] as const) {
      if (choices.length!==select.length || choices.some((c,i)=>select.options[i].value!==c.id || select.options[i].text!==c.label))
        select.replaceChildren(...choices.map(c=>new Option(c.label,c.id)));
      if (select.value!==(value || "")) select.value=value || "";
    }
    showLoadout(data.loadoutInfo,data.loadoutYear);
    showModelSources(data.modelSources ?? []);
    picker.hidden = false;
    entitySelect.disabled = data.entities.length === 1;
    const appearanceLabel = picker.querySelector<HTMLLabelElement>("#appearance-label");
    appearanceLabel.textContent = data.appearances.some(c=>/^squadron/i.test(c.id)) ? "Squadron" : "Variant";
    picker.querySelector<HTMLElement>("#loadout-label").hidden=loadoutSelect.hidden=!data.loadouts?.length;
    appearanceLabel.hidden = appearanceSelect.hidden = !data.appearances.length;
    return;
  }
  if (data.type==="shotUpdate") {
    if (model && data.version===streamVersion) shots.update(data.shots,model.position);
    return;
  }
  if (data.type === "entityScene") {
    if (data.version!==undefined && streamVersion!==undefined && data.version!==streamVersion) return;
    if (stream) Object.assign(data.scene,{geometry:stream.geometry,textures:stream.textures});
    const notes: string[] = data.scene.warnings;
    const rows=notes.map(note=>{const p=document.createElement("p");p.textContent=note;return p;});
    (data.scene as EntityScene).notes?.forEach(({message,links},i)=>{
      const row=document.createElement("p");
      row.textContent=message;
      links.forEach(({source,name},j)=>{
        const button=document.createElement("button");
        button.textContent=name+(source.uri===data.documentUri ? " · local" : " · inherited");
        button.title="["+source.header+"] "+(source.property?.name ?? "");
        button.onclick=()=>vscode.postMessage({type:"openEntityPart",id:"note:"+i+":"+j});
        row.append(" ",button);
      });
      rows.push(row);
    });
    warnings.hidden = !rows.length;
    warnings.querySelector("summary").textContent = "Preview notes ("+rows.length+")";
    warnings.querySelector("div").replaceChildren(...rows);
    const report=(applied:boolean)=>vscode.postMessage({type:"entityRendered",version:data.version,applied,
      digests:applied && retained ? [...retained.cachedGeometry.keys(),...retained.cachedTextures.keys()] : []});
    if (controls) void loadEntity(data.entity,data.scene,data.documentUri,stream).then(applied=>{
      report(!!applied);
      if (applied && data.version===streamVersion) {
        taxiData=data.taxi;
        taxiButton.textContent=taxiData?.helicopter||taxiData?.newDeck&&taxiData.hifr?"Edit refuelling":taxiData?.newDeck?"Add flight deck":"Edit flight deck";
        taxiButton.hidden=!data.taxi && !data.taxiError;
        taxiButton.disabled=!data.taxi;
        taxiButton.title=data.taxiError || (taxiData?.helicopter?"Edit the helicopter refuelling connection":"Edit taxiways, refuelling points, deck operations and zones");
        editor?.ready(data.version,data.editable,data.scene.parts,active.view.nodes,pickedObject);
        shots.update(data.shots,model.position);
      }
    });
    else { document.body.classList.remove("loading"); status.textContent = "The entity preview needs WebGL 2."; report(false); }
    return;
  }
  if (data.type === "modelInvalidated") {
    revision++;
    lastModelSource = undefined;
    status.textContent = "Reloading model…";
    return;
  }
  if (data.type === "outline") {
    showOutline(data.nodes || [], data.error || (data.nodes?.length ? "" : "No model nodes in this scene."), fbxUri);
    return;
  }
  if (data.type !== "model" && data.type !== "fbx") return;
  fbxUri = data.type === "fbx" ? data.uri : undefined;
  document.body.dataset.vscodeContext = JSON.stringify({spIniExportUri:data.sourceUri, spIniFbxUri:fbxUri});
  let layout: ReturnType<typeof objLayout>;
  if (data.type === "fbx") {
    if (!controls && data.nodes) showOutline(data.nodes,"",fbxUri);
    else if (!model) showOutline([], data.error || "Reading model hierarchy…");
  } else {
    outline.querySelector("summary").textContent = "Objects and groups";
    layout = objLayout(data.text);
    showOutline(layout.nodes);
  }
  lastModelSource = {data,layout};
  if (controls) void load(data, layout);
});
vscode.postMessage({ type: "ready",entity:selectedEntity,appearance:selectedAppearance,loadout:selectedLoadout,loadoutYear,modelSources:selectedSources });
