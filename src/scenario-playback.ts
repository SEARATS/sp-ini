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
  function compile(s:IniSection,leader?:Track):Track{
    const kind=unitPattern.exec(s.name)[2];
    const point=placement(s,origin)?.point;
    if(!point)return;
    const info=catalog.get(get(s,"Type")?.toLowerCase());
    const speeds=speedTable(kind,info),raw=get(s,"Waypoints");
    const initial=setting(get(s,"Telegraph"));
    const start:State={point,course:heading(Number(get(s,"Heading"))||0),enabled:!yes(get(s,"Disabled")),
      setting:initial??(raw?3:0),path:path(raw,origin),next:0};
    // Older missions give some escorts a single tiny initial heading marker.
    // An explicit navigation order or a meaningful independent route wins.
    const first=start.path.stops[0];
    const stub=start.path.stops.length===1&&!first.commands.length&&!start.path.loop&&!start.path.unsupported&&measure(point,first.point).range<.2;
    if(raw&&!stub)leader=undefined;
    const lead=leader?.at(0),offset=lead&&measure(lead.point,point);
    let independentAt=Infinity;
    const phases=[{seconds:0,start}];
    const at=(time:number):Sample=>{
      const t=Number.isFinite(time)?Math.max(0,time):0;
      const phase=phases.findLast(p=>p.seconds<=t);
      if(leader&&t<independentAt&&phase.start.enabled){
        const current=leader.at(t);
        if(current.enabled)return {...phase.start,leader:leader.section.name,course:current.course,knots:current.knots,
          path:{stops:[],loop:false,unsupported:false},point:destination(current.point,offset.range,offset.bearing+current.course-lead.course)};
      }
      return travel(phase.start,t-phase.seconds,speeds);
    };
    for(const {s:trigger,seconds} of orders.get(s.name.toLowerCase())??[]){
      const previous=at(seconds);
      const enabled=get(trigger,"Action_SetEnabledStatus");
      const replacement=get(trigger,"Action_UnitWaypoints");
      if(replacement!==undefined||get(trigger,"Action_UnitTelegraph")!==undefined)independentAt=Math.min(independentAt,seconds);
      phases.push({seconds,start:{point:previous.point,course:previous.course,
        setting:setting(get(trigger,"Action_UnitTelegraph"))??previous.setting,
        enabled:enabled===undefined?previous.enabled:yes(enabled),
        path:replacement===undefined?previous.path:path(replacement,origin),next:replacement===undefined?previous.next:0}});
    }
    return {section:s,at,estimated:leader?.estimated||!info?.speeds||initial===undefined};
  }
  for(const s of doc.sections)if(unitPattern.test(s.name)){
    const track=compile(s);
    if(track)tracks.set(s.name,track);
    else unplaced++;
  }
  // Resolve against independent tracks so cyclic formations cannot recurse.
  const independent=new Map(tracks);
  for(const {ids:[id,...members]} of formations(doc)){
    const leader=independent.get(id);
    if(!leader)continue;
    for(const name of members){
      const member=independent.get(name);
      if(member)tracks.set(name,compile(member.section,leader));
    }
  }
  return {tracks,cues,unplaced};
}
