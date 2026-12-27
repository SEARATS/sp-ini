import {get,valid,wrap,type Point} from "./scenario";
import {destination,heading,measure,rad} from "./scenario-placement";
import type {Plan,Sample,Track} from "./scenario-playback";

type Motion=Sample&{helm:number;turns:Point[]};
const empty={stops:[],loop:false,unsupported:false};
const clamp=(n:number,limit:number)=>Math.max(-limit,Math.min(limit,n));

function steer(s:Motion,plan:Plan,course:number,speed:number,dt:number){
  const {rate,force,acceleration}=plan.steering??{rate:2,force:.5,acceleration:.5};
  const error=wrap(course-s.course);
  const knots=s.knots+clamp(speed-s.knots,dt*(plan.air?8:acceleration));
  const mean=(knots+s.knots)/2;
  let turn=3*dt;
  if(!plan.air){
    // Approximate Sea Power's half-error helm demand, rudder travel and
    // speed-dependent authority without running the rigid-body simulation.
    const fraction=Math.min(1,Math.abs(mean)/(plan.speeds[6]||1));
    const helm=s.helm+clamp(clamp(error/2,25)-s.helm,rate*dt);
    const angle=Math.abs((helm+s.helm)/2);
    s.helm=helm;
    turn=dt*force*fraction*(7*Math.min(1,2*fraction)*Math.sin(angle*rad)*Math.cos(angle*rad)+2*Math.min(1,angle/5));
  }
  const delta=clamp(error,turn);
  if(mean)s.point=destination(s.point,mean*dt/3600,s.course+delta/2);
  s.course=heading(s.course+delta);
  s.knots=knots;
}

// Cross a waypoint within one steering step. Keep the actual position so
// neither the leader nor a ship crossing its turn point needs to teleport.
function navigate(s:Motion,p:Plan,limit:number,dt:number){
  const {stops,loop,unsupported}=s.path;
  let speed=0,course=s.course;
  s.eta=undefined;
  for(let i=0;i<=stops.length;i++){
    const wp=stops[s.next];
    const order=Math.min(limit,p.speeds[s.setting+1]||0);
    if(!wp){
      if(!stops.length&&!unsupported)speed=order;
      break;
    }
    const {range,bearing}=measure(s.point,wp.point);
    if(range>arrival(s)){
      course=heading(bearing+(order<0?180:0));
      speed=order;
      if(!loop&&s.next===stops.length-1){
        const brake=p.air?8:p.steering?.acceleration??.5;
        speed=clamp(order,Math.sqrt(7200*brake*range));
      }
      if(speed)s.eta=range*3600/Math.abs(speed);
      break;
    }
    s.setting=wp.order??s.setting;
    if(++s.next===stops.length&&loop)s.next=0;
  }
  if(dt)steer(s,p,course,speed,dt);
  return wrap(course-s.course);
}

const arrival=(s:Motion)=>Math.max(.025,Math.abs(s.knots)/900);

function follow(s:Motion,p:Plan,lead:Motion,courseAtStart:number,station:Point,dt:number){
  while(s.turns.length&&measure(s.point,s.turns[0]).range<=arrival(s))s.turns=s.turns.slice(1);
  const {range,bearing}=measure(s.point,s.turns[0]??station);
  let course=bearing,speed=Math.max(lead.knots,s.knots);
  if(!s.turns.length){
    // Intercept a moving station. Match the leader within 0.1 NM, then
    // progressively close at up to 25 extra knots by 1.2 NM, within limits.
    const extra=p.air?Math.min(100,range*120):clamp(Math.max(0,range-.1)*25/1.1,25);
    const angle=wrap(bearing-courseAtStart)*rad;
    const along=lead.knots+extra*Math.cos(angle),across=extra*Math.sin(angle);
    speed=Math.hypot(along,across);
    course=speed>.01?courseAtStart+Math.atan2(across,along)/rad:courseAtStart;
  }
  steer(s,p,course,Math.min(speed,p.speeds[6]),dt);
}

function station(origin:Point,plan:Plan){
  const [x,y,z]=get(plan.section,"StationPosition")?.split(",")??[];
  if(y?.trim()&&z?.trim()&&Number.isFinite(+y)&&Number.isFinite(+z)){
    if(/^rangebearing$/i.test(x)&&+y>=0)return {range:+y,bearing:+z};
    // Legacy offsets use world-space X/Z, as in the station editor.
    if(x.trim()&&Number.isFinite(+x)){
      const scale=1653.5697936324739;
      const point={lat:origin.lat+(+z)/scale,lon:wrap(origin.lon+(+x)/scale)};
      if(valid(point))return measure(origin,point);
    }
  }
  return measure(origin,plan.start.point);
}

// A formation advances on one clock. Checkpoints are shared by every ship,
// including when the chart asks for trail points out of chronological order.
export function formationTracks(plans:Plan[],shape:string):Track[]{
  const leader=plans[0],rotate=leader.air||/^(LineAstern|LineAbreast|Battlegroup)$/i.test(shape);
  const offsets=plans.map(p=>station(leader.start.point,p));
  const initial:Motion[]=plans.map(({start,speeds},i)=>({...start,helm:0,turns:[],
    knots:start.enabled?speeds[start.setting+1]:0,
    path:i?empty:start.path,leader:i?leader.section.name:undefined}));
  const events=plans.flatMap((p,i)=>p.changes.map(order=>({i,order}))).sort((a,b)=>a.order.seconds-b.order.seconds);
  function apply(fleet:Motion[],{i,order}:typeof events[number]){
    const s=fleet[i];
    s.enabled=order.enabled??s.enabled;
    if(!s.enabled)s.knots=0;
    if(order.path||order.setting!==undefined){
      s.leader=undefined;s.turns=[];
      if(order.path){s.path=order.path;s.next=0;}
      s.setting=order.setting??s.setting;
    }
  }
  function limit(fleet:Motion[]){
    let max=Infinity;
    if(!leader.air)for(let i=1;i<fleet.length;i++){
      if(fleet[i].enabled&&fleet[i].leader)max=Math.min(max,plans[i].speeds[6],leader.speeds[6]);
    }
    return Math.max(0,max-1);
  }
  for(const e of events)if(!e.order.seconds)apply(initial,e);
  if(initial[0].enabled){
    initial[0].knots=Math.min(initial[0].knots,limit(initial));
    for(const [i,s] of initial.entries())if(s.leader&&s.enabled)s.knots=Math.min(initial[0].knots,plans[i].speeds[6]);
  }
  function move(fleet:Motion[],dt:number){
    const lead=fleet[0],point=lead.point,course=lead.course,next=lead.next;
    const turn=lead.enabled?navigate(lead,leader,limit(fleet),dt):0;
    for(let i=1;i<fleet.length;i++){
      const s=fleet[i],p=plans[i];
      if(!s.enabled)continue;
      if(!s.leader){navigate(s,p,Infinity,dt);continue;}
      const offset=offsets[i],bearing=offset.bearing+(rotate?course-leader.start.course:0);
      // Consecutive turns pass through the leader's bend. Abeam stations
      // start their turn earlier on the inside and later on the outside.
      if(rotate&&!leader.air&&lead.next!==next&&Math.abs(turn)>2){
        const lateral=offset.range*Math.sin((bearing-course)*rad);
        const corner=destination(destination(point,lateral,course+90),-Math.sign(turn)*lateral,course);
        const from=s.turns.at(-1)??s.point;
        if(Math.abs(wrap(measure(from,corner).bearing-course))<90)s.turns=[...s.turns,corner];
      }
      if(dt)follow(s,p,lead,course,destination(point,offset.range,bearing),dt);
    }
  }
  move(initial,0);
  const step=leader.air?1:4,checkpoints=[initial];
  let time=0,current=initial;
  function frame(seconds:number){
    const t=Number.isFinite(seconds)?Math.max(0,seconds):0;
    if(time===t)return current;
    const minute=Math.min(Math.floor(t/60),checkpoints.length-1);
    let cursor=minute*60;
    current=checkpoints[minute].map(s=>({...s}));
    let index=events.findIndex(e=>e.order.seconds>cursor);
    while(cursor<t){
      const end=Math.min(cursor+step,t);
      while(index>=0&&index<events.length&&events[index].order.seconds<=end){
        const event=events[index++];
        if(event.order.seconds>cursor)move(current,event.order.seconds-cursor);
        cursor=event.order.seconds;
        apply(current,event);
      }
      move(current,end-cursor);
      cursor=end;
      if(cursor%60===0&&cursor/60===checkpoints.length)checkpoints.push(current.map(s=>({...s})));
    }
    time=t;
    return current;
  }
  return plans.map(({section,estimated},i)=>({section,estimated:estimated||leader.estimated,at:t=>frame(t)[i]}));
}
