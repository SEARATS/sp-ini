import {el,action,row,input,pick,numeric,number,applyButton,toggle,type Tool} from "./scenario-toolkit";
import {find,get,placement,mapCenter,unitPattern,type Change,type Scenario} from "./scenario";
import {circle} from "./scenario-placement";
import {wingSlot,readyTasks,readyChanges,storeChanges,type Equipment} from "./scenario-equipment";
import {members} from "./scenario-operations";
import {pretty,telegraph} from "./scenario-fields";
import type {IniSection} from "./ini";

// Inspired by null's force overlays. Use the same resolved systems as the unit inspector.
const rangeColors={"Air radar":"#6abaff","Surface radar":"#ffce71","Active sonar":"#68eac7","Passive sonar":"#ed8a85",
  "Anti-air":"#cfa2ff","Anti-surface":"#d7e885","ASW":"#9aaaf8","Guns":"#ff8acb"};
export const ringColor=(category:string)=>rangeColors[category]??"#eee";
export function rangesTool(t:Tool){
  const origin=mapCenter(t.doc);
  const units=t.doc.sections.flatMap(s=>{
    const side=unitPattern.exec(s.name)?.[1],center=side&&placement(s,origin)?.point;
    return center?[{s,side,center}]:[];
  });
  if(!units.length)throw Error("No units with known positions.");
  const sides=[...new Set(units.map(u=>u.side))];
  const options:[string,string][]=sides.map(side=>[side,side+" · "+units.filter(u=>u.side===side).length]);
  if(t.ids.length)options.unshift(["selection",t.formation?t.formation.name+" · "+t.ids.length:
    t.ids.length===1?t.label(find(t.doc,t.ids[0])):"Selected units · "+t.ids.length]);
  options.push(["*","All units · "+units.length]);
  const scope=pick(t.body,"Show ranges for",options);
  el("small",t.body,"Nominal maximum per unit and system category. Actual detection and engagement depend on conditions.");
  const summary=el("strong",t.body);
  const fit=action(t.body,"Fit rings",()=>{t.map.fit(t.lines.flatMap(l=>l.points));t.draw();},"","screen-full");
  const controls=el("div",t.body,"","tool-stack");
  const cache=new Map<string,Equipment>(),hidden=new Set<string>();
  function refresh(){
    const rows=units.filter(({s,side})=>scope.value==="*"||(scope.value==="selection"?t.ids.includes(s.name):scope.value===side));
    controls.replaceChildren();t.lines=[];fit.disabled=true;t.draw();
    const missing=rows.filter(u=>!cache.has(u.s.name));
    if(missing.length){
      summary.textContent="Reading equipment for "+missing.length+" units…";
      scope.disabled=true;
      t.equipmentBatch=data=>{
        for(const {s} of missing)cache.set(s.name,data[s.name]);
        scope.disabled=false;refresh();
      };
      t.request({type:"equipmentBatch",sections:missing.map(u=>u.s.name)});
      return;
    }
    const rings=rows.flatMap(u=>cache.get(u.s.name)?.rings.map(r=>({...u,r,points:circle(u.center,r.nm)}))??[]);
    const available=new Set(rings.map(u=>u.s)).size;
    function paint(){
      t.lines=rings.filter(u=>!hidden.has(u.r.category)).map(u=>({points:u.points,color:ringColor(u.r.category)}));
      summary.textContent=t.lines.length+" rings · "+available+" of "+rows.length+" units with known ranges";
      fit.disabled=!t.lines.length;t.draw();
    }
    for(const category of Object.keys(rangeColors)){
      const group=rings.filter(u=>u.r.category===category).sort((a,b)=>b.r.nm-a.r.nm);
      if(!group.length)continue;
      const box=el("div",controls,"","tool-item equipment-range"),line=row(box);
      const check=toggle(line,category+" · "+group.length,!hidden.has(category));
      check.onchange=()=>{if(check.checked)hidden.delete(category);else hidden.add(category);paint();};
      el("strong",line,group[0].r.nm.toFixed(1)+" NM").style.color=ringColor(category);
      const details=el("details",box);
      el("summary",details,"Systems");
      for(const {s,r} of group)el("p",details,t.label(s)+" · "+r.name+" · "+r.nm.toFixed(1)+" NM").title=r.source;
    }
    paint();
  }
  scope.onchange=refresh;refresh();
}

export function equipmentTool(t:Tool){
  if(!t.formation)return equipmentFor(t,t.body,t.selected);
  const ids=t.formation.ids.filter(id=>find(t.doc,id));
  if(!ids.length)throw Error("No formation members found.");
  const member=pick(t.body,"Member",ids.map(id=>[id,t.label(find(t.doc,id))]),ids.includes(t.selected)?t.selected:ids[0]);
  const body=el("div",t.body,"","tool-stack");
  member.onchange=()=>t.guard(()=>{
    t.lines=[];t.draw();body.replaceChildren();
    equipmentFor(t,body,member.value);
  });
  equipmentFor(t,body,member.value);
}
function equipmentFor(t:Tool,body:HTMLElement,id:string){
  const s=find(t.doc,id);
  if(!s||!unitPattern.test(s.name))throw Error("Select a unit first.");
  const info=t.catalog.get(get(s,"Type")?.toLowerCase());
  const source=el("details",body);el("summary",source,"Definition · "+(info?.source?.split(" / ")[0]||"Unresolved"));
  if(info?.source)for(const ref of [info.source,...info.alternatives??[]]){
    action(source,(ref===info.source?"Open source · ":"Overridden · ")+ref,
      ()=>t.request({type:"unitSource",name:info.name,source:ref}),"tool-link","go-to-file");
  }
  else el("p",source,get(s,"Type"));
  const loading=el("p",body,"Resolving equipment…","equipment-loading");
  t.equipment=(data:Equipment)=>{
    loading.remove();
    const center=placement(s,mapCenter(t.doc))?.point;
    const rings=el("div",body,"","tool-stack");
    el("h3",rings,"Nominal ranges");
    el("small",rings,[get(find(t.doc,"Environment"),"Date")?.split(",")[0],get(s,"LoadoutVariant")||"Default","Detection depends on conditions"].filter(Boolean).join(" · "));
    const enabled=data.rings.map(()=>true);
    function refresh(){
      t.lines=center?data.rings.flatMap((r,i)=>enabled[i]?[{points:circle(center,r.nm),color:ringColor(r.category)}]:[]):[];
      t.draw();
    }
    data.rings.forEach((r,i)=>{
      const box=el("div",rings,"","tool-item equipment-range"),line=row(box);
      const field=toggle(line,r.category,true);
      field.onchange=()=>{enabled[i]=field.checked;refresh();};
      const label=el("strong",line,r.nm.toFixed(1)+" NM");label.style.color=ringColor(r.category);
      el("small",box,r.name).title=r.source;
    });
    if(!data.rings.length)el("small",rings,"No supported ranges resolved.");
    else if(center)action(rings,"Fit rings",()=>{t.map.fit(t.lines.flatMap(l=>l.points),center);t.draw();},"","screen-full");
    refresh();
    const tasks=readyTasks(s);
    if(data.wing.length||tasks.length||info?.flightDeck) {
      const box=el("details",body);box.open=tasks.length>0;
      const summary=el("summary",box),form=el("div",box,"","tool-stack");
      function render(){
        form.replaceChildren();
        summary.textContent="Ready aircraft · "+tasks.length;
        const totals=data.wing.map(()=>el("small",form));
        function refreshTotals(){
          data.wing.forEach((w,i)=>{
            const used=tasks.filter(a=>wingSlot(data.wing,a)===w).reduce((sum,a)=>sum+a.count,0);
            const label=t.catalog.get(w.type.toLowerCase())?.variants?.[w.squadron.toLowerCase()]||w.type+" "+w.squadron;
            totals[i].textContent=label+" · "+(Number.isFinite(used)?used:"—")+" / "+w.count;
            totals[i].className=used>w.count?"tool-warning":"";
          });
        }
        refreshTotals();
        for(const [i,a] of tasks.entries()){
          const box=el("div",form,"","tool-item");
          const opts=data.wing.map(w=>[w.type+" · "+w.squadron,t.catalog.get(w.type.toLowerCase())?.variants?.[w.squadron.toLowerCase()]||w.type+" · "+w.squadron] as [string,string]);
          const slot=wingSlot(data.wing,a);
          const choice=pick(box,"Aircraft "+(i+1),opts,slot?opts[data.wing.indexOf(slot)][0]:a.type+" · "+a.squadron);
          choice.onchange=()=>{const w=data.wing[choice.selectedIndex];if(w)Object.assign(a,{type:w.type,squadron:w.squadron,loadout:"Default"});render();};
          const line=row(box);
          const loads=t.catalog.get(a.type.toLowerCase())?.loadouts??["Default"];
          const load=pick(line,"Loadout",loads,a.loadout);
          if(!loads.some(l=>l.toLowerCase()===a.loadout?.toLowerCase()))
            el("small",box,"Authored loadout missing from the index · "+a.loadout,"tool-warning");
          load.onchange=()=>a.loadout=load.value;
          const n=numeric(line,"Count",a.count,1,999);
          n.oninput=()=>{a.count=n.valueAsNumber;refreshTotals();};
          if(!t.locked)action(line,"×",()=>{tasks.splice(i,1);render();}).title="Remove task";
        }
        if(!t.locked&&data.wing.length)action(form,"Add task",()=>{
          const w=data.wing[0];tasks.push({...w,count:1,loadout:"Default",tail:["0"]});render();
        },"","add");
        applyButton(t,"Apply tasks",()=>t.commit(readyChanges(s,tasks,data.wing,t.catalog),s.name),form);
      }
      render();
    }
    if(data.stores.length) {
      const box=el("details",body);el("summary",box,"Mission stores · "+data.stores.length);
      const slots=data.stores.map(slot=>{
        const section=find(t.doc,slot.section);
        const value=get(section,slot.key),raw=slot.loaded?value?.split(","):[value,get(section,slot.key+"_Count")];
        const root=el("div",box,"","tool-item");
        el("small",root,slot.mount+" · "+slot.key).title=slot.section;
        const line=row(root);
        const ammo=input(line,"Ammunition",raw?.[0]??slot.ammo),n=numeric(line,"Count",Number(raw?.[1]??slot.count),0,999999);
        let dirty=false;
        const restore=action(root,"Restore default",()=>{
          ammo.value=slot.ammo;n.value=String(slot.count);changed();
        },"tool-link","discard");
        function updateRestore(){
          restore.hidden=ammo.value.trim()===slot.ammo&&n.valueAsNumber===slot.count;
        }
        function changed(){dirty=true;updateRestore();}
        ammo.oninput=n.oninput=changed;
        updateRestore();
        return ()=>{
          if(!dirty)return [];
          if(!ammo.value&&!slot.ammo)return [{section:slot.section,key:slot.key,value:null}];
          return storeChanges(t.doc,slot,ammo.value.trim(),number(n));
        };
      });
      applyButton(t,"Apply stores",()=>{
        const changes:Change[]=slots.flatMap(f=>f());
        if(changes.length)t.commit(changes,s.name);
      },box);
    }
  };
  t.request({type:"equipment",section:s.name});
}

// Keep unknown orders and extra fields byte-for-byte when a neighboring order changes.
export function waypointOrders(parent:HTMLElement,doc:Scenario,s:IniSection,raw:string,index:number,set:(value:string)=>void,
  resolve:(id:string,handler:(eq:Equipment)=>void)=>void,label:(s:IniSection)=>string) {
  const points=raw.split("|"),[position,...orders]=points[index].split("/");
  const box=el("details",parent,"","tool-orders");
  el("summary",box,orders.length?orders.map(o=>pretty(o.split(",")[0])).join(" · "):"Orders");
  const body=el("div",box,"","tool-stack");
  const fresh={SetTelegraph:["3"],SetWeaponStatus:["Tight"],SetSensors:["AirSearch_On","SurfaceSearch_On"],
    AttackAtWaypoint:["Auto","", "1"],ReturnToBase:[get(s,"RecoveryPoint")||get(s,"HomeBase")||""]};
  const owner=unitPattern.test(s.name)?s.name:members(s,"Action_Units")[0]||get(s,"SpawnFrom");
  const side=unitPattern.exec(owner)?.[1]||get(s,"Taskforce");
  const air=/Aircraft|Helicopter/i.test(unitPattern.exec(owner)?.[2]||get(s,"UnitType"));
  const speeds=air?["Loiter","Cruise","Max",/Helicopter/i.test(owner)?"Emergency":"Afterburner"].map((v,i)=>[String(i+2),v] as [string,string]):
    Object.keys(telegraph).sort((a,b)=>+a-+b).map(k=>[k,telegraph[k]] as [string,string]);
  const targets=doc.sections.filter(k=>unitPattern.test(k.name)&&unitPattern.exec(k.name)[1]!==side)
    .map(k=>[k.name,label(k)+" · "+k.name] as [string,string]);
  const ammo=new Set<string>();
  function populate(){
    for(const ctl of body.querySelectorAll<HTMLSelectElement>("select[data-ammo]")){
      for(const value of ammo)if(!Array.from(ctl.options).some(o=>o.value===value))ctl.add(new Option(value,value));
    }
  }
  function render(){
    body.replaceChildren();
    orders.forEach((order,i)=>{
      const parts=order.split(","),kind=parts[0];
      const box=el("div",body,"","tool-item"),title=row(box);
      el("strong",title,pretty(kind));
      action(title,"×",()=>{orders.splice(i,1);render();}).title="Remove order";
      const values=(j:number,label:string,opts?:(string|[string,string])[])=>{
        const field=opts?pick(box,label,opts,parts[j]??""):input(box,label,parts[j]??"");
        field.oninput=()=>{parts[j]=field.value;orders[i]=parts.join(",");};
        return field;
      };
      if(kind==="SetTelegraph")values(1,"Telegraph",speeds);
      else if(kind==="SetWeaponStatus")values(1,"Weapons",["Free","Tight","Hold"]);
      else if(kind==="SetSensors"){
        for(const key of ["AirSearch","SurfaceSearch","Sonar","Towed"]){
          const value=parts.find(v=>v.startsWith(key+"_"))?.split("_")[1]||"";
          const f=pick(box,pretty(key),[["","Unchanged"],"On","Off"],value);
          f.onchange=()=>{
            const j=parts.findIndex(v=>v.startsWith(key+"_"));
            if(j>=0)parts.splice(j,1);
            if(f.value)parts.push(key+"_"+f.value);
            orders[i]=parts.join(",");
          };
        }
      } else if(kind==="AttackAtWaypoint"){
        const control=values(1,"Ammunition",["Auto",...ammo]);
        control.dataset.ammo="true";
        if(!owner||!ammo.size){
          const custom=input(box,"Custom ammunition",parts[1]);
          custom.onchange=()=>{parts[1]=custom.value;orders[i]=parts.join(",");render();};
          control.addEventListener("change",()=>{custom.value=control.value;});
        }
        if(!parts[2]||unitPattern.test(parts[2])){values(2,"Target",["",...targets]);values(3,"Quantity");}
        else el("small",box,"Position target · preserved as authored");
        if(parts.length>4)el("small",box,parts.slice(4).join(","));
      } else if(kind==="ReturnToBase")values(1,"Recovery point");
      else el("small",box,order);
    });
    const line=row(body),type=pick(line,"New order",Object.keys(fresh));
    action(line,"Add",()=>{orders.push([type.value,...fresh[type.value]].join(","));render();},"","add");
    action(body,"Apply orders",()=>{
      if(orders.some(o=>/[|\r\n/]/.test(o)||/^AttackAtWaypoint,[^,]*,,/.test(o)||/^AttackAtWaypoint,[^,]*,[^,]*(?:Vessel|Submarine|Aircraft|Helicopter|LandUnit)\d+,/i.test(o)&&!(/^[1-9]\d*$/.test(o.split(",")[3])))) {
        el("small",body,"Check targets and order separators.","tool-warning");return;
      }
      points[index]=[position,...orders].join("/");set(points.join("|"));
    },"primary");
  }
  box.ontoggle=()=>{if(box.open&&!body.childElementCount){
    render();resolve(owner,eq=>{for(const value of eq?.ammunition??[])ammo.add(value);populate();});
  }};
}
