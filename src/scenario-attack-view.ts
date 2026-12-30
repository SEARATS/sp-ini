import type {IniSection} from "./ini";
import type {UnitInfo} from "./scenario-details";
import type {Equipment,Munition} from "./scenario-equipment";
import {el,pick,numeric,action,row,input,addSearch,type Tool} from "./scenario-toolkit";
import {find,get,unitPattern,placement,mapCenter,type Scenario} from "./scenario";
import {simulation} from "./scenario-playback";
import {clock} from "./scenario-playback-view";
import {ammoKey,attackTarget,attackTimer,attackGroups,commonWeapons,createAttack,flight,salvoKey,schedule,type AttackOrder,type AttackPlan,type AttackEdit} from "./scenario-attacks";

type Controls={
  doc:Scenario;section?:IniSection;initial?:AttackPlan;create?:(orders:AttackOrder[],arrival?:number)=>AttackEdit;locked:boolean;catalog:()=>Map<string,UnitInfo>;
  current:(key:string)=>string;stage:(key:string,v:string)=>void;label:(s:IniSection)=>string;
  lookup:(id:string,f:(data:Equipment)=>void)=>void;
  send:(edits:AttackEdit)=>void;play:(start:number,edits:AttackEdit)=>void;pending:()=>boolean;
};
export function attackControls(parent:HTMLElement,c:Controls){
  const {doc,section:s,current,locked}=c;
  const root=el("div",parent,"","attack-controls");
  const timer=s&&attackTimer(s);
  const settings=row(root);
  const mode=pick(settings,"Schedule",[["order","Order time"],["arrival","Time on target"]]);
  const seconds=numeric(settings,"Seconds",+(get(s,timer||"")||0),0,2147483647);
  const grid=row(root);
  grid.classList.add("attack-ammo");
  const ammo=pick(grid,"Ammunition",[]);
  const note=el("small",grid);
  const salvo=numeric(grid,"Salvo",+(current(salvoKey)||1),1,2147483647);
  salvo.required=true;salvo.disabled=locked;
  salvo.title="Rounds per missile type, attacker and target";
  const loadouts=el("div",root,"","attack-loadouts");
  const preview=el("div",root,"","attack-preview");
  const status=el("small",root);
  const buttons=row(root);
  const edits=()=>c.create?c.create(orders,mode.value==="arrival"?seconds.valueAsNumber:undefined):schedule(doc,s,orders);
  const save=action(buttons,c.initial?"Update attack":c.create?"Create attack":"Set time",()=>{
    if(c.pending())return;
    try{c.send(edits());}catch(e){status.textContent=e.message;}
  },"primary","clock");
  save.hidden=locked;
  const play=action(buttons,"Playback",()=>{
    if(c.pending())return;
    try{
      c.play(Math.min(...orders.map(o=>o.launch)),save.disabled?[]:edits());
    }catch(e){status.textContent=e.message;}
  },"","play");
  play.title="Preview these times without saving";
  const ids=(key:string)=>(current(key)||"").split(",").map(v=>v.trim()).filter(Boolean);
  const title=(id:string)=>find(doc,id)?c.label(find(doc,id)):id;
  let available:Munition[]=[],orders:AttackOrder[]=[],generation=0;
  let sim:ReturnType<typeof simulation>,catalog:Map<string,UnitInfo>;
  const equipment=new Map<string,Equipment>();
  const chosen=new Map<string,string[]>();
  if(c.initial){
    mode.value="arrival";mode.disabled=true;
    seconds.value=String(c.initial.arrival);
    for(const {from,ammo} of c.initial.orders)chosen.set(from,[...chosen.get(from)??[],ammo]);
  }
  let loading=false,orderTime=seconds.value,autoArrival=false;
  type Shot={from:string;weapon:Munition;timing?:HTMLElement};
  let shots:Shot[]=[],unavailable=false;
  const weaponName=(w:Munition)=>w.title===w.id?w.id:w.title+" · "+w.id;

  function configure(){
    const arrival=mode.value==="arrival";
    ammo.parentElement.hidden=arrival;
    note.hidden=!arrival;
    note.textContent="Salvo per missile type";
    loadouts.replaceChildren();
    shots=[];unavailable=false;
    const targets=ids(attackTarget);
    if(arrival&&!loading)for(const from of ids("Action_Units")){
      const options=commonWeapons([equipment.get(from)],targets).filter(w=>Number.isFinite(w.knots)&&w.knots>0);
      const group=el("div",loadouts);
      const head=row(group);
      el("strong",head,title(from)).title=from;
      if(!options.length){
        el("small",group,"No compatible missile with a known speed.","check-warning");
        continue;
      }
      const selected=chosen.get(from)??[];
      if(!selected.length)selected.push(options.find(w=>w.id===ammo.value)?.id??options[0].id);
      chosen.set(from,selected);
      const unused=options.find(w=>!selected.includes(w.id));
      if(unused&&!locked){
        const add=action(head,"Missile",()=>{selected.push(unused.id);configure();},"","add");
        add.title=add.ariaLabel="Add missile type for "+title(from);
      }
      selected.forEach((id,i)=>{
        const weapon=options.find(w=>w.id===id);
        const line=row(group);
        const select=el("select",line);
        select.ariaLabel="Missile "+(i+1)+" for "+title(from);
        for(const w of options)if(w.id===id||!selected.includes(w.id))
          select.add(new Option(weaponName(w),w.id));
        if(!weapon){
          unavailable=true;select.add(new Option(id+" (unavailable)",id));
        }
        select.value=id;select.disabled=locked;
        select.onchange=()=>{selected[i]=select.value;configure();};
        if(selected.length>1&&!locked){
          const remove=action(line,"",()=>{selected.splice(i,1);configure();},"","close");
          remove.title=remove.ariaLabel="Remove "+(weapon?.title??id)+" from "+title(from);
        }
        if(weapon)shots.push({from,weapon,timing:el("div",group,"","attack-estimate")});
      });
    }
    if(arrival&&autoArrival&&shots.length&&targets.length===1){
      const times=shots.map(({from,weapon})=>flight(tracks(),from,targets[0],weapon,+orderTime)?.impact??0);
      if(Math.max(...times)>0)seconds.value=String(Math.ceil(Math.max(...times)));
    }
    render();
  }
  function tracks(){
    if(catalog!==c.catalog()||!sim){catalog=c.catalog();sim=simulation(doc,catalog??new Map());}
    return sim.tracks;
  }
  function render(){
    for(const shot of shots)shot.timing.replaceChildren();
    preview.replaceChildren();orders=[];save.disabled=play.disabled=true;
    const arrival=mode.value==="arrival",when=seconds.valueAsNumber;
    const sources=ids("Action_Units"),targets=ids(attackTarget);
    const weapon=available.find(w=>w.id.toLowerCase()===ammo.value.toLowerCase());
    const sameSide=sources.some(from=>targets.some(to=>unitPattern.exec(from)?.[1]===unitPattern.exec(to)?.[1]));
    const issue=loading?"Checking onboard ammunition…":c.create&&!salvo.checkValidity()?"Choose a positive whole number of rounds.":
      !arrival&&c.create&&ammo.value&&!weapon?"Select shared ammunition or Automatic.":
      !sources.length?"Choose attacking units above.":!targets.length?"Choose a target.":
      sameSide?"Choose targets on a different side.":arrival&&targets.length!==1?"Use one target for a coordinated arrival.":
      arrival&&unavailable?"Replace or remove unavailable missiles.":
      arrival&&sources.some(id=>!shots.some(shot=>shot.from===id))?"Check the missiles for each attacker.":!seconds.value||!seconds.validity.valid?"Use whole seconds from mission start.":"";
    status.textContent=issue;
    if(issue)return;
    const plan:Shot[]=arrival?shots:sources.map(from=>({from,weapon}));
    let incomplete=false;
    for(const {from,weapon:w,timing} of plan)for(const to of targets){
      const f=flight(tracks(),from,to,w,when,arrival);
      const line=timing??el("div",preview);
      if(timing)el("small",line,w.knots+" kn");
      else el("span",line,title(from)+(targets.length>1?" → "+title(to):"")).title=from+" → "+to;
      if(f){
        el("code",line,"+"+clock(f.launch)+" → ~"+clock(Math.round(f.impact)));
        if(f.warning)el("small",line,f.warning+" · "+f.distance.toFixed(1)+" NM","check-warning");
        if(arrival)orders.push({from,launch:f.launch,ammo:w.id});
      }else{
        el("small",line,arrival?"No solution at this time":"Order +"+clock(when));
        incomplete=true;
      }
    }
    if(!arrival)orders=[{from:sources[0],launch:when}];
    const count=attackGroups(orders).length,split=count>1;
    const changedAmmo=arrival&&orders[0]?.ammo!==get(s,ammoKey);
    if(!c.create)save.textContent=save.ariaLabel=save.title=split?"Split into "+count+" triggers":changedAmmo?"Apply schedule":arrival?"Set order time":"Set time";
    save.disabled=arrival&&incomplete||(!c.create&&!split&&!changedAmmo&&orders[0]?.launch===Number(get(s,timer||"")));
    play.disabled=arrival&&incomplete;
    status.textContent=arrival&&incomplete?"Try a later arrival time.":
      (split?"Uses "+count+" timed triggers. ":"")+
      (arrival?"Order → estimated first arrival. ":weapon?.knots?"Order → first arrival at "+weapon.knots+" kn. ":
        ammo.value&&!weapon?"Shared ammunition could not be confirmed. ":
        sources.length>1?"Use Time on target to choose missiles per attacker. ":"")+
      (c.create?"Times are in seconds from mission start.":"Other conditions still apply.");
  }
  function refresh(){
    const token=++generation,from=ids("Action_Units"),targets=ids(attackTarget);
    const shared=current(ammoKey)||"";
    equipment.clear();
    function populate(waiting:boolean){
      loading=waiting;
      available=loading?[]:commonWeapons(from.map(id=>equipment.get(id)),targets);
      ammo.replaceChildren(new Option("Automatic",""));
      for(const w of available)ammo.add(new Option(weaponName(w),w.id));
      const match=available.find(w=>w.id.toLowerCase()===shared.toLowerCase());
      if(shared&&!match)ammo.add(new Option(shared,shared));
      ammo.value=match?.id||shared;ammo.disabled=locked||loading;
      configure();
    }
    populate(!!from.length);
    let left=from.length;
    for(const id of from){
      const done=(eq:Equipment)=>{
        if(token!==generation||!root.isConnected)return;
        equipment.set(id,eq);
        if(!--left)populate(false);
      };
      if(unitPattern.test(id))c.lookup(id,done);else done(undefined);
    }
  }
  ammo.onchange=()=>{chosen.clear();c.stage(ammoKey,ammo.value);configure();};
  salvo.oninput=()=>{c.stage(salvoKey,salvo.value);render();};
  seconds.oninput=()=>{autoArrival=false;render();};
  mode.onchange=()=>{
    autoArrival=mode.value==="arrival";
    if(autoArrival)orderTime=seconds.value;
    else seconds.value=orderTime;
    configure();
  };
  refresh();
  return refresh;
}

export function attackPlanner(t:Tool){
  const {body,doc}=t,origin=mapCenter(doc);
  const units=doc.sections.filter(s=>unitPattern.test(s.name));
  const side=(id:string)=>unitPattern.exec(id)?.[1];
  const plan=t.attackPlan;
  const attackers=plan?.attackers.slice()??t.ids.filter(id=>unitPattern.test(id)&&side(id)===side(t.ids[0])&&find(doc,id));
  const targets:string[]=plan?.targets.slice()??[];
  const name=input(body,"Attack name",plan?.name??"");
  name.placeholder="Optional";
  const roles=["Attackers","Targets"],teams=[attackers,targets];
  let active=attackers.length?1:0;
  const tabs=el("div",body,"","tool-tabs attack-tabs");
  const buttons=roles.map((role,i)=>action(tabs,role,()=>{active=i;show();}));
  const hint=el("small",body);
  const search=addSearch(body,"Find a unit by name or ID",()=>units.filter(s=>allowed(s.name)).map(s=>({
    label:t.label(s),detail:s.name,choose:()=>t.chooseUnit(s.name)
  })));
  const lists=el("div",body,"","attack-teams");
  const values:Record<string,string>={[ammoKey]:"",[salvoKey]:String(plan?.salvo??1)};
  function allowed(id:string){
    if(!side(id)||teams[1-active].includes(id))return false;
    if(active===1)return side(id)!==side(attackers[0]);
    return (!attackers.length||side(attackers[0])===side(id))&&!targets.some(other=>side(other)===side(id));
  }
  function show(){
    buttons.forEach((b,i)=>{
      b.textContent=roles[i]+" ("+teams[i].length+")";
      b.setAttribute("aria-pressed",String(active===i));
    });
    hint.textContent="Pick "+roles[active].toLowerCase()+" on the map or in the unit list.";
    search.value="";search.dispatchEvent(new Event("input"));
    lists.replaceChildren();
    teams.forEach((ids,i)=>{
      if(!ids.length)return;
      el("strong",lists,roles[i]);
      for(const id of ids){
        const unit=find(doc,id),line=row(lists);
        const title=t.label(unit);
        el("span",line,title).title=id;
        el("small",line,side(id));
        const remove=action(line,"",()=>{active=i;toggle(id);},"","close");
        remove.title=remove.ariaLabel="Remove "+title;
      }
    });
    t.lines=[];
    for(const from of attackers)for(const to of targets){
      const a=placement(find(doc,from),origin),b=placement(find(doc,to),origin);
      if(a&&b)t.lines.push({points:[a.point,b.point],color:"#ffb454"});
    }
    t.draw();
  }
  function toggle(id:string){
    const group=teams[active];
    if(!allowed(id)){
      t.status("Pick attackers from one side and targets from a different side.");return;
    }
    t.status("");
    const i=group.indexOf(id);
    if(i>=0)group.splice(i,1);else group.push(id);
    show();refresh();
  }
  t.chooseUnit=toggle;
  const refresh=attackControls(body,{
    doc,locked:t.locked,catalog:()=>t.catalog,label:t.label,lookup:t.orderEquipment,
    current:key=>key==="Action_Units"?attackers.join(","):key===attackTarget?targets.join(","):values[key],
    stage:(key,value)=>{values[key]=value;},pending:()=>false,
    initial:plan,
    create:(orders,arrival)=>arrival===undefined?createAttack(doc,name.value,attackers,targets,values[ammoKey],Number(values[salvoKey]),orders):
      {attack:{name:name.value,attackers,targets,salvo:Number(values[salvoKey]),orders,arrival,original:plan?.original}},
    send:edits=>t.commit(edits,Array.isArray(edits)?edits[1].section:undefined),play:t.previewAttack
  });
  t.catalogLoaded=()=>{const term=search.value;show();search.value=term;search.dispatchEvent(new Event("input"));refresh();};
  show();
}
