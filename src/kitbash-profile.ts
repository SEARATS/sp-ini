export interface MeshProfile {
  dimensions:number[];
  geometryId:string;
  stackId?:number;
  triangles?:number;
}
export const geometryTags=["Simple","Box","Rectangular prism","Cube","Triangle","Rectangle","Square","Long","Thin","Wide","Flat","Flat panel"];
export function proportions(dimensions:number[]) {
  const [length,width,height]=dimensions;
  const tags:string[]=[];
  if (!(length>0 && width>0 && height>=0)) return tags;
  if (length>=3*width) tags.push("Long");
  if (length>=8*height) tags.push("Thin");
  if (width>=4*height) {
    tags.push("Flat");
    if (width>=length/2) tags.push("Wide");
  }
  if (height<=length*1e-7 && width>length*1e-6) tags.push("Flat panel");
  return tags;
}
export function shapeDistance(a:number[],b:number[]) {
  const floor=0.001;
  const ratio=(n:number,d:number)=>Math.max(floor,n/d);
  const diff=(x:number,y:number)=>Math.abs(Math.log(x/y));
  return diff(ratio(a[1],a[0]),ratio(b[1],b[0]))+
    diff(ratio(a[2],a[0]),ratio(b[2],b[0]))+0.5*diff(a[0],b[0]);
}
