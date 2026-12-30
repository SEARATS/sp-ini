import {scenarioUnit} from "./scenario";
import {formationTracks} from "./scenario-steering";
import type {IniSection} from "./ini";
import type {UnitInfo} from "./scenario-details";
import {edges,timeline} from "./scenario-logic";
import {members,routeId} from "./scenario-operations";
import {destination,formations,heading,measure} from "./scenario-placement";
import {get,mapCenter,placement,route,unitPattern,type Point,type Scenario} from "./scenario";

type Stop={point:Point;order?:number;commands:string[]};
type Path={stops:Stop[];loop:boolean;unsupported:boolean};
type State={point:Point;course:number;setting:number;enabled:boolean;path:Path;next:number};
export type Sample=State&{knots:number;eta?:number;leader?:string};
export type Track={section:IniSection;estimated:boolean;at:(seconds:number)=>Sample};
export type Cue={s:IniSection;seconds:number;gated:boolean;launch:boolean;targets:string[]};
type Order={seconds:number;enabled?:boolean;setting?:number;path?:Path};
export type Plan={section:IniSection;start:State;changes:Order[];speeds:number[];steering?:UnitInfo["steering"];air:boolean;estimated:boolean};

// Keep the sweep separate from the playback animation. Long formation previews
// populate steering checkpoints as they advance, so give the map time to repaint.
async function separation(a:Track,b:Track,end:number,cues:Cue[],signal:AbortSignal){
  const step=Math.ceil(end/1200)||1;
  const times=new Set([0,end]);
  for(let s=step;s<end;s+=step)times.add(s);
  for(const {seconds,targets} of cues)if(seconds>=0&&seconds<=end&&
    (targets.includes(a.section.name)||targets.includes(b.section.name))){
    times.add(seconds);
    if(seconds>=1)times.add(seconds-1);
  }
  const samples:{seconds:number;range?:number}[]=[];
  let closest:{seconds:number;range:number}|undefined;
  let start=performance.now();
  function sample(seconds:number){
    const p=a.at(seconds),q=b.at(seconds);
    const range=p.enabled&&q.enabled?measure(p.point,q.point).range:undefined;
    if(range!==undefined&&(!closest||range<closest.range))closest={seconds,range};
    return {seconds,range};
  }
  for(const seconds of [...times].sort((x,y)=>x-y)){
    if(signal.aborted)return;
    samples.push(sample(seconds));
    if(performance.now()-start>10){
      await new Promise(resolve=>setTimeout(resolve,0));
      start=performance.now();
    }
  }
  if(closest&&step>1){
    const center=closest.seconds;
    for(let s=Math.max(0,center-step);s<=Math.min(end,center+step);s++)sample(s);
  }
  return {samples,closest,step};
}

const setting=(value:string)=>/^(?:-1|[0-5])$/.test(value?.trim())?+value:undefined;
const yes=(value:string)=>/^true$/i.test(value);

function path(raw:string,origin:Point):Path{
  const stops:Stop[]=[];
  const loop=/\|loop$/i.test(raw);
  if(raw)for(const wp of route(loop?raw.slice(0,-5):raw,origin)){
    // Don't connect across an unsupported procedural order or a broken point.
    if(!wp.point)return {stops,loop:false,unsupported:true};
    const commands=wp.suffix.split(/[¦/]/).filter(Boolean);
    const order=commands.findLast(c=>/^SetTelegraph,/i.test(c));
    stops.push({point:wp.point,commands,order:setting(order?.split(",")[1])});
  }
  return {stops,loop,unsupported:false};
}

// Each seek starts at an immutable order change, never at the previous frame.
// Whole circuits are skipped, so a long seek costs at most a few route traversals.
function travel(start:State,dt:number,speeds:number[]):Sample{
  const state:Sample={...start,knots:0};
  const {stops,loop,unsupported}=state.path;
  if(!state.enabled)return state;
  let circuit:number,lastSetting:number;
  for(;;){
    const speed=speeds[state.setting+1]||0;
    const wp=stops[state.next];
    if(!wp){
      if(!stops.length&&!unsupported&&speed){
        state.knots=speed;
        state.point=destination(state.point,speed*dt/3600,state.course);
      }
      return state;
    }
    const {range,bearing}=measure(state.point,wp.point);
    if(range>1e-6){
      if(!speed)return state;
      state.course=heading(bearing+(speed<0?180:0));
      const duration=range*3600/Math.abs(speed);
      if(dt<duration){
        state.knots=speed;
        state.eta=duration-dt;
        state.point=destination(state.point,range*(dt/duration),bearing);
        return state;
      }
      dt-=duration;
    }
    state.point=wp.point;
    state.setting=wp.order??state.setting;
    if(++state.next===stops.length&&loop){
      state.next=0;
      if(circuit!==undefined&&lastSetting===state.setting){
        const period=circuit-dt;
        if(period<1e-6)return state;
        dt%=period;
      }
      circuit=dt;lastSetting=state.setting;
    }
  }
}

function speedTable(kind:string,info?:UnitInfo){
  if(info?.speeds)return info.speeds;
  if(/^aircraft$/i.test(kind))return [0,0,130,240,420,530,650];
  if(/^helicopter$/i.test(kind))return [0,0,0,60,100,125,135];
  if(/^submarine$/i.test(kind))return [-4,0,3,5,10,15,20];
  if(/^vessel$/i.test(kind))return [-6,0,6,12,18,24,30];
  return [0,0,0,0,0,0,0];
}

function independent({section,start,changes,speeds,estimated}:Plan):Track{
  const phases=[{seconds:0,start}];
  const at=(seconds:number)=>{
    const t=Number.isFinite(seconds)?Math.max(0,seconds):0;
    const phase=phases.findLast(p=>p.seconds<=t);
    return travel(phase.start,t-phase.seconds,speeds);
  };
  for(const order of changes){
    const previous=at(order.seconds);
    phases.push({seconds:order.seconds,start:{point:previous.point,course:previous.course,
      setting:order.setting??previous.setting,enabled:order.enabled??previous.enabled,
      path:order.path??previous.path,next:order.path?0:previous.next}});
  }
  return {section,at,estimated};
}

export function simulation(doc:Scenario,catalog:Map<string,UnitInfo>){
  const origin=mapCenter(doc),tracks=new Map<string,Track>(),orders=new Map<string,Cue[]>();
  const controlled=new Set(edges(doc).filter(e=>["Enable","Disable","Reactivate"].includes(e.kind)).map(e=>e.to.toLowerCase()));
  const cues:Cue[]=timeline(doc).map(({s,seconds,gated})=>{
    const launch=routeId.test(s.name);
    // Activation, compound tests and repeat conditions need the running game.
    const uncertain=gated||controlled.has(s.name.toLowerCase())||yes(get(s,"Repeat"));
    const targets=launch?members(s,"SpawnFrom"):members(s,"Action_Units");
    const cue={s,seconds,launch,targets,gated:uncertain};
    if(!launch&&!uncertain&&s.keys.some(k=>/^Action_(SetEnabledStatus|UnitWaypoints|UnitTelegraph)$/i.test(k.name))){
      for(const id of targets){
        const key=id.toLowerCase();
        if(!orders.has(key))orders.set(key,[]);
        orders.get(key).push(cue);
      }
    }
    return cue;
  });
  let unplaced=0;
  const plans=new Map<string,Plan>();
  for(const s of doc.sections)if(unitPattern.test(s.name)){
    const point=placement(s,origin)?.point;
    if(!point){unplaced++;continue;}
    const kind=unitPattern.exec(s.name)[2],info=catalog.get(scenarioUnit(s)?.shotUnit.toLowerCase());
    const raw=get(s,"Waypoints"),initial=setting(get(s,"Telegraph"));
    const start:State={point,course:heading(Number(get(s,"Heading"))||0),enabled:!yes(get(s,"Disabled")),
      setting:initial??(raw?3:0),path:path(raw,origin),next:0};
    const changes=(orders.get(s.name.toLowerCase())??[]).map(({s:trigger,seconds})=>{
      const enabled=get(trigger,"Action_SetEnabledStatus"),replacement=get(trigger,"Action_UnitWaypoints");
      return {seconds:Math.max(0,seconds),enabled:enabled===undefined?undefined:yes(enabled),
        setting:setting(get(trigger,"Action_UnitTelegraph")),path:replacement===undefined?undefined:path(replacement,origin)};
    });
    plans.set(s.name,{section:s,start,changes,speeds:speedTable(kind,info),steering:info?.steering,
      air:/^(?:aircraft|helicopter)$/i.test(kind),estimated:!info?.speeds||initial===undefined});
  }
  for(const {ids:[id,...others],shape} of formations(doc)){
    const leader=plans.get(id);
    if(!leader||tracks.has(id))continue;
    const group=[leader];
    for(const name of others){
      const member=plans.get(name);
      if(!member||tracks.has(name)||group.includes(member)||member.air!==leader.air)continue;
      // Legacy missions use one tiny waypoint as a heading marker.
      const {point,path:{stops,loop,unsupported}}=member.start;
      const first=stops[0];
      if(unsupported||loop||stops.length>1||first&&(first.commands.length||measure(point,first.point).range>=.2))continue;
      group.push(member);
    }
    if(group.length>1)for(const tr of formationTracks(group,shape))tracks.set(tr.section.name,tr);
  }
  for(const [id,plan] of plans)if(!tracks.has(id))tracks.set(id,independent(plan));
  return {tracks,cues,unplaced,separation:(a:Track,b:Track,end:number,signal:AbortSignal)=>separation(a,b,end,cues,signal)};
}
