import {find,get,mapCenter,valid,wrap,type Point,type Scenario} from "./scenario";
import {spacing} from "./scenario-terrain";

const rad=Math.PI/180;
const t=(phi:number)=>Math.tan(Math.PI/4+phi/2);
export type Bounds=ReturnType<typeof scenarioBounds>;

// Sea Power's playable square lives in an oblique Lambert conformal conic
// frame. Rotating the pole about its own axis cancels in longitude differences.
export function scenarioBounds(doc:Scenario) {
  const env=find(doc,"Environment"),center=mapCenter(doc);
  if(!env||!center)return;
  const read=(key:string)=>Number(get(env,"Lambert"+key)?.trim()||NaN);
  const extent=read("Extent"),p1=read("Parallel1")*rad,p2=read("Parallel2")*rad;
  const pole={lat:read("AxisLatitude"),lon:read("AxisLongitude")};
  if(!valid(pole)||!(extent>0&&Number.isFinite(extent))||
    !(Math.abs(p1)<Math.PI/2&&Math.abs(p2)<Math.PI/2)||Math.abs(p1+p2)<1e-6)return;
  const sin=Math.sin(pole.lat*rad),cos=Math.cos(pole.lat*rad);
  function rotate(p:Point) {
    const r=Math.cos(p.lat*rad),z=Math.sin(p.lat*rad),a=(p.lon-pole.lon)*rad;
    const x=r*Math.cos(a),y=r*Math.sin(a);
    return {lat:Math.asin(Math.max(-1,Math.min(1,cos*x+sin*z))),lon:Math.atan2(y,sin*x-cos*z)};
  }
  const ref=rotate(center);
  const n=Math.abs(p1-p2)<1e-6?Math.sin(p1):Math.log(Math.cos(p1)/Math.cos(p2))/Math.log(t(p2)/t(p1));
  const f=Math.cos(p1)*t(p1)**n/n,rho=f/t(ref.lat)**n;
  const scale=n*rho/Math.cos(ref.lat)/6378000;
  const pixels=Math.ceil(2*extent/scale/(111317.09969219833/120));
  if(!(pixels>0&&Number.isFinite(pixels))||Math.abs(ref.lat)>=Math.PI/2)return;
  const metres=pixels*spacing/(2*extent);
  const margin=read("MarginNm");
  const half=extent*metres;
  const limit=Math.max(half/2,half-1852*(Number.isFinite(margin)&&margin>=0?margin:1));
  function project(p:Point) {
    const oblique=rotate(p),a=n*wrap((oblique.lon-ref.lon)/rad)*rad,r=f/t(oblique.lat)**n;
    return {x:metres*r*Math.sin(a),z:metres*(r*Math.cos(a)-rho)};
  }
  function inverse(x:number,z:number) {
    const y=rho+z/metres,sign=Math.sign(n);
    const a=ref.lon+Math.atan2(sign*x/metres,sign*y)/n;
    const phi=2*Math.atan((f/(sign*Math.hypot(x/metres,y)))**(1/n))-Math.PI/2;
    const u=Math.cos(phi)*Math.cos(a),v=Math.cos(phi)*Math.sin(a),w=Math.sin(phi);
    return {lat:Math.asin(Math.max(-1,Math.min(1,sin*w-cos*u)))/rad,lon:wrap(pole.lon+Math.atan2(v,sin*u+cos*w)/rad)};
  }
  const outline:Point[]=[],corners:Point[]=[];
  for(let side=0;side<4;side++)for(let i=0;i<48;i++) {
    const s=limit*(i/24-1);
    const x=[s,limit,-s,-limit][side],z=[-limit,s,limit,-s][side];
    const point=inverse(x,z);
    if(!i)corners.push(point);
    outline.push(point);
  }
  outline.push(outline[0]);
  function contains(p:Point) {
    const {x,z}=project(p);
    return Math.max(Math.abs(x),Math.abs(z))<=limit+.001;
  }
  return {project,inverse,contains,outline,corners,limit};
}
