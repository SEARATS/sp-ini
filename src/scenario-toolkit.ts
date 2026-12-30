import type {UnitInfo} from "./scenario-details";
import type {IniSection} from "./ini";
import type {Point,Scenario} from "./scenario";
import type {Fleet} from "./scenario-placement";
import type {Equipment} from "./scenario-equipment";
import type {Chart} from "./scenario-map";
import {directionDial,type DialOptions} from "./scenario-direction";

export type Edit=import("./scenario-attacks").AttackEdit|{triggerTree:import("./scenario-triggers").TriggerTree}|{trigger:import("./scenario-triggers").TriggerEdit}|{traffic:import("./scenario-traffic").TrafficEdit}|{section:string;source:string};
export interface Tool {
  dispose?:()=>void;
  cancelGesture?:()=>boolean;
  messageKey?:string;
  openMessage?:(key:string,from:string)=>void;
  backToLogic?:()=>void;
  newTrigger?:()=>void;
  chooseUnit?:(id:string)=>void;
  orderEquipment?:(id:string,handler:(eq:Equipment)=>void)=>void;
  attackPlan?:import("./scenario-attacks").AttackPlan;
  previewAttack?:(start:number,edits:import("./scenario-attacks").AttackEdit)=>void;
  newItem?:{kind:string;side?:string};
  presets?:Fleet[];
  canLeave?:()=>boolean;
  playback?:import("./scenario-playback-view").Playback;
  playFrom?:(time:number,id:string)=>void;
  graphPositions:Record<number,{x:number;y:number}>;
  body:HTMLElement;doc:Scenario;selected:string;catalog:Map<string,UnitInfo>;locked:boolean;
  formation?:{name:string;ids:string[]};
  equipmentBatch?:(data:Record<string,Equipment>)=>void;
  catalogLoaded?:()=>void;
  hiddenUnits?:Set<string>;
  shipping?:import("./scenario-shipping").Shipping;
  ais?:(msg:{data?:import("./scenario-ais").ImportResult;progress?:string;error?:string})=>void;
  cancelAis?:()=>void;
  refreshShipping?:(data:import("./scenario-shipping").Shipping)=>void;
  elevation:(p:Point)=>Promise<number|undefined>;
  heights:(points:Point[])=>Promise<number[]>;
  label:(s:IniSection)=>string;map:Chart;point:Point;ids:string[];
  commit:(edit:Edit,focus?:string)=>void;select:(id:string,pan?:boolean)=>void;
  status:(s:string)=>void;guard:(f:()=>void)=>void;draw:()=>void;
  pick?:(p:Point,heading?:number)=>void;finish?:()=>void;back?:()=>void;
  aim?:(p?:Point,heading?:number)=>void;
  lines:{points:Point[];color?:string;closed?:boolean;inner?:boolean}[];dots:{p:Point;label?:string;color?:string;course?:number;icon?:{key:string;ink:string}}[];
  roster?:Fleet;groups:Fleet[];library?:(items:Fleet[])=>void;request:(msg:object)=>void;
  drag?:(p:Point,index:number,snap?:boolean)=>void;
}
export const el=<K extends keyof HTMLElementTagNameMap>(tag:K,parent:HTMLElement,text="",cls="")=>{
  const n=document.createElement(tag);n.className=cls;n.textContent=text;parent.append(n);return n;
};
export const row=(p:HTMLElement)=>el("div",p,"","tool-row");
export function action(parent:HTMLElement,label:string,run:()=>void,style="",icon="") {
  const b=el("button",parent,"",style);b.type="button";b.title=label;b.ariaLabel=label;
  if(icon)el("span",b,"","codicon codicon-"+icon);
  b.append(label);b.onclick=run;return b;
}
export function input(parent:HTMLElement,label:string,value:string,kind="text") {
  const root=el("label",parent,label,"tool-field"),field=el("input",root);
  field.type=kind;field.value=value;field.ariaLabel=label;return field;
}
type SearchHit={label:string;detail?:string;choose:()=>void};
export function addSearch(parent:HTMLElement,placeholder:string,choices?:()=>SearchHit[]) {
  const box=el("div",parent,"","add-search");
  const search=el("input",box);search.type="search";search.ariaLabel=search.placeholder=placeholder;
  if(!choices)return search;
  const matches=el("div",box,"","add-results scroll");
  matches.hidden=true;
  function filter(){
    const terms=search.value.trim().toLowerCase();
    matches.replaceChildren();matches.hidden=!terms;
    if(!terms)return;
    for(const hit of choices()){
      if(!(hit.label+" "+(hit.detail||"")).toLowerCase().includes(terms))continue;
      const b=action(matches,hit.label,()=>{
        search.value="";filter();search.focus();hit.choose();
      });
      if(hit.detail)el("small",b,hit.detail);
      if(matches.childElementCount===40)break;
    }
    if(!matches.childElementCount)el("small",matches,"No matches");
    matches.scrollTop=0;
  }
  search.oninput=filter;
  box.onkeydown=e=>{
    if(matches.hidden)return;
    const buttons=Array.from(matches.querySelectorAll("button")),i=buttons.indexOf(e.target as HTMLButtonElement);
    if(e.key==="Enter"&&i<0)buttons[0]?.click();
    else if(e.key==="ArrowDown")buttons[Math.min(i+1,buttons.length-1)]?.focus();
    else if(e.key==="ArrowUp"&&i>=0)(buttons[i-1]??search).focus();
    else return;
    e.preventDefault();
  };
  return search;
}
export function numeric(parent:HTMLElement,label:string,value:number,min=0,max=9999,step=1) {
  const f=input(parent,label,String(value),"number");f.min=String(min);f.max=String(max);f.step=String(step);return f;
}
export function angleInput(parent:HTMLElement,label:string,value:number,step=1,options?:DialOptions) {
  const root=el("div",parent,"","tool-angle");
  const field=numeric(root,label,value,0,360,step);
  field.required=true;
  const sync=directionDial(root,field,options);
  // Plot drags and preset loads update the readout without firing another edit.
  return {field,set(angle:number){field.value=String(angle);sync();}};
}
export function number(f:HTMLInputElement) {
  if(!f.value||!f.checkValidity())throw Error("Check "+f.ariaLabel+" ("+f.min+"–"+f.max+").");
  return f.valueAsNumber;
}
export function pick(parent:HTMLElement,label:string,options:(string|[string,string])[],value?:string) {
  const root=el("label",parent,label,"tool-field"),s=el("select",root);
  s.ariaLabel=label;
  for(const opt of options)s.add(typeof opt==="string"?new Option(opt,opt):new Option(opt[1],opt[0]));
  if(value!==undefined){
    if(!Array.from(s.options).some(o=>o.value===value))s.add(new Option(value,value));
    s.value=value;
  }
  return s;
}
export function toggle(parent:HTMLElement,label:string,on=false) {
  const root=el("label",parent,"","tool-check"),f=el("input",root);f.type="checkbox";f.checked=on;root.append(label);return f;
}
export function applyButton(t:Tool,label:string,apply:()=>void,parent=t.body) {
  const b=action(parent,label,()=>t.guard(apply),"primary","check");b.disabled=t.locked;return b;
}
export function optionLabel(t:Tool,id:string) {
  const s=t.doc.sections.find(s=>s.name===id);
  return s?t.label(s):id;
}
export function multiPoint(t:Tool,points:Point[],render:()=>void){
  const controls=row(t.body);
  let drawing=true;
  const draw=action(controls,"Finish",()=>t.finish());
  const undo=action(controls,"Undo point",()=>t.back(),"","discard");
  t.finish=()=>{drawing=!drawing;draw.ariaLabel=draw.title=draw.textContent=drawing?"Finish":"Resume drawing";t.pick=drawing?add:undefined;};
  function add(p:Point){
    points.push(p);render();
  }
  t.pick=add;
  t.back=()=>{points.pop();render();};
  t.drag=(p,i)=>{if(i<points.length){points[i]=p;render();}};
  undo.title="Backspace removes the last point";
  const hint=el("small",t.body,"Click the chart to draw. Drag points to adjust. Enter finishes and Esc closes.");
  return (visible:boolean)=>{controls.hidden=hint.hidden=!visible;};
}
