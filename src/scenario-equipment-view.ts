import {el,action,row,input,pick,numeric,number,applyButton,toggle,type Tool} from "./scenario-toolkit";
import {scenarioUnit,find,get,placement,mapCenter,unitPattern,type Change,type Scenario} from "./scenario";
import {circle} from "./scenario-placement";
import {wingSlot,readyTasks,readyChanges,storeChanges,type Equipment} from "./scenario-equipment";
import {members} from "./scenario-operations";
import {properties} from "./scenario-properties";
import type {UnitInfo} from "./scenario-details";
import {pretty,telegraph} from "./scenario-fields";
import type {IniSection} from "./ini";

// Inspired by null's force overlays. Use the same resolved systems as the unit inspector.
const rangeColors={"Air radar":"#6abaff","Surface radar":"#ffce71","Active sonar":"#68eac7","Passive sonar":"#ed8a85",
  "Anti-air":"#cfa2ff","Anti-surface":"#d7e885","ASW":"#9aaaf8","Guns":"#ff8acb"};
export const ringColor=(category:string)=>rangeColors[category]??"#eee";
export function equipmentTool(t:Tool){
  const origin=mapCenter(t.doc);
  const units=t.doc.sections.flatMap(s=>{
    const side=unitPattern.exec(s.name)?.[1];
    return side?[{s,side,center:placement(s,origin)?.point}]:[];
  });
  const ids=(t.formation?.ids??[t.selected]).filter(id=>units.some(u=>u.s.name===id));
  if(!ids.length)throw Error("Select a unit first.");
  const member=t.formation&&pick(t.body,"Member",ids.map(id=>[id,t.label(find(t.doc,id))]),ids.includes(t.selected)?t.selected:ids[0]);
  const editor=el("div",t.body,"","tool-stack");
  const panel=el("details",t.body);panel.open=true;
  el("summary",panel,"Nominal ranges");
  const body=el("div",panel,"","tool-stack");
  const options:[string,string][]=[];
  if(t.ids.length>1)options.push(["selection",(t.formation?.name||"Selected units")+" · "+t.ids.length]);
  options.push(["member",member?"Current member":t.label(find(t.doc,t.selected))]);
  for(const side of new Set(units.map(u=>u.side)))options.push([side,side+" · "+units.filter(u=>u.side===side).length]);
  options.push(["*","All units · "+units.length]);
  const scope=pick(body,"Show ranges for",options);
  const line=row(body),summary=el("small",line);
  const fit=action(line,"Fit rings",()=>{t.map.fit(t.lines.flatMap(l=>l.points));t.draw();},"","screen-full");
  const controls=el("div",body,"","tool-stack");
  el("small",body,"Maximum per unit and category. Actual detection and engagement depend on conditions.");
  const cache=new Map<string,Equipment>(),hidden=new Set<string>();
  let editing:string;
  function refresh(){
    const id=member?.value??t.selected;
    const rows=units.filter(({s,side})=>scope.value==="*"||scope.value===side||
      (scope.value==="selection"?t.ids.includes(s.name):s.name===id));
    // Changing the overlay must leave unsaved stores and ready tasks intact.
    if(editing!==id){
      editor.replaceChildren();
      if(cache.has(id)){
        editing=id;
        if(cache.get(id))equipmentFor(t,editor,find(t.doc,id),cache.get(id));
        else el("small",editor,"Equipment unavailable for this unit.");
      }
    }
    controls.replaceChildren();t.lines=[];fit.disabled=true;t.draw();
    const missing=rows.map(u=>u.s.name).filter(name=>!cache.has(name));
    if(!cache.has(id)&&!missing.includes(id))missing.unshift(id);
    if(missing.length){
      summary.textContent="Resolving equipment…";
      scope.disabled=true;
      t.equipmentBatch=data=>{
        for(const name of missing)cache.set(name,data[name]);
        scope.disabled=false;refresh();
      };
      t.request({type:"equipmentBatch",sections:missing});
      return;
    }
    const rings=rows.flatMap(u=>cache.get(u.s.name)?.rings.map(r=>({...u,r,points:u.center&&circle(u.center,r.nm)}))??[]);
    const available=new Set(rings.map(u=>u.s)).size;
    function paint(){
      t.lines=rings.filter(u=>u.points&&!hidden.has(u.r.category)).map(u=>({points:u.points,color:ringColor(u.r.category)}));
      summary.textContent=!rings.length?"No supported ranges resolved.":rows.length===1&&!rows[0].center?"No fixed position.":
        t.lines.length+" rings"+(rows.length>1?" · "+available+" of "+rows.length+" units with known ranges":"");
      fit.disabled=!t.lines.length;t.draw();
    }
    for(const category of Object.keys(rangeColors)){
      const group=rings.filter(u=>u.r.category===category).sort((a,b)=>b.r.nm-a.r.nm);
      if(!group.length)continue;
      const box=el("div",controls,"","tool-item equipment-range"),line=row(box);
      const check=toggle(line,category+(rows.length>1?" · "+group.length:""),!hidden.has(category));
      check.disabled=group.every(u=>!u.center);
      check.onchange=()=>{if(check.checked)hidden.delete(category);else hidden.add(category);paint();};
      el("strong",line,group[0].r.nm.toFixed(1)+" NM").style.color=ringColor(category);
      if(rows.length===1)el("small",box,group[0].r.name).title=group[0].r.source;
      else {
        const details=el("details",box);
        el("summary",details,"Systems");
        for(const {s,r} of group)el("p",details,t.label(s)+" · "+r.name+" · "+r.nm.toFixed(1)+" NM").title=r.source;
      }
    }
    paint();
  }
  if(member)member.onchange=refresh;
  scope.onchange=refresh;refresh();
}

function equipmentFor(t:Tool,body:HTMLElement,s:IniSection,data:Equipment){
    const unit=scenarioUnit(s),info=t.catalog.get(unit?.shotUnit.toLowerCase());
    const source=el("details",body);
    el("summary",source,["Definition",info?.source?.split(" / ")[0]||"Unresolved",get(find(t.doc,"Environment"),"Date")?.split(",")[0],unit?.loadout||"Default"].filter(Boolean).join(" · "));
    if(info?.source)for(const ref of [info.source,...info.alternatives??[]]){
      action(source,(ref===info.source?"Open source · ":"Overridden · ")+ref,
        ()=>t.request({type:"unitSource",name:info.name,source:ref}),"tool-link","go-to-file");
    }
    else el("p",source,unit?.shotUnit||get(s,"Type"));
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
}

// Keep unknown orders and extra fields byte-for-byte when a neighboring order changes.
export function waypointOrders(parent:HTMLElement,doc:Scenario,s:IniSection,raw:string,index:number,set:(value:string)=>void,
  resolve:(id:string,handler:(eq:Equipment)=>void)=>void,label:(s:IniSection)=>string,catalog:UnitInfo[]) {
  const points=raw.split("|"),[position,...orders]=points[index].split("/");
  const box=el("details",parent,"","tool-orders");
  const summary=el("summary",box);
  el("span",summary,"Orders");
  const count=el("span",summary,"","order-count");
  const unsaved=el("small",summary,"Pending");
  const overview=el("div",summary,"","order-overview");
  const body=el("div",box,"","tool-stack");
  const titles={SetTelegraph:"Speed",SetWeaponStatus:"Weapons",SetSensors:"Sensors",AttackAtWaypoint:"Attack",ReturnToBase:"Return to base"};
  const owner=unitPattern.test(s.name)?s.name:members(s,"Action_Units")[0]||get(s,"SpawnFrom");
  const side=unitPattern.exec(owner)?.[1]||get(s,"Taskforce");
  const air=/Aircraft|Helicopter/i.test(unitPattern.exec(owner)?.[2]||get(s,"UnitType"));
  const speeds=air?["Loiter","Cruise","Max",/Helicopter/i.test(owner)?"Emergency":"Afterburner"].map((v,i)=>[String(i+2),v] as [string,string]):
    Object.keys(telegraph).sort((a,b)=>+a-+b).map(k=>[k,telegraph[k]] as [string,string]);
  const targets=doc.sections.filter(k=>unitPattern.test(k.name)&&unitPattern.exec(k.name)[1]!==side)
    .map(k=>[k.name,label(k)+" · "+k.name] as [string,string]);
  // Opening a sensor editor should not schedule an order by itself.
  const scheduled=()=>orders.filter(o=>o!=="SetSensors"||points[index].split("/").includes(o));
  function describe(){
    const active=scheduled();
    count.textContent=active.length?String(active.length):"";
    unsaved.hidden=points[index]===[position,...active].join("/");
    const apply=body.querySelector<HTMLButtonElement>(".primary");
    if(apply)apply.hidden=unsaved.hidden;
    overview.replaceChildren();
    for(const order of active){
      const [kind,value,target,qty]=order.split(",");
      const unit=find(doc,kind==="ReturnToBase"?value||"":target||"");
      const detail=kind==="SetTelegraph"?speeds.find(([key])=>key===value)?.[1]||value:
        kind==="SetSensors"?order.split(",").slice(1).map(pretty).join(", "):
        kind==="AttackAtWaypoint"?(qty||1)+" × "+value+" → "+(unit?label(unit):target||"Choose target"):
        kind==="ReturnToBase"&&unit?label(unit):order.slice(kind.length+1);
      const line=row(overview);
      el("span",line,titles[kind]||pretty(kind));
      el("span",line,detail||"—").title=detail||order;
    }
  }
  describe();
  const ammo=new Set<string>();
  function populate(){
    for(const ctl of body.querySelectorAll<HTMLSelectElement>("select[data-ammo]")){
      for(const value of ammo)if(!Array.from(ctl.options).some(o=>o.value===value))ctl.add(new Option(value,value));
    }
  }
  function render(){
    body.replaceChildren();
    const source=owner&&find(doc,owner)||s;
    const bases=new Map<string,string>();
    for(const option of properties({doc,catalog,label},source,"RecoveryPoint")??[]){
      if(option.value)bases.set(option.value.replace(/^HomeBase:/,""),option.label);
    }
    for(const key of ["RecoveryPoint","HomeBase"]){
      const value=get(source,key);
      if(value&&!bases.has(value))bases.set(value,value);
    }
    const indices=(kind:string)=>orders.flatMap((order,i)=>order.split(",")[0]===kind?[i]:[]);
    function simple(kind:string,choices:(string|[string,string])[]){
      const matches=indices(kind);
      for(const i of matches.length?matches:[-1]){
        const parts=orders[i]?.split(",")??[kind];
        const customBase=kind==="ReturnToBase"&&i>=0&&!bases.has(parts[1]);
        const field=pick(body,titles[kind],[["","None"],...choices],customBase?":custom":parts[1]??"");
        field.onchange=()=>{
          if(!field.value){if(i>=0)orders.splice(i,1);}
          else {
            parts[1]=field.value===":custom"?"":field.value;
            orders[i<0?orders.length:i]=parts.join(",");
          }
          render();
          if(field.value===":custom")body.querySelector<HTMLInputElement>('input[aria-label="Recovery point"]')?.focus();
          else body.querySelector<HTMLSelectElement>('select[aria-label="'+titles[kind]+'"]')?.focus();
        };
        if(customBase){
          const custom=input(body,"Recovery point",parts[1]??"");
          custom.oninput=()=>{parts[1]=custom.value;orders[i]=parts.join(",");};
        }
      }
    }
    simple("SetTelegraph",speeds);
    simple("SetWeaponStatus",["Free","Tight","Hold"]);
    simple("ReturnToBase",[...bases,[":custom","Custom…"]]);
    function add(kind:string){
      orders.push(kind==="SetSensors"?kind:"AttackAtWaypoint,Auto,,1");
      render();
      const editors=body.querySelectorAll<HTMLElement>(".tool-item");
      editors[editors.length-1]?.querySelector<HTMLElement>("input,select")?.focus();
    }
    for(const kind of ["SetSensors","AttackAtWaypoint"]){
      if(indices(kind).length)continue;
      const line=el("div",body,"","tool-field");
      line.dataset.order=kind;
      el("span",line,titles[kind]);
      const open=action(line,"None",()=>add(kind),"order-none","add");
      open.title=open.ariaLabel="Add "+titles[kind]+" order";
    }
    orders.forEach((order,i)=>{
      const parts=order.split(","),kind=parts[0];
      if(["SetTelegraph","SetWeaponStatus","ReturnToBase"].includes(kind))return;
      const box=el("div",body,"","tool-item"),title=row(box);
      box.dataset.order=kind;
      el("strong",title,titles[kind]||pretty(kind));
      if(kind==="AttackAtWaypoint"){
        const plus=action(title,"",()=>add(kind),"","add");
        plus.title=plus.ariaLabel="Add another attack";
      }
      const remove=action(title,"",()=>{orders.splice(i,1);render();},"","trash");
      remove.ariaLabel=remove.title="Remove "+(titles[kind]||pretty(kind))+" order";
      const values=(j:number,label:string,opts?:(string|[string,string])[])=>{
        const field=opts?pick(box,label,opts,parts[j]??""):input(box,label,parts[j]??"");
        field.oninput=()=>{parts[j]=field.value;orders[i]=parts.join(",");};
        return field;
      };
      if(kind==="SetSensors"){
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
      } else el("small",box,order);
    });
    action(body,"Apply orders",()=>{
      const active=scheduled();
      body.querySelector(".tool-warning")?.remove();
      if(active.some(o=>/^ReturnToBase,\s*(?:,|$)/.test(o))){
        el("small",body,"Choose a recovery point or select None.","tool-warning");return;
      }
      if(active.some(o=>/[|\r\n/]/.test(o)||/^AttackAtWaypoint,[^,]*,,/.test(o)||/^AttackAtWaypoint,[^,]*,[^,]*(?:Vessel|Submarine|Aircraft|Helicopter|LandUnit)\d+,/i.test(o)&&!(/^[1-9]\d*$/.test(o.split(",")[3])))) {
        el("small",body,"Check targets and order separators.","tool-warning");return;
      }
      points[index]=[position,...active].join("/");set(points.join("|"));
    },"primary");
    describe();
  }
  body.addEventListener("input",describe);
  body.addEventListener("change",describe);
  let loaded=false;
  function load(){
    if(loaded)return;
    loaded=true;
    render();
    resolve(owner,eq=>{for(const value of eq?.ammunition??[])ammo.add(value);populate();});
  }
  box.ontoggle=()=>{
    if(box.open)load();
  };
}
