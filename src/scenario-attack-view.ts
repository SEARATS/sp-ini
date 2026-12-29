import type {IniSection} from "./ini";
import type {UnitInfo} from "./scenario-details";
import type {Equipment,Munition} from "./scenario-equipment";
import {el,pick,numeric,action,row} from "./scenario-toolkit";
import {find,get,unitPattern,type Change,type Scenario} from "./scenario";
import {simulation} from "./scenario-playback";
import {clock} from "./scenario-playback-view";
import {ammoKey,attackTarget,attackTimer,commonWeapons,flight,salvoKey,schedule} from "./scenario-attacks";

type Controls={
  doc:Scenario;section:IniSection;locked:boolean;catalog:()=>Map<string,UnitInfo>;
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
  const timer=attackTimer(s);
  const settings=row(root);
  const mode=pick(settings,"Schedule",[["order","Order time"],["arrival","Time on target"]]);
  const seconds=numeric(settings,"Seconds",+(get(s,timer||"")||0),0,2147483647);
  const preview=el("div",root,"","attack-preview");
  const status=el("small",root);
  const buttons=row(root);
  const save=action(buttons,"Set time",()=>{
    if(c.pending())return;
    try{c.send(schedule(doc,s,orders));}catch(e){status.textContent=e.message;}
  },"primary","clock");
  save.hidden=locked;
  const play=action(buttons,"Playback",()=>{
    if(c.pending())return;
    try{
      const edits=save.disabled?[]:schedule(doc,s,orders);
      c.play(Math.min(...orders.map(o=>o.launch)),edits);
    }catch(e){status.textContent=e.message;}
  },"","play");
  play.title="Preview these times without saving";
  const ids=(key:string)=>(current(key)||"").split(",").map(v=>v.trim()).filter(Boolean);
  const title=(id:string)=>find(doc,id)?c.label(find(doc,id)):id;
  let available:Munition[]=[],orders:{from:string;launch:number}[]=[],generation=0;
  let sim:ReturnType<typeof simulation>,catalog:Map<string,UnitInfo>;
  function render(){
    preview.replaceChildren();orders=[];save.disabled=play.disabled=true;
    const arrival=mode.value==="arrival",when=seconds.valueAsNumber;
    const sources=ids("Action_Units"),targets=ids(attackTarget);
    const weapon=available.find(w=>w.id.toLowerCase()===ammo.value.toLowerCase());
    const sameSide=sources.some(from=>targets.some(to=>unitPattern.exec(from)?.[1]===unitPattern.exec(to)?.[1]));
    const issue=!sources.length?"Choose attacking units above.":!targets.length?"Choose a target.":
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
    save.textContent=save.ariaLabel=save.title=split?"Split into "+orders.length+" triggers":arrival?"Set order time":"Set time";
    save.disabled=arrival&&incomplete||(!split&&orders[0]?.launch===Number(get(s,timer||"")));
    play.disabled=arrival&&incomplete;
    status.textContent=(split?"Creates one timed trigger per attacker. ":"")+
      (weapon?.knots?"Order → first arrival at "+weapon.knots+" kn, assuming immediate launch. ":"")+
      "Other conditions still apply.";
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
  ammo.onchange=()=>c.stage(ammoKey,ammo.value);
  salvo.oninput=()=>c.stage(salvoKey,salvo.value);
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
