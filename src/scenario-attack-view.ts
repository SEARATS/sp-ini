import type {IniSection} from "./ini";
import type {UnitInfo} from "./scenario-details";
import type {Equipment,Munition} from "./scenario-equipment";
import {el,pick,numeric,action,row,input,addSearch,type Tool} from "./scenario-toolkit";
import {find,get,unitPattern,placement,mapCenter,type Change,type Scenario} from "./scenario";
import {simulation} from "./scenario-playback";
import {clock} from "./scenario-playback-view";
import {ammoKey,attackTarget,attackTimer,commonWeapons,createAttack,flight,salvoKey,schedule,type AttackOrder} from "./scenario-attacks";

type Controls={
  doc:Scenario;section?:IniSection;create?:(orders:AttackOrder[])=>Change[];locked:boolean;catalog:()=>Map<string,UnitInfo>;
  current:(key:string)=>string;stage:(key:string,v:string)=>void;label:(s:IniSection)=>string;
  lookup:(id:string,f:(data:Equipment)=>void)=>void;
  send:(edits:Change[])=>void;play:(start:number,edits:Change[])=>void;pending:()=>boolean;
};
export function attackControls(parent:HTMLElement,c:Controls){
  const {doc,section:s,current,locked}=c;
  const root=el("div",parent,"","attack-controls");
  const grid=row(root);
  const ammo=pick(grid,"Ammunition",[]),salvo=numeric(grid,"Salvo",+(current(salvoKey)||1),1,2147483647);
  salvo.required=true;salvo.disabled=locked;
  salvo.title="Rounds per attacker per target";
  const note=el("small",root);
  const timer=s&&attackTimer(s);
  const settings=row(root);
  const mode=pick(settings,"Schedule",[["order","Order time"],["arrival","Time on target"]]);
  const seconds=numeric(settings,"Seconds",+(get(s,timer||"")||0),0,2147483647);
  const preview=el("div",root,"","attack-preview");
  const status=el("small",root);
  const buttons=row(root);
  const edits=()=>c.create?c.create(orders):schedule(doc,s,orders);
  const save=action(buttons,c.create?"Create attack":"Set time",()=>{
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
  function render(){
    preview.replaceChildren();orders=[];save.disabled=play.disabled=true;
    const arrival=mode.value==="arrival",when=seconds.valueAsNumber;
    const sources=ids("Action_Units"),targets=ids(attackTarget);
    const weapon=available.find(w=>w.id.toLowerCase()===ammo.value.toLowerCase());
    const sameSide=sources.some(from=>targets.some(to=>unitPattern.exec(from)?.[1]===unitPattern.exec(to)?.[1]));
    const issue=c.create&&!salvo.checkValidity()?"Choose a positive whole number of rounds.":
      c.create&&ammo.value&&!weapon?"Select shared ammunition or Automatic.":
      !sources.length?"Choose attacking units above.":!targets.length?"Choose a target.":
      sameSide?"Choose targets on a different side.":arrival&&targets.length!==1?"Use one target for a coordinated arrival.":
      arrival&&!weapon?.knots?"Choose a shared missile with a known speed.":!seconds.value||!seconds.validity.valid?"Use whole seconds from mission start.":"";
    status.textContent=issue;
    if(issue)return;
    if(catalog!==c.catalog()||!sim){catalog=c.catalog();sim=simulation(doc,catalog??new Map());}
    const times=new Set<number>();
    let incomplete=false;
    for(const from of sources)for(const to of targets){
      const f=flight(sim.tracks,from,to,weapon,when,arrival);
      const line=el("div",preview);
      el("span",line,title(from)+(targets.length>1?" → "+title(to):"")).title=from+" → "+to;
      if(f){
        el("code",line,"+"+clock(f.launch)+" → ~"+clock(Math.round(f.impact)));
        times.add(f.launch);
        if(f.warning)el("small",line,f.warning+" · "+f.distance.toFixed(1)+" NM","check-warning");
        if(arrival)orders.push({from,launch:f.launch});
      }else{
        el("small",line,arrival?"No solution at this time":"Order +"+clock(when));
        incomplete=true;
      }
    }
    if(!arrival)orders=[{from:sources[0],launch:when}];
    const split=arrival&&times.size>1;
    if(!c.create)save.textContent=save.ariaLabel=save.title=split?"Split into "+orders.length+" triggers":arrival?"Set order time":"Set time";
    save.disabled=arrival&&incomplete||(!c.create&&!split&&orders[0]?.launch===Number(get(s,timer||"")));
    play.disabled=arrival&&incomplete;
    status.textContent=(split?(c.create?"Creates "+times.size+" timed triggers. ":"Creates one timed trigger per attacker. "):"")+
      (weapon?.knots?"Order → first arrival at "+weapon.knots+" kn, assuming immediate launch. ":"")+
      (c.create?"Times are in seconds from mission start.":"Other conditions still apply.");
  }
  function refresh(){
    const token=++generation,from=ids("Action_Units"),targets=ids(attackTarget);
    const selected=current(ammoKey)||"";
    const results:Equipment[]=[];
    function populate(loading:boolean){
      available=loading?[]:commonWeapons(results,targets);
      ammo.replaceChildren(new Option("Automatic",""));
      for(const w of available)ammo.add(new Option(w.title===w.id?w.id:w.title+" · "+w.id,w.id));
      const chosen=available.find(w=>w.id.toLowerCase()===selected.toLowerCase());
      if(selected&&!chosen)ammo.add(new Option(selected,selected));
      ammo.value=chosen?.id||selected;ammo.disabled=locked||loading;
      note.textContent=loading?"Checking onboard ammunition…":selected&&!chosen?"Authored ammunition could not be confirmed for every unit and target.":
        "Per attacker and target · "+available.length+" shared options";
      render();
    }
    populate(!!from.length);
    let left=from.length;
    for(const id of from){
      const done=(eq:Equipment)=>{
        if(token!==generation||!root.isConnected)return;
        results.push(eq);
        if(!--left)populate(false);
      };
      if(unitPattern.test(id))c.lookup(id,done);else done(undefined);
    }
  }
  ammo.onchange=()=>{c.stage(ammoKey,ammo.value);render();};
  salvo.oninput=()=>{c.stage(salvoKey,salvo.value);render();};
  seconds.oninput=render;
  mode.onchange=()=>{
    if(mode.value==="arrival"&&orders.length){
      const w=available.find(w=>w.id===ammo.value);
      const times=ids("Action_Units").map(id=>flight(sim.tracks,id,ids(attackTarget)[0],w,seconds.valueAsNumber)?.impact||0);
      if(Math.max(...times)>0)seconds.value=String(Math.ceil(Math.max(...times)));
    }else if(mode.value==="order"&&timer)seconds.value=get(s,timer);
    render();
  };
  refresh();
  return refresh;
}

export function attackPlanner(t:Tool){
  const {body,doc}=t,origin=mapCenter(doc);
  const units=doc.sections.filter(s=>unitPattern.test(s.name));
  const side=(id:string)=>unitPattern.exec(id)?.[1];
  const attackers=t.ids.filter(id=>unitPattern.test(id)&&side(id)===side(t.ids[0])&&find(doc,id));
  const targets:string[]=[];
  const name=input(body,"Attack name","");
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
  const values:Record<string,string>={[ammoKey]:"",[salvoKey]:"1"};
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
    create:orders=>createAttack(doc,name.value,attackers,targets,values[ammoKey],Number(values[salvoKey]),orders),
    send:edits=>t.commit(edits,edits[1].section),play:t.previewAttack
  });
  t.catalogLoaded=()=>{const term=search.value;show();search.value=term;search.dispatchEvent(new Event("input"));refresh();};
  show();
}
