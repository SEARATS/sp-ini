import {action,el,pick,row,toggle,type Tool} from "./scenario-toolkit";
import {get,find} from "./scenario";
import {circle} from "./scenario-placement";
import {simulation,type Cue,type Sample} from "./scenario-playback";
import type {Mark} from "./scenario-map";
import type {Ring} from "./scenario-equipment";
import {pretty} from "./scenario-fields";
import {ringColor} from "./scenario-equipment-view";

export type Playback={
  focus:string;
  scene:(marks:Mark[],routes:boolean)=>Mark[];
  fit:()=>void;
  choose:(id:string,pan?:boolean)=>void;
  dispose:()=>void;
};

export const clock=(seconds:number)=>[Math.floor(seconds/3600),Math.floor(seconds/60)%60,Math.floor(seconds)%60]
  .map(n=>String(n).padStart(2,"0")).join(":");

export function playbackTool(t:Tool,start?:number){
  let sim=simulation(t.doc,t.catalog);
  if(!sim.tracks.size)throw Error("Playback needs a unit with a known starting position.");
  const [h,m]=get(find(t.doc,"Environment"),"Time")?.split(",").map(Number)??[];
  const base=h*3600+m*60,frames=new Map<string,Sample>();
  const cues=sim.cues;
  let elapsed=start??0,animation=0,last=0,rings:Ring[]=[];
  const transport=el("div",t.body,"","tool-stack transport");
  const times=row(transport),time=el("strong",times),local=el("span",times);
  const track=el("div",transport,"","time-track");
  const seek=el("input",track);
  seek.type="range";seek.ariaLabel="Elapsed seconds";seek.min="0";seek.step="1";
  const ticks=el("div",track,"","time-ticks");
  const controls=row(transport);
  const icon=(title:string,name:string,run:()=>void)=>{
    const b=action(controls,"",run,"",name);b.title=b.ariaLabel=title;return b;
  };
  icon("Restart","debug-restart",()=>jump(0));
  const prev=icon("Previous event","debug-step-back",()=>jump(cues.findLast(c=>c.seconds<Math.floor(elapsed))?.seconds??0));
  const play=action(controls,"Play",()=>playing(!animation),"primary","play");
  const next=icon("Next event","debug-step-over",()=>jump(cues.find(c=>c.seconds>elapsed)?.seconds??+seek.max));
  const rates=row(transport);
  const rate=pick(rates,"Playback speed",[1,10,30,60,120,300,600,1200].map(n=>[String(n),n+"×"] as [string,string]),"60");
  const end=Math.max(7200,elapsed,cues.at(-1)?.seconds??0);
  const lengths=[900,1800,3600,7200,21600,43200,86400];
  if(end>86400)lengths.push(Math.ceil(end/3600)*3600);
  const span=pick(rates,"Time span",lengths.map(n=>[String(n),n<3600?n/60+" min":n===3600?"1 hour":n/3600+" hours"] as [string,string]),
    String(lengths.find(n=>n>=end)));
  function scale(){
    seek.max=span.value;ticks.replaceChildren();
    for(const c of cues)if(c.seconds<=+seek.max){
      const mark=el("i",ticks,"",c.gated?"conditional":"");
      mark.style.left=(c.seconds/+seek.max*100)+"%";
    }
  }
  scale();
  const count=el("small",transport);
  const focus=pick(t.body,"Track unit",[]);
  const first=[...sim.tracks].find(([,tr])=>tr.at(elapsed).knots)?.[0]??sim.tracks.keys().next().value;
  const detail=el("div",t.body,"","tool-item playback-readout");
  const course=el("strong",detail),order=el("span",detail),info=el("small",detail);
  const actions=row(t.body);
  const follow=toggle(actions,"Follow"),trail=toggle(actions,"5 min trail",true);
  action(actions,"Center",()=>choose(focus.value,true),"","target");
  const overlay=pick(t.body,"Range overlay",["Off"]);
  const notes=el("details",t.body);
  el("summary",notes,"Preview assumptions");
  el("p",notes,"Independent routes use straight legs at nominal speeds. Formations estimate turns, acceleration and station keeping. The slowest active ship limits the group’s speed. Units hold at the final waypoint unless looping. Units without a route keep their initial course and speed.");
  el("p",notes,"Only direct, unconditional timed movement orders are applied. Launches and conditional events are timeline markers. Combat, AI, randomized spawns, terrain and pathfinding are not simulated.");
  const events=el("div",t.body,"","tool-stack playback-events");
  el("strong",events,"Mission timeline · "+cues.length);
  const buttons=cues.map(c=>{
    const b=action(events,"",()=>jump(c.seconds,c),"playback-cue");
    el("code",b,"+"+clock(c.seconds));
    const name=get(c.s,"Name")||c.s.comment?.replace(/^[#;\/ ]+/,"")||(c.launch?get(c.s,"AllowedUnits"):"")||c.s.name;
    el("span",b,name);b.title=b.ariaLabel="Seek to "+name;
    const desc=c.gated?"Conditional":c.launch?"Launch attempt":c.targets.length&&
      c.s.keys.some(k=>/^Action_(SetEnabledStatus|UnitWaypoints|UnitTelegraph)$/i.test(k.name))?"Unit orders":"Timer";
    el("small",b,desc);
    return b;
  });
  if(!cues.length)el("small",events,"No scheduled triggers or launches.");
  let active=-1,equipmentId="";
  function render(){
    const seconds=Math.floor(elapsed);
    seek.value=String(seconds);time.textContent="+"+clock(seconds);
    local.textContent=Number.isFinite(base)?clock((base+seconds)%86400)+" mission time":"Elapsed";
    seek.ariaValueText=clock(seconds);
    const i=cues.findLastIndex(c=>c.seconds<=elapsed);
    if(i!==active){buttons[active]?.classList.remove("current");buttons[i]?.classList.add("current");active=i;}
    prev.disabled=!seconds;next.disabled=elapsed>=+seek.max;
    frames.clear();
    let moving=0,enabled=0;
    for(const [id,tr] of sim.tracks){
      const p=tr.at(elapsed);frames.set(id,p);
      if(p.enabled){enabled++;if(p.knots)moving++;}
    }
    count.textContent=moving+" moving · "+enabled+" active"+(sim.unplaced?" · "+sim.unplaced+" unplaced":"");
    const id=focus.value,current=frames.get(id),tr=sim.tracks.get(id);
    const wp=current.path.stops[current.next];
    t.playback.focus=id;
    course.textContent=current.enabled?Math.round(current.course)%360+"°  ·  "+Math.abs(current.knots).toFixed(1)+" kn"+
      (current.knots<0?" astern":"")+(tr.estimated?" · estimated":""):"Inactive";
    order.textContent=!current.enabled?"Waiting for activation":current.leader?"Following "+t.label(sim.tracks.get(current.leader).section):
      wp?"Waypoint "+(current.next+1)+" of "+current.path.stops.length+(current.path.loop?" · loop":"")+
        (current.eta!==undefined?" · in "+clock(Math.ceil(current.eta)):" · stopped"):
      current.path.unsupported?"Unmodelled order · holding":current.knots?"Holding course":"Holding position";
    info.textContent=wp?.commands.map(token=>pretty(token.split(",")[0])).join(" · ")||
      (current.enabled?current.point.lat.toFixed(3)+"°, "+current.point.lon.toFixed(3)+"°":id);
    t.lines=[];
    if(current.enabled){
      if(follow.checked)t.map.center=current.point;
      if(trail.checked&&seconds>0){
        const points=[current.point];
        for(let n=1;n<=12;n++){
          const before=tr.at(elapsed-Math.min(elapsed,300)*n/12);
          if(!before.enabled)break;
          points.push(before.point);
        }
        t.lines.push({points,color:"#63e2cc"});
      }
      for(const r of rings)if(overlay.value===r.category)t.lines.push({points:circle(current.point,r.nm),color:ringColor(r.category)});
    }
    t.draw();
  }
  function playing(on:boolean){
    cancelAnimationFrame(animation);animation=0;
    play.replaceChildren();el("span",play,"","codicon codicon-"+(on?"debug-pause":"play"));
    play.title=play.ariaLabel=on?"Pause":"Play";play.append(play.title);
    if(!on)return;
    if(elapsed>=+seek.max)elapsed=0;
    last=performance.now();animation=requestAnimationFrame(frame);
  }
  function frame(now:number){
    if(document.hidden){playing(false);return;}
    if(now-last>=1000/24){
      elapsed=Math.min(+seek.max,elapsed+(now-last)/1000*+rate.value);last=now;
      render();
      if(elapsed>=+seek.max){playing(false);return;}
    }
    animation=requestAnimationFrame(frame);
  }
  function jump(seconds:number,cue?:Cue){
    playing(false);
    if(seconds>+seek.max){span.value=String(lengths.find(n=>n>=seconds));scale();}
    elapsed=seconds;
    const unit=cue?.targets.find(id=>sim.tracks.has(id));
    if(unit)choose(unit,true);else render();
  }
  function choose(id:string,pan=false){
    const unit=sim.tracks.get(id);
    if(!unit)return;
    if(equipmentId!==id){
      equipmentId=id;
      focus.value=id;rings=[];overlay.disabled=true;overlay.replaceChildren(new Option("Off","Off"));
      t.request({type:"equipmentBatch",sections:[id]});
    }
    if(pan)t.map.center=unit.at(elapsed).point;
    render();
  }
  function populate(id:string){
    focus.replaceChildren();
    for(const [key,tr] of sim.tracks)focus.add(new Option(t.label(tr.section)+" · "+key,key));
    equipmentId="";choose(id);
  }
  t.equipmentBatch=data=>{
    const eq=data[focus.value];
    if(!eq)return;
    rings=eq.rings;
    overlay.replaceChildren(new Option("Off","Off"));
    for(const r of rings)overlay.add(new Option(r.category+" · "+r.nm.toFixed(1)+" NM",r.category));
    overlay.disabled=!rings.length;
  };
  t.catalogLoaded=()=>{sim=simulation(t.doc,t.catalog);populate(focus.value);};
  t.playback={focus:"",choose,dispose:()=>playing(false),
    fit:()=>{follow.checked=false;t.map.fit([...frames.values()].filter(f=>f.enabled).map(f=>f.point));t.draw();},
    scene:(marks,routes)=>{
    const result:Mark[]=[];
    for(const m of marks){
      const p=frames.get(m.section.name);
      if(!p){result.push(m);continue;}
      if(!p.enabled||m.index!==undefined)continue;
      if(!m.unit){result.push(m);continue;}
      result.push({...m,...p.point,heading:p.course});
      if(routes)for(let i=p.next;i<p.path.stops.length;i++){
        result.push({...p.path.stops[i].point,index:i,section:m.section,key:"Waypoints"});
      }
    }
    return result;
  }};
  seek.oninput=()=>jump(+seek.value);
  span.onchange=()=>{scale();jump(Math.min(elapsed,+span.value));};
  focus.onchange=()=>choose(focus.value,true);
  follow.onchange=trail.onchange=overlay.onchange=render;
  const cue=start===undefined?undefined:cues.find(c=>c.seconds===start&&c.s.name===t.selected)??cues.find(c=>c.seconds===start);
  const target=cue?.targets.find(id=>sim.tracks.has(id));
  populate(target??(sim.tracks.has(t.selected)?t.selected:first));
  if(target){t.map.center=frames.get(target).point;t.draw();}
}
