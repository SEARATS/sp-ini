import {type Tool,action,el,row} from "./scenario-toolkit";
import {launchQueue,members,routeId} from "./scenario-operations";
import {find,get,type Scenario} from "./scenario";
import type {Equipment} from "./scenario-equipment";
import {triggerPlan} from "./scenario-triggers";
import type {IniSection} from "./ini";

function routeIdSection(s:IniSection){return routeId.test(s.name)&&/^(aircraft|helicopter)$/i.test(get(s,"UnitType"));}

export function launchPanel(parent:HTMLElement,s:IniSection,doc:Scenario){
  const list=el("details",parent);list.open=true;
  const queue=launchQueue(s);
  el("summary",list,"Launch queue · "+queue.length);
  const time=get(find(doc,"Environment"),"Time")?.split(",").map(Number);
  const clock=(n:number)=>new Date(n*1000).toISOString().slice(11,19);
  for(const [i,value] of queue.entries()){
    const line=row(list);
    el("span",line,"#"+(i+1)+"  ·  +"+value+" s");
    if(time&&Number.isFinite(time[0]+time[1]))el("code",line,clock((time[0]*3600+time[1]*60+value)%86400));
  }
  el("small",list,"Scheduled attempts. Capacity and activation can delay launches.");
  const note=el("p",list);
  return (eq:Equipment)=>{
    if(!eq||!routeIdSection(s))return;
    const onboard=eq.wing.filter(w=>w.count>0);
    const missing=members(s,"AllowedUnits").filter(id=>!onboard.some(w=>w.type.toLowerCase()===id.toLowerCase()));
    if(missing.length&&onboard.length){
      note.className="tool-warning";note.textContent="Missing on "+get(s,"SpawnFrom")+" · "+missing.join(", ");
    }
    if(onboard.length)el("small",list,"On board · "+onboard.map(w=>w.type+" × "+w.count).join(", "));
  };
}
export function triggerControls(parent:HTMLElement,id:string,text:string,commit:Tool["commit"],guard:Tool["guard"]){
  const line=row(parent),review=el("div",parent,"","tool-stack");
  action(line,"Duplicate",()=>guard(()=>{
    const trigger={id,duplicate:true};
    commit({trigger},triggerPlan(text,trigger).focus);
  }),"","copy");
  action(line,"Delete…",()=>guard(()=>{
    const trigger={id};
    review.replaceChildren();
    const plan=triggerPlan(text,trigger);
    el("strong",review,"Delete "+id+"?");
    for(const change of plan.updates)el("small",review,change);
    action(review,"Confirm deletion",()=>guard(()=>commit({trigger},plan.focus)),"primary","trash");
  }),"","trash");
}
