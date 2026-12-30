import {oobChoices} from "./campaign-oob";
import {stationOffset} from "./campaign-waves";
import {action,field,menu,node,popup} from "./campaign-wave-form";
import {stationPlot} from "./campaign-stations";
import {stationLimit,type RosterFormation,type RosterStation} from "./roster-formations";
import type {OobState} from "./oob-editor";

export function rosterFormationForm(state:OobState,original:RosterFormation|undefined,title:(id:string)=>string,
  save:(formation:RosterFormation)=>void) {
  const empty=(index:number):RosterStation=>({index,offset:index===1?"0,0":"0,"+(1-index),types:"",tags:"",fields:""});
  const f:RosterFormation=original?structuredClone(original):{id:"",nation:"",minimum:"1",pattern:"Loose",
    spacing:"1",fields:"",stations:[empty(1)],duplicates:[]};
  const edit=popup(original?"Generated formation · "+f.id:"New generated formation",()=>{
    for(const box of edit.dialog.querySelectorAll("input"))if(!box.reportValidity())return;
    edit.apply.disabled=true;
    save(f);
  });
  const {dialog,body,apply}=edit,scale=state.scales;
  dialog.classList.add("roster-formation");
  const readOnly=!!state.locked;
  apply.hidden=readOnly;
  function input(value:string,set:(value:string)=>void,placeholder=""){
    const box=node("input");box.value=value;box.placeholder=placeholder;box.disabled=readOnly;
    box.oninput=()=>set(box.value.trim());
    return box;
  }
  const config=node("div","","wave-grid"),placement=node("div","","wave-grid");
  const id=input(f.id,v=>f.id=v,"e.g. Escort_Group");
  id.disabled=!!original||readOnly;id.required=true;
  const nation=input(f.nation,v=>{f.nation=v;choices();},"Any");
  const minimum=input(f.minimum,v=>{f.minimum=v;updateLimit();});
  minimum.type="number";minimum.min="1";minimum.required=true;
  const spacing=input(f.spacing,v=>f.spacing=v);
  spacing.type="number";spacing.step="any";spacing.min="0.001";
  const pattern=menu([["Loose","Loose"],["Circle","Circle"]],f.pattern,v=>{f.pattern=v;showPattern();});
  pattern.disabled=readOnly;
  const fields=input(f.fields,v=>f.fields=v,"Key,value | Key,value");
  const spacingField=field("Spacing (NM)",spacing),hint=node("small");
  function showPattern(){
    spacingField.hidden=f.pattern.toLowerCase()!=="circle";
    hint.textContent=spacingField.hidden?"Offsets rotate with the leader. Drag a marker to move it.":
      "Circle uses game spacing. Offsets are still required. The plot shows the authored offsets.";
  }
  config.append(field("Formation ID",id),field("Nation",nation),field("Minimum stations",minimum));
  placement.append(field("Pattern",pattern),spacingField,field("Shared custom fields",fields));
  body.append(config,placement);
  if(f.duplicates.length){
    body.append(node("p","Repeated keys · "+f.duplicates.join(", ")+". Resolve them in source before editing those fields.","warning"));
    fields.disabled||=f.duplicates.some(k=>k.toLowerCase()==="customfields");
  }
  const level=scale.levels.find(l=>l.id.toLowerCase()===scale.initial?.toLowerCase());
  const preview=node("div","","wave-grid"),result=node("span"),stations=node("details","","wave-stations");
  stations.open=true;
  const multiplier=node("input");
  multiplier.type="number";multiplier.min="0";multiplier.step="any";multiplier.value=level?.value??scale.fallback;
  const preset=menu([["","Custom"],...scale.levels.map(l=>[l.id,l.label] as [string,string])],level?.id??"",id=>{
    multiplier.value=scale.levels.find(l=>l.id===id)?.value??scale.fallback;updateLimit();
  });
  multiplier.oninput=()=>{preset.value="";updateLimit();};
  preview.append(field("Preview difficulty",preset),field("Size multiplier",multiplier),result);
  const details=node("section","","wave-item"),extra=node("div","","wave-line");
  body.append(preview,stations,extra,details);
  const plotState={active:0,limit:0,readOnly,select(i:number){plotState.active=i;inspect();}};
  let plot:ReturnType<typeof stationPlot>;
  function updateLimit(){
    plotState.limit=stationLimit(f,+multiplier.value);
    const included=f.stations.filter(s=>s.index<=plotState.limit&&stationOffset(s.offset)).length;
    result.textContent=included+" / "+f.stations.length+" stations before losses";
    result.title="Grey markers exceed the station limit. Actual deployment also depends on eligible units.";
    result.classList.toggle("warning",included<+f.minimum);
    plot?.paint();
  }
  function name(s:RosterStation){
    const ids=s.types.split("|").filter(Boolean);
    return ids.length?title(ids[0].split(",")[0].trim())+(ids.length>1?" +"+(ids.length-1):""):"Any eligible unit";
  }
  function draw(){
    minimum.max=String(f.stations.length);
    plot=stationPlot(stations,f.stations.map(ship=>({ship,name:name(ship),index:ship.index})),plotState);
    updateLimit();inspect();
  }
  stations.addEventListener("input",updateLimit);
  stations.addEventListener("change",updateLimit);
  const catalog=node("datalist");catalog.id="opfor-station-units";body.append(catalog);
  const eligible=()=>state.battle.rows.filter(row=>row.side===2&&(!f.nation||!row.nation||
    row.nation.toLowerCase()===f.nation.toLowerCase()));
  function choices(){
    const ids=new Set(eligible().map(r=>r.unit));
    catalog.replaceChildren(...[...ids].map(unit=>new Option(title(unit),unit)));
  }
  function inspect(){
    const i=plotState.active,station=f.stations[i];
    details.hidden=!station;
    if(!station)return;
    const head=node("div","","wave-line");
    head.append(node("strong","Station "+station.index),node("small","Any of these unit types"));
    const list=node("div"),tags=input(station.tags,v=>station.tags=v,"Comma-separated tags");
    const custom=input(station.fields,v=>station.fields=v,"Key,value | Key,value");
    const options=station.types?station.types.split("|"):[""];
    function change(){
      station.types=options.filter(Boolean).join("|");
      plot.rename(i,name(station));
    }
    function lines(){
      list.replaceChildren();
      options.forEach((token,j)=>{
        const line=node("div","","wave-grid");
        const [unit,variant]=token.split(",");
        function update(){
          const id=type.value.trim();
          options[j]=id+(id&&ref.value.trim()?","+ref.value.trim():"");
          ref.disabled=readOnly||!id;
          change();
        }
        const type=input(unit,update,"Any eligible unit"),ref=input(variant??"",update,"Any variant");
        const variants=node("datalist");variants.id="opfor-variants-"+j;
        ref.setAttribute("list",variants.id);
        ref.onfocus=()=>{
          const rows=eligible().filter(row=>row.unit.toLowerCase()===type.value.trim().toLowerCase());
          const refs=new Set(rows.flatMap(oobChoices).map(c=>c.reference));
          variants.replaceChildren(...[...refs].map(id=>new Option(id,id)));
        };
        type.setAttribute("list",catalog.id);ref.disabled=readOnly||!unit;
        line.append(field("Unit type",type),field("Variant",ref),variants);
        if(!readOnly&&options.length>1)line.append(action("Remove alternative",()=>{options.splice(j,1);change();lines();},"close",true));
        list.append(line);
      });
    }
    const meta=node("div","","wave-grid");
    meta.append(field("Tags",tags),field("Station custom fields",custom));
    if(!readOnly){
      head.append(action("Alternative",()=>{options.push("");lines();list.querySelectorAll("input")[2*(options.length-1)].focus();},"add"));
      if(f.stations.length>1)head.append(action("Remove station",()=>{
        f.stations.splice(i,1);plotState.active=Math.max(0,i-1);draw();
      },"trash"));
    }
    details.replaceChildren(head,list,meta);lines();
  }
  if(!readOnly)extra.append(action("Station",()=>{
    f.stations.push(empty((f.stations.at(-1)?.index??0)+1));plotState.active=f.stations.length-1;
    draw();details.scrollIntoView({block:"nearest"});
  },"add"));
  extra.append(hint);
  dialog.addEventListener("catalog",()=>{
    f.stations.forEach((s,i)=>plot.rename(i,name(s)));choices();
  });
  showPattern();choices();draw();
  return edit;
}
