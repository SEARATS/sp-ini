import {find,get,type Scenario} from "./scenario";
import {mapColor,pretty} from "./scenario-fields";
import {symbolColor} from "./scenario-symbols";
import {el,action} from "./scenario-toolkit";

const states=["Friendly","Neutral","Hostile"];
const normalize=(value:string)=>value.trim().toLowerCase();
const pairKey=(key:string)=>key.split(",").map(normalize).sort().join(",");

export function sideEditor(parent:HTMLElement,doc:Scenario,locked:boolean,drafts:Map<string,string>,
    relations:Map<string,string>,changed:()=>void){
  const section=find(doc,"Sides"),mission=find(doc,"Mission"),links=find(doc,"Relations");
  const player=get(mission,"PlayerTaskforce")??"Player";
  const root=el("div",parent,"","side-editor");
  const field=(key:string)=>section.keys.find(k=>normalize(k.name)===normalize(key))?.name??key;
  const read=(key:string)=>drafts.get(field(key))??get(section,key)??"";
  const update=(key:string,value:string)=>{
    key=field(key);
    if(value===(get(section,key)??""))drafts.delete(key);else drafts.set(key,value);
    changed();
  };
  const keys=[...new Set([...section.keys.map(k=>k.name),...drafts.keys()].filter(k=>/^Side\d+$/i.test(k)))];
  keys.sort((a,b)=>Number(a.slice(4))-Number(b.slice(4)));
  const rows=el("div",root);
  const add=action(root,"Side",()=>{
    let i=1;
    while(keys.some(key=>normalize(key)==="side"+i))i++;
    let n=i;
    while(keys.some(k=>normalize(read(k).split("|")[0])==="taskforce"+n))n++;
    const key="Side"+i;
    keys.splice(i-1,0,key);update(key,"Taskforce"+n);
    render();
    const input=rows.querySelector<HTMLInputElement>('input[aria-label="'+key+'"]');
    input.focus();input.select();
  },"tool-link","add");
  add.ariaLabel=add.title="Add side";add.hidden=locked;
  const grid=el("div",root,"","truth-panel relation-grid");
  function render(){
    rows.replaceChildren();
    for(const key of keys){
      const box=el("div",rows,"","side-row");
      const [name,...tags]=read(key).split("|");
      const label=el("label",box,pretty(key));
      const input=el("input",label);input.value=name;input.ariaLabel=key;input.disabled=locked;input.required=true;
      input.oninput=()=>{
        const value=input.value.trim();
        input.setCustomValidity(!value||/[,|;#=\[\]]/.test(value)||keys.some(other=>other!==key&&normalize(read(other).split("|")[0])===normalize(value))?
          "Use a unique side name without separators.":"");
        if(!input.validity.valid)return;
        // Keep a newly drafted side's cells attached when its suggested name changes.
        const old=read(key).split("|")[0];
        for(const [pair,state] of [...relations]){
          const ids=pair.split(",");
          if(ids.length!==2||!ids.includes(old))continue;
          relations.delete(pair);
          if(get(links,pair)!==undefined)relations.set(pair,"");
          relations.set(ids.map(id=>id===old?value:id).join(","),state);
        }
        update(key,[value,...tags].join("|"));matrix();
      };
      const civilian=tags.some(t=>normalize(t)==="civilian");
      const fallback=symbolColor(section,name===player?"friendly":civilian?"neutral":"enemy");
      for(const night of [false,true]){
        const prop=key+"MapColor"+(night?"Night":""),title=night?"Night":"Day";
        const wrap=el("label",box,title);
        const color=el("input",wrap);color.type="color";color.ariaLabel=prop;color.disabled=locked;
        const reset=action(box,"",()=>{update(prop,"");refresh();},"","discard");
        reset.title=reset.ariaLabel="Reset "+title.toLowerCase()+" color for "+key;
        function refresh(){
          const value=read(prop);
          color.value=mapColor(value)||fallback;
          color.title=title+" · "+(value||"Default");
          reset.disabled=locked||!value;
        }
        color.oninput=()=>{update(prop,color.value.slice(1).toUpperCase());refresh();};
        refresh();
      }
    }
    matrix();
  }
  function matrix(){
    grid.replaceChildren();
    const head=el("div",grid,"","truth-heading");
    el("h3",head,"Relations");
    const entries=links?.keys??[],base=entries.find(k=>/^Default$/i.test(k.name))?.name??"Default";
    const current=(key:string)=>relations.get(key)??get(links,key)??"";
    const set=(key:string,value:string)=>{
      if(value===(get(links,key)??""))relations.delete(key);else relations.set(key,value);
      changed();
    };
    const choice=(parent:HTMLElement,label:string,key:string,inherit:string)=>{
      const wrap=parent===head?head:el("div",parent,"","relation-cell");
      const select=el("select",wrap);select.ariaLabel=label;select.disabled=locked;
      const value=current(key);
      select.add(new Option(parent===head?inherit:"Default · "+inherit,""));
      for(const state of states)select.add(new Option(state,state));
      select.value=states.find(v=>normalize(v)===normalize(value))??"";
      if(value&&!select.value)select.add(new Option(value,value,false,true));
      select.title=label+" · "+(value||"Default ("+inherit+")");
      select.dataset.relation=normalize(select.value||inherit);
      select.classList.toggle("inherited",!value);
      if(parent!==head){
        const symbol=el("span",wrap,"","relation-symbol");
        el("span",symbol,(value||inherit)[0]);
        el("span",symbol,(value||inherit).slice(1));
        symbol.ariaHidden="true";
      }
      select.onchange=()=>{
        const left=grid.querySelector(".truth-scroll").scrollLeft;
        set(key,select.value);matrix();
        grid.querySelector(".truth-scroll").scrollLeft=left;
        grid.querySelectorAll("select").forEach(s=>{if(s.ariaLabel===label)s.focus({preventScroll:true});});
      };
    };
    choice(head,"Default relation",base,"Game default");
    const sides=keys.map(key=>{
      const [name,...flags]=read(key).split("|").map(t=>t.trim());
      return {name,neutral:player!==name&&flags.some(f=>normalize(f)==="civilian")};
    });
    const scroll=el("div",grid,"","truth-scroll"),table=el("table",scroll);
    table.ariaLabel="Side relations";table.style.minWidth=54*(keys.length+1)+"px";
    const short=(name:string)=>pretty(name).replace(/^Taskforce (\d+)$/i,"TF $1");
    const row=table.createTHead().insertRow();
    el("th",row);
    for(const side of sides)el("th",row,short(side.name)).title=side.name;
    const body=table.createTBody();
    for(const [i,a] of sides.entries()){
      const line=body.insertRow();
      el("th",line,short(a.name)).title=a.name;
      for(const [j,b] of sides.entries()){
        const cell=line.insertCell();
        if(i===j){cell.textContent="—";continue;}
        const pair=[sides[Math.min(i,j)].name,sides[Math.max(i,j)].name].join(",");
        const matches=entries.filter(k=>pairKey(k.name)===pairKey(pair));
        if(matches.length>1){cell.textContent="Duplicate";cell.title="Resolve duplicate relations in source.";continue;}
        const inherited=current(base)||(a.neutral||b.neutral?"Neutral":a.name===player||b.name===player?"Hostile":"Friendly");
        choice(cell,a.name+" to "+b.name,matches[0]?.name??pair,inherited);
      }
    }
    el("small",grid,"F Friendly · N Neutral · H Hostile","relation-legend");
    el("small",grid,"Both directions update together. Italic values are inherited.");
  }
  render();
}
