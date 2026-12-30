import {wrap,type Point} from "./scenario";

// Sea Power's equirectangular grid has 24 height intervals per 0.2° terrain
// chunk. Its local world uses the same scale on both axes, including at sea.
export const samples=120,chunk=24,columns=360*samples,rows=180*samples;
export const tileSize=2400;
export const radius=chunk*4,width=radius*2+1,spacing=1852/2;
const degree=spacing*samples;
export type Grid={x:number;y:number};
export type TerrainPatch=Grid & {heights:string};
export function location(p:Point):Grid {
  // Align the DEM to the same three-column, one-row offset as Sea Power.
  return {x:(wrap(p.lon)+180-.025)*samples,y:(90-p.lat-1/samples)*samples};
}
export function patchCenter(p:Point):Grid {
  const {x,y}=location(p);
  return {x:Math.round(x/chunk)*chunk,y:Math.round(y/chunk)*chunk};
}
export function local(origin:Point,p:Point) {
  return {x:wrap(p.lon-origin.lon)*degree,z:(origin.lat-p.lat)*degree};
}
export function world(origin:Point,x:number,z:number):Point {
  return {lon:wrap(origin.lon+x/degree),lat:Math.max(-90,Math.min(90,origin.lat-z/degree))};
}
export function terrainHeight(m:number) {
  return m>=0?m:m*(m> -50?4:2);
}
export class Elevation {
  readonly data:Float32Array;
  constructor(readonly center:Grid,private raw:Int16Array) {
    if(raw.length!==width*width)throw Error("Invalid terrain patch");
    this.data=Float32Array.from(raw,terrainHeight);
  }
  offset(p:Point) {
    const g=location(p);
    return {x:wrap((this.center.x-g.x)/samples)*degree,z:(this.center.y-g.y)*spacing};
  }
  sample(p:Point,unscaled=false) {
    const d=this.offset(p),x=radius-d.x/spacing,y=radius-d.z/spacing;
    if(x<0||y<0||x>=width-1||y>=width-1)return;
    const a=Math.floor(x),b=Math.floor(y),idx=b*width+a;
    const values=unscaled?this.raw:this.data;
    const lerp=(i:number)=>values[i]+(values[i+1]-values[i])*(x-a);
    return lerp(idx)*(1-(y-b))+lerp(idx+width)*(y-b);
  }
}
