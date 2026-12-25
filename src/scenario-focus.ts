import {wrap,type Point} from "./scenario";
import type {Bounds} from "./scenario-bounds";

// Keep the full unit list for icons and counts. A distant patrol or reserve
// should not reduce the main engagement to a single dot in a thumbnail.
export function deploymentFocus(points:Point[],bounds?:Bounds):Point[] {
  const group=bounds?points.filter(p=>bounds.contains(p)):points;
  if(!group.length)return bounds?.outline??[];
  if(group.length<3)return group;
  // Unwrap about the fleet, even when the first point is the distant outlier.
  const rad=Math.PI/180;
  let x=0,y=0;
  for(const p of group) {x+=Math.cos(p.lon*rad);y+=Math.sin(p.lon*rad);}
  const base=Math.atan2(y,x)/rad;
  const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
  const lat=median(group.map(p=>p.lat)),lon=base+median(group.map(p=>wrap(p.lon-base)));
  const scale=Math.max(.03,Math.cos(lat*Math.PI/180));
  const ranked=group.map(point=>({point,d:Math.hypot(point.lat-lat,wrap(point.lon-lon)*scale)})).sort((a,b)=>a.d-b.d);
  const core=ranked[Math.floor((ranked.length-1)*.75)].d;
  const threshold=Math.max(.03,core*2.25);
  return ranked.filter(item=>item.d<=threshold).map(item=>item.point);
}
