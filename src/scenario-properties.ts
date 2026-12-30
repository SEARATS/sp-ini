import {unitChoices,percentages,choiceText,type UnitChoice} from "./scenario-choices";
import {usesContent,contentZones,mapItem} from "./scenario-content";
import {conditionList} from "./variable-condition-view";
import {listField,orderedList} from "./scenario-lists";
import type {IniSection} from "./ini";
import {mapColor,missionSuggestions,optionLabel,pretty,recoveryPoints,windDirections} from "./scenario-fields";
import {missionCount,scenarioDefault,scenarioUnit,find,get,kinds,unitPattern,type Scenario} from "./scenario";
import {symbolKind,symbolKinds,domains,iconSides,symbolColors} from "./scenario-symbols";
import type {UnitInfo} from "./scenario-details";
import {directionDial} from "./scenario-direction";

export type Option={value:string;label:string};
type Data={doc:Scenario;catalog:UnitInfo[];label:(s:IniSection)=>string};
export function types(units:UnitInfo[],kind:string) {
  return units.filter(u=>u.kinds?.includes(kind.toLowerCase())).map(u=>({
    value:u.name,label:u.title&&u.title!==u.name?u.title+" · "+u.name:u.name
  })).sort((a,b)=>a.label.localeCompare(b.label));
}

function variantOptions(info:UnitInfo|undefined,air:boolean):Option[]{
  return Object.entries(info?.variants??{}).filter(([id])=>id.startsWith(air?"squadron":"variant"))
    .map(([id,title])=>({value:id[0].toUpperCase()+id.slice(1),label:title+" · "+id}));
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
  if(/^DynamicGenerationSpawnZone$/i.test(key)&&usesContent(doc)){
    try{return contentZones(doc).map(value=>({value,label:value}));}catch{return [];}
  }
  if(/^DynamicGenerationSpawnZone$/i.test(key))return (find(doc,"Zones")?.keys??[])
    .filter(k=>/^Zone\d+$/i.test(k.name)).map(k=>({value:k.value,label:k.value}));
  if(/^AllowedUnits$/i.test(key))return types(catalog,get(s,"UnitType")||"Vessel");
  if(unit&&/^recoverypoint$/i.test(key)) {
    return [{value:"",label:"Automatic"},...recoveryPoints(doc,s).map(ref),
      ...sameSide().filter(t=>catalog.some(u=>u.flightDeck&&u.name.toLowerCase()===scenarioUnit(t)?.shotUnit.toLowerCase()))
        .map(t=>({value:"HomeBase:"+t.name,label:"Home base · "+label(t)}))];
  }
  if(unit&&/^homebase$/i.test(key))return [{value:"",label:"None"},...sameSide().map(ref)];
  if(unit&&/^(?:loadoutvariant|(?:variant|squadron)reference)$/i.test(key)) {
    const type=scenarioUnit(s)?.shotUnit.toLowerCase();
    const info=catalog.find(u=>u.name.toLowerCase()===type);
    if(/^loadoutvariant$/i.test(key))return (info?.loadouts??[]).map(value=>({value,label:value}));
    return variantOptions(info,/^squadron/i.test(key));
  }
  if(/^(spawnfrom|despawnat|positionrelativeto|.*_recoveryhost|.*_units|action_targetunits|attachedunits|attachedairbases)$/i.test(key))return units().map(ref);
  if(/_unittypes$/i.test(key))return catalog.map(u=>({value:u.name,label:u.title?u.title+" · "+u.name:u.name}));
  if(/_(enabletriggers|disabletriggers|reactivatetriggers|triggers)$/i.test(key))return doc.sections.filter(t=>/^Trigger\d+$/i.test(t.name)&&s!==t).map(ref);
  if(/^action_objectives(completed|failed|cancel)$/i.test(key))return doc.sections.filter(t=>/_objectives$/i.test(t.name))
    .flatMap(t=>t.keys.map(k=>({value:k.name,label:get(find(doc,"Language_en"),"Objective_"+k.name)||k.name})));
  let options=missionSuggestions(doc,s,key);
  if(/^VisibleIn$/i.test(key))options=["CampaignMap","BriefingMap","Mission","None"];
  if(/^AllowedUnitTypes$/i.test(key))options=["Vessel","Submarine","Helicopter","Aircraft","Land"];
  if(mapItem(s)){
    if(key==="FillStyle")options=["Solid","RadialGradient","HatchLeft","HatchRight","Crosshatch","Plus","Grid","Cross"];
    if(key==="VisibleIn")options=["Campaign","Briefing","Mission","All","None"];
    if(key==="AllowedUnitTypes")options=["Vessels","Submarines","Helicopters","Aircraft","LandUnits","All","None"];
    if(key==="Type")options=["Deployment","Patrol","Spawn"];
    if(key==="Shape")options=["Rectangle","Oval","Circle","Polygon"];
  }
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
export function picker(parent:HTMLElement,title:string,options:Option[],value:string,change:(v:string)=>void,locked=false,filter=!/^VariantReference$/i.test(title)) {
  const wrap=add(parent,"div");wrap.className="picker";
  const search=filter&&options.length>18&&!locked?add(wrap,"input"):undefined;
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
function choiceEditor(parent:HTMLElement,data:Data,s:IniSection,value:string,locked:boolean,change:(v:string)=>void){
  const kind=unitPattern.exec(s.name)[2],air=/aircraft|helicopter/i.test(kind);
  const options=types(data.catalog,kind);
  const box=add(parent,"div");box.className="unit-choices";
  let rows:UnitChoice[];
  try{rows=unitChoices(value);}catch{
    const raw=add(box,"input");raw.value=value;raw.disabled=locked;raw.ariaLabel="Unit choices";
    raw.oninput=()=>change(raw.value);return;
  }
  let simple=!value.includes("|")&&!rows[0].variants;
  function save(){
    change(simple?rows.map(r=>r.type).join(","):choiceText(rows));
    const odds=percentages(rows);
    box.querySelectorAll("output").forEach((n,i)=>n.value=odds[i]+"%");
  }
  function render(){
    box.replaceChildren();
    const single=simple&&rows.length===1;
    if(!single)add(box,"small",simple?"Equal chance · shared variant and loadout":"Each alternative has its own settings. Preview shows the highest weight.");
    const odds=percentages(rows);
    rows.forEach((r,i)=>{
      const card=add(box,"div");
      const type=picker(card,"Unit type",options,r.type,v=>{
        if(v!==r.type&&!simple){
          const info=data.catalog.find(u=>u.name.toLowerCase()===v.toLowerCase());
          const ids=variantOptions(info,air).map(o=>o.value);
          if(r.variants!=="Random"&&!r.variants.split("/").every(id=>ids.includes(id)))r.variants="Default";
          if(!info?.loadouts?.includes(r.loadout))r.loadout="Default";
        }
        r.type=v;save();if(!single)render();
      },locked);
      if(single)return;
      function icon(parent:HTMLElement,name:string,title:string,run:()=>void){
        const button=add(parent,"button");
        button.className="codicon codicon-"+name;
        button.title=button.ariaLabel=title;
        button.onclick=run;
        return button;
      }
      const filter=type.parentElement.querySelector("input");
      if(filter){
        filter.hidden=true;
        icon(type.parentElement,"search","Filter unit type",()=>{
          filter.hidden=!filter.hidden;
          if(!filter.hidden)filter.focus();
          else {filter.value="";filter.dispatchEvent(new Event("input"));type.focus();}
        });
      }
      const grid=add(card,"div");grid.className="choice-fields";
      function number(parent:HTMLElement,label:string,value:string){
        const input=add(add(parent,"label",label),"input");
        input.type="number";input.disabled=locked;input.value=value;input.ariaLabel=label;
        return input;
      }
      if(!simple){
        const info=data.catalog.find(u=>u.name.toLowerCase()===r.type.toLowerCase());
        const variants=variantOptions(info,air),selected=r.variants.split("/");
        const defaults=["Default","Random"].map(value=>({value,label:value}));
        const title=air?"Squadron":"Variant";
        const next=variants.find(o=>!selected.includes(o.value));
        selected.forEach((id,j)=>{
          const line=add(grid,"div");line.className="choice-line";
          const choices=variants.filter(o=>o.value===id||!selected.includes(o.value));
          picker(add(line,"label",title),title,selected.length===1?[...defaults,...choices]:choices,id,v=>{
            selected[j]=v;r.variants=selected.join("/");save();render();
          },locked,false);
          if(!locked&&selected.length>1)icon(line,"close","Remove "+id,()=>{
            selected.splice(j,1);r.variants=selected.join("/");save();render();
          });
          if(!locked&&j===0&&next&&variants.some(o=>o.value===id))
            icon(line,"add","Add "+title.toLowerCase(),()=>{r.variants+="/"+next.value;save();render();});
        });
        const loads=[...new Set(["Default",...info?.loadouts??[]])].map(value=>({value,label:value}));
        picker(add(grid,"label","Loadout"),"Loadout",loads,r.loadout,v=>{r.loadout=v;save();},locked,false);
        if(air||r.count!==undefined){
          const count=number(grid,"Flight count",String(r.count??""));
          count.min="1";count.max="12";
          count.onchange=()=>{if(count.reportValidity()){r.count=count.value?count.valueAsNumber:undefined;save();}};
        }
      }
      const footer=add(grid,"div");footer.className="choice-line";
      if(!simple){
        const weight=number(footer,"Weight",String(r.weight));
        weight.required=true;weight.min="0";weight.step="any";
        weight.onchange=()=>{if(weight.reportValidity()){r.weight=weight.valueAsNumber;save();}};
      }
      add(footer,"output",odds[i]+"%");
      if(!locked)icon(footer,rows.length>1?"trash":"discard",rows.length>1?"Remove alternative":"Use fixed type",()=>{
        if(rows.length>1)rows.splice(i,1);else simple=true;
        save();render();
      });
    });
    if(!locked)add(box,"button",simple&&!single?"Set weights":"+ Add alternative").onclick=()=>{
      if(simple){
        for(const r of rows){
          r.variants=get(s,air?"SquadronReference":"VariantReference")||"Default";
          r.loadout=get(s,"LoadoutVariant")||"Default";
        }
        simple=false;
        if(!single){save();render();return;}
      }
      rows.push({...rows.at(-1),weight:1});save();render();
    };
  }
  render();
}

function multiple(parent:HTMLElement,key:string,options:Option[],value:string,change:(v:string)=>void,locked:boolean,separator:string) {
  const weather=/^Weather$/i.test(key);
  if(weather&&/^None$/i.test(value))value="";
  const selected=new Map(value.split(separator).map(t=>t.trim()).filter(Boolean).map(t=>[t.toLowerCase(),t]));
  const all=new Map(options.map(o=>[o.value.toLowerCase(),o]));
  for(const [id,token] of selected)if(!all.has(id))all.set(id,{value:token,label:token});
  const list=weather?parent:add(parent,"details");
  const summary=weather?undefined:add(list,"summary");
  const choices=add(list,"div");
  choices.className=weather?"weather-options":"scroll";
  function refresh(){
    if(summary)summary.textContent=selected.size?[...selected.keys()].map(id=>all.get(id).label.split(" · ")[0]).join(", "):"Select…";
  }
  if(!weather){
    list.className="ref-picker";
    refresh();
    const search=add(list,"input");search.type="search";search.ariaLabel="Filter "+key;search.placeholder="Filter…";
    choices.before(search);
    search.oninput=()=>{
      const query=search.value.trim().toLowerCase();
      for(const row of choices.querySelectorAll("label"))row.hidden=!row.textContent.toLowerCase().includes(query);
    };
  }
  for(const [id,item] of all) {
    const label=add(choices,"label");label.title=item.value;
    const input=add(label,"input");input.type="checkbox";input.value=item.value;input.checked=selected.has(id);input.disabled=locked;
    label.append(item.label);
    input.onchange=()=>{
      if(input.checked&&/^(VisibleIn|AllowedUnitTypes)$/i.test(key)) {
        if(id==="none"||id==="all")selected.clear();
        else {selected.delete("none");selected.delete("all");}
        for(const box of choices.querySelectorAll("input"))if(box!==input&&!selected.has(box.value.toLowerCase()))box.checked=false;
      }
      if(input.checked)selected.set(id,item.value);else selected.delete(id);
      refresh();change([...selected.values()].join(separator));
    };
  }
}

export const directionKey=/^(Bearing|Heading|RandomSpawnDirection|(Action_Set)?WindDirection)$/i;

// StationPosition also accepts XYZ offsets. Only the RangeBearing form has an angle.
function directionPair(parent:HTMLElement,key:string,value:string,locked:boolean,change:(v:string)=>void,apply:()=>void) {
  const parts=value.split(",");
  const station=/^StationPosition$/i.test(key)&&/^rangebearing$/i.test(parts[0]);
  if(!station&&!/^RandomSpawnDirection$/i.test(key))return false;
  const start=station?1:0;
  if(parts.length!==start+2||parts.slice(start).some(v=>!v.trim()||!Number.isFinite(+v)))return false;
  const pair=add(parent,"div");pair.className="direction-pair";
  const titles=station?["Range NM","Bearing °"]:["From °","To °"];
  for(const [i,title] of titles.entries()){
    const group=add(pair,"div"),caption=add(group,"span",title);
    const input=add(group,"input");
    input.value=parts[start+i].trim();input.ariaLabel=key+" "+title;input.readOnly=locked;
    caption.onclick=()=>input.focus();
    if(!station||i===1)directionDial(group,input,{upperBound:!station&&i===1&&+parts[0]>=0});
    // Keep signed bounds and the untouched endpoint exactly as authored.
    input.oninput=()=>{parts[start+i]=input.value;change(parts.join(","));};
    input.onkeydown=e=>{if(e.key==="Enter")apply();};
  }
  return true;
}

export function propertyControl(parent:HTMLElement,row:HTMLElement,data:Data,section:IniSection,key:string,value:string,locked:boolean,change:(v:string)=>void,apply:()=>void) {
  if(/^sides$/i.test(section.name)&&/^Side\d+MapColor(Night)?$/i.test(key)){
    const swatch=add(row,"input");swatch.ariaLabel=key;swatch.type="color";swatch.disabled=locked;
    const raw=add(parent,"input");raw.value=value;raw.disabled=locked;raw.placeholder="RRGGBB or R,G,B";
    swatch.value=mapColor(value)||"#ffffff";
    raw.oninput=()=>{const color=mapColor(raw.value);if(color){swatch.value=color;change(raw.value);}};
    swatch.oninput=()=>{raw.value=swatch.value.slice(1).toUpperCase();change(raw.value);};
    return;
  }
  if(/^type$/i.test(key)&&unitPattern.test(section.name)&&value){
    choiceEditor(parent,data,section,value,locked,change);return;
  }
  const field=listField(section.name,key);
  if(field?.mode==="conditions") {
    parent.append(conditionList(key,/AND$/i.test(key)?"Match all":"Match any",value,locked,change).root);
    return;
  }
  let options=properties(data,section,key);
  const environment=/^Environment$/i.test(section.name);
  const mission=/^Mission$/i.test(section.name);
  if(environment&&/^(Date|Time)$/i.test(key)){
    const date=/^date$/i.test(key),sep=date?"-":":";
    const parts=value.split(",").map(t=>t.trim());
    const widget=document.createElement("input");
    widget.type=date?"date":"time";widget.ariaLabel=key;widget.disabled=locked;
    if(parts.length===(date?3:2)&&parts.every(v=>/^\d+$/.test(v)))
      widget.value=parts.map((v,i)=>String(+v).padStart(date&&!i?4:2,"0")).join(sep);
    // Preserve nonstandard mod values as text until explicitly changed.
    if(!value||widget.value){
      widget.oninput=()=>{if(widget.validity.valid)change(widget.value?widget.value.split(sep).map(Number).join(","):"");};
      parent.append(widget);return;
    }
  }
  if(environment&&/^FogAmount$/i.test(key))options.unshift({value:"",label:"Automatic"});
  if(mission&&/_RulesOfEngagement$/i.test(key))options=["Unrestricted","Permissive","Restricted","Nonexistant"].map(value=>({value,label:value==="Nonexistant"?"None":value}));
  const fallback=mission?scenarioDefault(section.name,key):undefined;
  if(fallback&&options.length){
    const option=options.find(o=>o.value===fallback);
    if(option)option.label+=" (default)";
    else options.unshift({value:fallback,label:"Default ("+fallback+")"});
  }
  if(/^(true|false)$/i.test(value)||environment&&/^(LoadBackgroundData|ConvertTimeToLocal)$/i.test(key)) {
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
    const select=picker(parent,key,options,initial,change,locked);
    if(/^(Action_Set)?WindDirection$/i.test(key))directionDial(parent,select,{directions:windDirections});
    return;
  }
  if(/^(RandomSpawnDirection|StationPosition)$/i.test(key)&&directionPair(parent,key,value,locked,change,apply))return;
  const long=value.length>45||/Waypoints|Description|Message|_Formation\d+$/.test(key);
  const edit=long?add(parent,"textarea"):add(parent,"input");
  if(mission&&edit instanceof HTMLInputElement){
    if(fallback!==undefined)edit.placeholder=fallback?"Default ("+fallback+")":"Default";
    if(missionCount.test(key)||/^Difficulty$|_RelativePositionsScale$/i.test(key)){
      edit.type="number";edit.min="0";edit.step=/_RelativePositionsScale$/i.test(key)?"any":"1";
      if(missionCount.test(key))edit.placeholder="0";
    }
  }
  if(edit instanceof HTMLInputElement&&environment&&/^SeaState$/i.test(key)){
    edit.type="number";edit.min="0";edit.step="1";edit.placeholder="4";
  }
  if(edit instanceof HTMLInputElement&&environment&&/^MapInitialZoom$/i.test(key)){
    edit.type="number";edit.step="any";edit.placeholder="Default";
  }
  if(edit instanceof HTMLInputElement&&/_(minimumunits|damagethresholdpercent|arearadiusnm|time)$/i.test(key)) {
    edit.type="number";edit.min="0";edit.step=/minimumunits$/i.test(key)?"1":"any";if(/percent$/i.test(key))edit.max="100";
  }
  if(edit instanceof HTMLInputElement&&/^(Onboard|Cargo)FuelState$/i.test(key)){
    edit.type="number";edit.min="0";edit.max="100";edit.step="1";edit.placeholder="100";
  }
  edit.value=value;edit.ariaLabel=key;edit.readOnly=locked;
  if(edit instanceof HTMLInputElement&&directionKey.test(key)&&!value.includes(","))directionDial(parent,edit);
  edit.oninput=()=>{if(!edit.validity.valid)edit.reportValidity();else change(edit.value);};
  edit.onkeydown=e=>{if(e.key==="Enter"&&(!long||e.ctrlKey)&&edit.validity.valid)apply();};
}
