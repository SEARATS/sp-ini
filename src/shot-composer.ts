import {shotCompare} from "./shot-compare";
import type {Vector3} from "three";
import {screenshotCamera} from "./screenshot-camera";
import {shotLimits,type CameraField,type ShotView} from "./screenshot-views";

const fields:[CameraField,string][]=[
  ["yaw","Yaw °"],["pitch","Pitch °"],["distance","Distance m"],["fov","FOV °"],
  ["right","Right m"],["up","Up m"],["forward","Forward m"]
];

export function shotComposer(begin:()=>void,end:()=>void,draw:()=>void,send:(message:unknown)=>void) {
  const open=document.createElement("button");
  open.hidden=true;
  open.textContent="Frame shot";
  document.querySelector("aside").append(open);
  const panel=document.createElement("form");
  panel.id="shot-composer";
  panel.hidden=true;
  panel.innerHTML=`<header><strong>Frame shot</strong><button type="button" title="Close (Esc)" aria-label="Close"><i class="codicon codicon-close"></i></button></header>
    <select aria-label="Camera"></select>
    <fieldset><legend>Camera</legend></fieldset>
    <fieldset><legend>Focus offset</legend></fieldset>
    <footer><button type="submit">Apply to INI</button><button type="reset">Discard</button></footer>
    <div role="status"></div>`;
  document.body.append(panel);
  const picker=panel.querySelector("select"),apply=panel.querySelector<HTMLButtonElement>('[type="submit"]');
  const reset=panel.querySelector<HTMLButtonElement>('[type="reset"]'),status=panel.querySelector<HTMLElement>('[role="status"]');
  const comparison=shotCompare(panel,draw);
  const inputs=new Map<CameraField,HTMLInputElement>();
  let views:ShotView[]=[],revision:number,position:Vector3,draft:ShotView,pending=false;
  let preview:ReturnType<typeof screenshotCamera>["camera"];
  const selected=()=>views[picker.selectedIndex];
  for(const [key,label] of fields){
    const row=document.createElement("label"),input=document.createElement("input");
    const [,min,max]=shotLimits[key];
    input.type="number";input.min=String(min);input.max=String(max);
    input.step="any";input.required=true;
    input.oninput=refresh;
    row.append(label,input);
    panel.querySelectorAll("fieldset")[inputs.size<4?0:1].append(row);
    inputs.set(key,input);
  }
  function refresh(){
    const base=selected();
    const valid=panel.checkValidity();
    for(const input of inputs.values())input.readOnly=pending;
    const dirty=fields.some(([key])=>inputs.get(key).valueAsNumber!==base[key]);
    apply.disabled=pending||!valid||!dirty;
    reset.disabled=pending||!dirty;
    picker.disabled=pending||dirty;
    status.textContent=valid?(dirty?"Apply or discard to switch cameras.":"Esc returns to camera guides."):"Enter a value within the allowed range.";
    if(valid){
      draft={...base};
      for(const [key,input] of inputs)draft[key]=input.valueAsNumber;
      preview=screenshotCamera(draft,position,draft.aspect).camera;
      draw();
    }
  }
  function load(){
    for(const [key,input] of inputs)input.value=String(selected()[key]);
    refresh();
  }
  open.onclick=()=>{
    if(!views.length)return;
    panel.hidden=false;
    load();
    begin();
    picker.focus();
  };
  panel.querySelector("header button").addEventListener("click",end);
  picker.onchange=load;
  panel.onreset=event=>{event.preventDefault();load();};
  panel.onsubmit=event=>{
    event.preventDefault();
    if(apply.disabled)return;
    const values:Partial<Record<CameraField,number>>={};
    for(const [key] of fields)if(draft[key]!==selected()[key])values[key]=draft[key];
    pending=true;
    refresh();
    status.textContent="Applying…";
    send({type:"applyShot",shotRevision:revision,name:draft.name,values});
  };
  return {
    close(){comparison.release();panel.hidden=true;},
    get active(){return !panel.hidden;},
    clear(){if(!panel.hidden)end();open.hidden=true;views=[];},
    update(shots:ShotView[],origin:Vector3,version?:number){
      const name=selected()?.name;
      views=version===undefined?[]:shots;
      position=origin;revision=version;
      open.hidden=!views.length;
      picker.replaceChildren(...views.map(shot=>new Option(shot.name,shot.name)));
      picker.selectedIndex=Math.max(0,views.findIndex(v=>v.name===name));
      if(panel.hidden)return;
      if(open.hidden){end();return;}
      const changed=!reset.disabled;
      load();
      if(changed)status.textContent="Source changed. Showing current camera settings.";
    },
    result(error?:string){
      pending=false;
      if(!panel.hidden){refresh();status.textContent=error||"Applied to the open INI. Save to write the file.";}
    },
    frame(){
      if(panel.hidden||!draft)return;
      const {left,top}=panel.getBoundingClientRect();
      return {camera:preview,width:left||window.innerWidth,height:top||window.innerHeight,comparison,name:draft.name};
    }
  };
}
