import {mapCenter,placement,unitPattern,type Point,type Scenario} from "./scenario";
import {scenarioBounds,type Bounds} from "./scenario-bounds";
import {destination,measure,rad} from "./scenario-placement";
import {generated} from "./scenario-traffic";
import {deploymentFocus} from "./scenario-focus";
import type {Passage,Shipping} from "./scenario-shipping";

type Plane={x:number;z:number};
type Area=Pick<Bounds,"project"|"inverse"|"limit"|"contains">;
export function missionArea(doc:Scenario,where:Point):Area & {estimated?:boolean}{
  const bounds=scenarioBounds(doc);
  if(bounds)return bounds;
  const origin=mapCenter(doc);
  const units=deploymentFocus(doc.sections.filter(s=>unitPattern.test(s.name)&&!generated(doc,s.line)).map(s=>placement(s,origin)?.point).filter(Boolean));
  const base=units[0]??origin??where;
  const xy=(p:Point)=>{
    const {bearing,range}=measure(base,p);
    return {x:Math.sin(bearing*rad)*range*1852,z:Math.cos(bearing*rad)*range*1852};
  };
  const ps=units.length?units.map(xy):[xy(base)];
  const span=(ns:number[])=>({center:(Math.max(...ns)+Math.min(...ns))/2,half:(Math.max(...ns)-Math.min(...ns))/2});
  const x=span(ps.map(p=>p.x)),z=span(ps.map(p=>p.z));
  const limit=Math.max(50*1852,Math.max(x.half,z.half)*1.25);
  function project(p:Point){const q=xy(p);return {x:q.x-x.center,z:q.z-z.center};}
  function inverse(u:number,v:number){return destination(base,Math.hypot(u+x.center,v+z.center)/1852,Math.atan2(u+x.center,v+z.center)/rad);}
  function contains(p:Point){const q=project(p);return Math.max(Math.abs(q.x),Math.abs(q.z))<=limit+.001;}
  return {project,inverse,limit,contains,estimated:true};
}

const axes=["x","z"] as const;
const mix=(a:Plane,b:Plane,k:number)=>({x:a.x+k*(b.x-a.x),z:a.z+k*(b.z-a.z)});
const length=(a:Plane,b:Plane)=>Math.hypot(a.x-b.x,a.z-b.z);
const geo=(a:Area,p:Plane)=>a.inverse(p.x,p.z);

// Clip complete legs, including those with BOTH ports outside the mission.
// An excursion outside splits the route. Never bridge two separate crossings.
function crossings(points:Point[],area:Area){
  const segments:{points:Point[];nm:number}[]=[];
  let tail:Plane;
  for(let i=1;i<points.length;i++){
    const a=area.project(points[i-1]),b=area.project(points[i]);
    const d=length(a,b);
    if(!Number.isFinite(d)||d>measure(points[i-1],points[i]).range*1852*4) {tail=undefined;continue;}
    let lo=0,hi=1;
    for(const key of axes){
      const v=b[key]-a[key],limit=area.limit;
      if(!v){if(Math.abs(a[key])>limit)hi=-1;continue;}
      const t=(-limit-a[key])/v,u=(limit-a[key])/v;
      lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));
    }
    if((hi-lo)*d<2){tail=undefined;continue;}
    const start=mix(a,b,lo),end=mix(a,b,hi);
    if(!tail||length(tail,start)>1)segments.push({points:[geo(area,start)],nm:0});
    const current=segments.at(-1);
    current.points.push(geo(area,end));current.nm+=(hi-lo)*d/1852;tail=end;
  }
  return segments;
}

function polygon(points:Point[],area:Area){
  let ring=points.map(area.project);
  if(ring.some(p=>!Number.isFinite(p.x+p.z)))return [];
  for(const axis of axes)for(const sign of [-1,1]){
    const input=ring;ring=[];
    let a=input.at(-1);
    for(const b of input){
      const u=sign*a[axis]-area.limit,v=sign*b[axis]-area.limit;
      if((u>0)!==(v>0))ring.push(mix(a,b,u/(u-v)));
      if(v<=0)ring.push(b);
      a=b;
    }
  }
  const size=ring.reduce((n,a,i)=>{const b=ring[(i+1)%ring.length];return n+a.x*b.z-a.z*b.x;},0);
  return Math.abs(size)>2?ring.map(p=>geo(area,p)):[];
}

type Crossing=Passage&{nm:number};

// Ports beyond the boundary often share the entire playable section. Compare
// both channels at INI precision. A one-way route has no interchangeable return.
function consolidate(routes:Crossing[]){
  const line=(points:Point[])=>points.map(p=>p.lat.toFixed(6)+","+p.lon.toFixed(6)).join(";");
  const groups=new Map<string,Crossing&{aliases:string[]}>();
  const name=(r:Crossing)=>r.from+" → "+r.to;
  const counts=new Map<string,number>();
  for(const r of routes)counts.set(name(r),(counts.get(name(r))??0)+1);
  routes.forEach((r,i)=>{
    const out=line(r.points),back=line(r.reverse??r.points.slice().reverse());
    const key=back&&back<out?back+"|"+out:out+"|"+back;
    // Keep the original source names so saved groups still match the picker.
    const label=counts.get(name(r))>1?name(r)+" ("+Math.round(r.nm)+" NM · "+(i+1)+")":name(r);
    const shared=groups.get(key);
    if(!shared){groups.set(key,{...r,aliases:[label]});return;}
    shared.aliases.push(label);
    shared.types=[...new Set([...shared.types,...r.types])];
  });
  return [...groups.values()];
}

export function suggestions(data:Shipping,area:Area){
  const routes:Crossing[]=[];
  for(const r of data.routes){
    const outbound=crossings(r.points,area),inbound=crossings(r.reverse??[],area);
    for(const leg of outbound){
      const points=leg.points;
      const cost=(p:Point[])=>measure(p[0],points.at(-1)).range+measure(p.at(-1),points[0]).range;
      const match=inbound.sort((a,b)=>cost(a.points)-cost(b.points))[0];
      const back=match&&cost(match.points)<leg.nm?inbound.shift().points:[];
      // An ordinary two-way lane needs only one editable polyline.
      const shared=back.length===points.length&&back.every((p,i)=>measure(p,points.at(-1-i)).range<.001);
      routes.push({...r,points,reverse:shared?undefined:back,nm:leg.nm});
    }
    for(const leg of inbound)routes.push({...r,...leg,from:r.to,to:r.from,reverse:[]});
  }
  const zones=data.zones.map(z=>({...z,points:polygon(z.points,area)})).filter(z=>z.points.length>=3);
  return {routes:consolidate(routes.sort((a,b)=>b.nm-a.nm)),zones};
}
