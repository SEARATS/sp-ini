import {conditionList} from "./variable-condition-view";
import {listField,orderedList} from "./scenario-lists";
import type {IniSection} from "./ini";
import {missionSuggestions,optionLabel,pretty,recoveryPoints} from "./scenario-fields";
import {find,get,kinds,unitPattern,type Scenario} from "./scenario";
import {symbolKind,symbolKinds,domains,iconSides,symbolColors} from "./scenario-symbols";
import type {UnitInfo} from "./scenario-details";
import {heading,rad} from "./scenario-placement";

export type Option={value:string;label:string};
type Data={doc:Scenario;catalog:UnitInfo[];label:(s:IniSection)=>string};
export function types(units:UnitInfo[],kind:string) {
  return units.filter(u=>u.kinds?.includes(kind.toLowerCase())).map(u=>({
    value:u.name,label:u.title&&u.title!==u.name?u.title+" · "+u.name:u.name
  })).sort((a,b)=>a.label.localeCompare(b.label));
}

export function properties(data:Data,s:IniSection,key:string) {
  const {doc,catalog,label}=data;
  const unit=unitPattern.exec(s.name);
  const units=()=>doc.sections.filter(t=>unitPattern.test(t.name));
  const ref=(t:IniSection)=>{
    const title=label(t);
    return {value:t.name,label:title===t.name?t.name:title+" · "+t.name};
  };
  const sameSide=()=>units().filter(t=>t.name!==s.name&&unitPattern.exec(t.name)[1].toLowerCase()===unit?.[1].toLowerCase());
  if(unit&&/^(Type|DynamicGenerationAllowedTypes)$/i.test(key))return types(catalog,unit[2]);
  if(/^DynamicGenerationSpawnZone$/i.test(key))return (find(doc,"Zones")?.keys??[])
    .filter(k=>/^Zone\d+$/i.test(k.name)).map(k=>({value:k.value,label:k.value}));
  if(/^AllowedUnits$/i.test(key))return types(catalog,get(s,"UnitType")||"Vessel");
  if(unit&&/^recoverypoint$/i.test(key)) {
    return [{value:"",label:"Automatic"},...recoveryPoints(doc,s).map(ref),
      ...sameSide().filter(t=>catalog.some(u=>u.flightDeck&&u.name.toLowerCase()===get(t,"Type")?.toLowerCase()))
        .map(t=>({value:"HomeBase:"+t.name,label:"Home base · "+label(t)}))];
  }
  if(unit&&/^homebase$/i.test(key))return [{value:"",label:"None"},...sameSide().map(ref)];
  if(unit&&/^(?:loadoutvariant|(?:variant|squadron)reference)$/i.test(key)) {
    const info=catalog.find(u=>u.name.toLowerCase()===get(s,"Type")?.toLowerCase());
    if(/^loadoutvariant$/i.test(key))return (info?.loadouts??[]).map(value=>({value,label:value}));
    return Object.entries(info?.variants??{}).filter(([id])=>id.startsWith(/^variant/i.test(key)?"variant":"squadron"))
      .map(([id,title])=>({value:id[0].toUpperCase()+id.slice(1),label:title+" · "+id}));
  }
  if(/^(spawnfrom|despawnat|positionrelativeto|.*_recoveryhost|.*_units|action_units|attachedunits|attachedairbases)$/i.test(key))return units().map(ref);
  if(/_unittypes$/i.test(key))return catalog.map(u=>({value:u.name,label:u.title?u.title+" · "+u.name:u.name}));
  if(/_(enabletriggers|disabletriggers|reactivatetriggers|triggers)$/i.test(key))return doc.sections.filter(t=>/^Trigger\d+$/i.test(t.name)&&s!==t).map(ref);
  if(/^action_objectives(completed|failed|cancel)$/i.test(key))return doc.sections.filter(t=>/_objectives$/i.test(t.name))
    .flatMap(t=>t.keys.map(k=>({value:k.name,label:get(find(doc,"Language_en"),"Objective_"+k.name)||k.name})));
  let options=missionSuggestions(doc,s,key);
  if(/^VisibleIn$/i.test(key))options=["CampaignMap","BriefingMap","Mission","None"];
  if(/^AllowedUnitTypes$/i.test(key))options=["Vessel","Submarine","Helicopter","Aircraft","Land"];
  if(/^Weather$/i.test(key))options=["Thunderstorm","Rain","Snow","Fog"];
  if(/^SpawnDifficulty$/i.test(key))options=["Easy","Moderate","Difficult"];
  if(symbolKind(s)) {
    if(/^kind$/i.test(key))options=symbolKinds;
    if(/^side$/i.test(key)&&symbolKind(s)==="uniticon")options=iconSides;
    if(/^domain$/i.test(key))options=domains;
    if(/^(border)?color$/i.test(key))options=symbolColors;
  }
  if(/^condition_(?:.*_)?unittype$/i.test(key))options=kinds;
  return options.map(value=>({value,label:optionLabel(s,key,value)}));
}
const add=<T extends keyof HTMLElementTagNameMap>(parent:HTMLElement,name:T,text?:string)=>{
  const node=document.createElement(name);parent.append(node);if(text)node.textContent=text;return node;
};
// Use native selects for small enums, with a filter for large catalogs. Keep
// unrecognized tokens available even before a mod has finished indexing.
export function picker(parent:HTMLElement,title:string,options:Option[],value:string,change:(v:string)=>void,locked=false) {
  const wrap=add(parent,"div");wrap.className="picker";
  const search=options.length>18&&!locked?add(wrap,"input"):undefined;
  const list=add(wrap,"select");list.ariaLabel=title;list.disabled=locked;
  const show=()=>{
    list.replaceChildren();
    const query=search?.value.trim().toLowerCase();
    const match=options.find(o=>o.value.toLowerCase()===value.toLowerCase());
    if(!match)list.append(new Option(value||"Choose…",value));
    for(const o of options)if(!query||o===match||(o.label+" "+o.value).toLowerCase().includes(query))
      list.append(new Option(o.label,o.value));
    list.value=match?.value??value;
  };
  if(search) {
    search.type="search";search.placeholder="Filter "+pretty(title).toLowerCase()+"…";
    search.ariaLabel="Filter "+title;search.oninput=show;
  }
  show();
  list.onchange=()=>{value=list.value;change(value);};
  return list;
}
function multiple(parent:HTMLElement,key:string,options:Option[],value:string,change:(v:string)=>void,locked:boolean,separator:string) {
  const selected=new Map(value.split(separator).map(t=>t.trim()).filter(Boolean).map(t=>[t.toLowerCase(),t]));
  const all=new Map(options.map(o=>[o.value.toLowerCase(),o]));
  for(const [id,token] of selected)if(!all.has(id))all.set(id,{value:token,label:token});
  const list=add(parent,"details");list.className="ref-picker";
  const summary=add(list,"summary");
  const refresh=()=>summary.textContent=selected.size?[...selected.keys()].map(id=>all.get(id).label.split(" · ")[0]).join(", "):"Select…";
  refresh();
  const search=add(list,"input");search.type="search";search.ariaLabel="Filter "+key;search.placeholder="Filter…";
  const choices=add(list,"div");choices.className="scroll";
  for(const [id,item] of all) {
    const label=add(choices,"label");label.title=item.value;
    const input=add(label,"input");input.type="checkbox";input.value=item.value;input.checked=selected.has(id);input.disabled=locked;
    label.append(item.label);
    input.onchange=()=>{
      if(input.checked&&/^VisibleIn$/i.test(key)) {
        if(id==="none")selected.clear();else selected.delete("none");
        for(const box of choices.querySelectorAll("input"))if(box!==input&&(id==="none"||box.value.toLowerCase()==="none"))box.checked=false;
      }
      if(input.checked)selected.set(id,item.value);else selected.delete(id);
      refresh();change([...selected.values()].join(separator));
    };
  }
  search.oninput=()=>{for(const row of choices.querySelectorAll("label"))row.hidden=!row.textContent.toLowerCase().includes(search.value.trim().toLowerCase());};
}

export const directionKey=/^(Bearing|Heading)$/i;

// The numeric field owns the draft. Never round a typed or loaded bearing
// just to display the needle.
function directionDial(parent:HTMLElement,edit:HTMLInputElement) {
  const dial=add(parent,"div"),needle=add(dial,"span");
  dial.className="direction-dial";
  dial.role="slider";dial.ariaLabel=edit.ariaLabel+" dial";
  dial.ariaValueMin="0";dial.ariaValueMax="360";
  function sync() {
    const valid=!!edit.value.trim()&&Number.isFinite(+edit.value);
    const angle=valid?heading(+edit.value):0;
    needle.hidden=!valid;
    needle.style.transform="rotate("+angle+"deg)";
    dial.ariaValueNow=String(+angle.toFixed(6));
    dial.ariaValueText=valid?dial.ariaValueNow+"° clockwise from north":"Unset";
  }
  edit.addEventListener("input",sync);sync();
  if(edit.readOnly){dial.ariaDisabled="true";return;}
  dial.tabIndex=0;
  dial.title="Click or drag to set degrees clockwise from north. Shift snaps to 15°. Arrow keys adjust by 1°.";
  function set(angle:number) {
    const next=String(+heading(angle).toFixed(6));
    if(edit.value===next)return;
    edit.value=next;
    edit.dispatchEvent(new Event("input",{bubbles:true}));
  }
  function point(e:PointerEvent) {
    const r=dial.getBoundingClientRect();
    const x=e.clientX-r.left-r.width/2,y=r.top+r.height/2-e.clientY;
    if(Math.hypot(x,y)<4)return;
    const step=e.shiftKey?15:1;
    set(Math.round(Math.atan2(x,y)/rad/step)*step);
  }
  dial.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary)return;
    dial.setPointerCapture(e.pointerId);point(e);
  };
  dial.onpointermove=e=>{if(dial.hasPointerCapture(e.pointerId))point(e);};
  dial.onkeydown=e=>{
    const step=e.shiftKey?15:1;
    if(e.key==="Home")set(0);
    else if(e.key==="End")set(359);
    else if(e.key==="ArrowRight"||e.key==="ArrowUp")set(+dial.ariaValueNow+step);
    else if(e.key==="ArrowLeft"||e.key==="ArrowDown")set(+dial.ariaValueNow-step);
    else return;
    e.preventDefault();
  };
}

export function propertyControl(parent:HTMLElement,row:HTMLElement,data:Data,section:IniSection,key:string,value:string,locked:boolean,change:(v:string)=>void,apply:()=>void) {
  const field=listField(section.name,key);
  if(field?.mode==="conditions") {
    parent.append(conditionList(key,/AND$/i.test(key)?"Match all":"Match any",value,locked,change).root);
    return;
  }
  const options=properties(data,section,key);
  if(/^(true|false)$/i.test(value)) {
    const box=document.createElement("input");box.type="checkbox";box.checked=/^true$/i.test(value);box.disabled=locked;
    box.ariaLabel=key;row.prepend(box);row.classList.add("flag");
    const caption=row.querySelector("span");
    if(caption)caption.onclick=()=>box.click();
    box.onchange=()=>change(box.checked?"True":"False");
    return;
  }
  if(field) {
    if(field.mode==="choices"&&options.length)multiple(parent,key,options,value,change,locked,field.separator);
    else orderedList(parent,key,field,options,value,change,locked);
    return;
  }
  if(options.length) {
    const initial=/^recoverypoint$/i.test(key)&&!value&&get(section,"HomeBase")?"HomeBase:"+get(section,"HomeBase"):value;
    picker(parent,key,options,initial,change,locked);
    return;
  }
  const long=value.length>45||/Waypoints|Description|Message|_Formation\d+$/.test(key);
  const edit=long?add(parent,"textarea"):add(parent,"input");
  if(edit instanceof HTMLInputElement&&/_(minimumunits|damagethresholdpercent|arearadiusnm|time)$/i.test(key)) {
    edit.type="number";edit.min="0";edit.step=/minimumunits$/i.test(key)?"1":"any";if(/percent$/i.test(key))edit.max="100";
  }
  edit.value=value;edit.ariaLabel=key;edit.readOnly=locked;
  if(edit instanceof HTMLInputElement&&directionKey.test(key))directionDial(parent,edit);
  edit.oninput=()=>{if(!edit.validity.valid)edit.reportValidity();else change(edit.value);};
  edit.onkeydown=e=>{if(e.key==="Enter"&&(!long||e.ctrlKey)&&edit.validity.valid)apply();};
}
