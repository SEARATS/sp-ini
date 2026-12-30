import {feature} from "topojson-client";
import {wrap,type Point} from "./scenario";

// Atlas rings can jump between +180 and -180. Unwrap each ring before
// projecting and close polar caps through the pole, never across the ocean.
export function unwrapRing(ring:number[][]) {
  let x=ring[0][0];
  const points=ring.map(([lon,lat])=>{
    if(Math.abs(lon-x)>180)lon+=360*Math.round((x-lon)/360);
    x=lon;
    return [lon,-lat];
  });
  const polar=Math.abs(x-points[0][0])>180;
  return {points,polar};
}

function bounds(points:number[][]) {
  let west=Infinity,east=-Infinity,north=Infinity,south=-Infinity;
  for(const [x,y] of points) {
    west=Math.min(west,x);east=Math.max(east,x);
    north=Math.min(north,y);south=Math.max(south,y);
  }
  return {west,east,north,south};
}
function prepareRing(ring:number[][],near?:number) {
  const {points,polar}=unwrapRing(ring);
  const {west,east}=bounds(points);
  const shift=360*Math.round(((near??0)-(west+east)/2)/360);
  if(shift)for(const p of points)p[0]+=shift;
  const box=bounds(points);
  const chunks=[];
  // A 64-point segment entirely outside one edge can be replaced by its
  // chord without changing the winding anywhere inside the viewport.
  for(let i=0;i<points.length-1;i+=64) {
    const part=points.slice(i,i+65);
    chunks.push({...bounds(part),points:part});
  }
  if(polar) {
    const pole=points[0][1]>0?90:-90;
    points.push([points.at(-1)[0],pole],[points[0][0],pole]);
    box.north=Math.min(box.north,pole);box.south=Math.max(box.south,pole);
  }
  return {...box,chunks,start:points[0],cap:polar?points.slice(-2):[]};
}

export function coastline(atlas:any) {
  const land=feature(atlas,atlas.objects.land).features[0].geometry.coordinates.map((polygon:number[][][])=>{
    const outer=prepareRing(polygon[0]);
    return [outer,...polygon.slice(1).map(r=>prepareRing(r,(outer.west+outer.east)/2))];
  });
  return (c:CanvasRenderingContext2D,view:Projection)=>{
    const {width:w,height:h,zoom,center}=view;
    c.fillStyle="#102333";c.fillRect(0,0,w,h);
    const dx=zoom*60*view.aspect,dy=zoom*60;
    const left=center.lon-w/2/dx,right=center.lon+w/2/dx,top=center.lat+h/2/dy,bottom=center.lat-h/2/dy;
    c.fillStyle="#374a4a";c.strokeStyle="#728784";
    for(const offset of [-360,0,360]) {
      c.save();c.translate((offset-left)*dx,top*dy);c.scale(dx,dy);c.lineWidth=.8/dy;
      const outside=(box:ReturnType<typeof bounds>)=>box.east+offset<left-2/dx||box.west+offset>right+2/dx||
        box.south< -top-2/dy||box.north> -bottom+2/dy;
      for(const rings of land) {
        if(outside(rings[0]))continue;
        c.beginPath();
        for(const ring of rings) {
          if(outside(ring))continue;
          c.moveTo(ring.start[0],ring.start[1]);
          for(const chunk of ring.chunks) {
            const points=chunk.points;
            for(let i=outside(chunk)?points.length-1:1;i<points.length;i++)c.lineTo(points[i][0],points[i][1]);
          }
          if(ring.cap.length) {
            c.stroke();
            for(const [x,y] of ring.cap)c.lineTo(x,y);
          }
          c.closePath();
        }
        c.fill("evenodd");if(!rings[0].cap.length)c.stroke();
      }
      c.restore();
    }
    return {left,right,top,bottom,dx,dy};
  };
}

export class Projection {
  center:Point={lat:0,lon:0};
  zoom=4;
  constructor(protected canvas:HTMLCanvasElement,private fixedWidth?:number,private fixedHeight?:number){}
  get width(){return this.fixedWidth??this.canvas.clientWidth;}
  get height(){return this.fixedHeight??this.canvas.clientHeight;}
  get aspect(){return Math.max(.03,Math.cos(this.center.lat*Math.PI/180));}
  project(p:Point) {
    return {x:this.width/2+wrap(p.lon-this.center.lon)*this.zoom*this.aspect*60,
      y:this.height/2+(this.center.lat-p.lat)*this.zoom*60};
  }
  inverse(x:number,y:number) {
    return {lon:wrap(this.center.lon+(x-this.width/2)/(this.zoom*60*this.aspect)),
      lat:Math.min(90,Math.max(-90,this.center.lat-(y-this.height/2)/(this.zoom*60)))};
  }
  fit(points:Point[],origin?:Point,maxZoom=15) {
    if(!points.length) {this.center=origin??{lat:0,lon:0};this.zoom=1;return;}
    const base=points[0].lon,xs=points.map(p=>wrap(p.lon-base)),ys=points.map(p=>p.lat);
    this.center={lat:(Math.min(...ys)+Math.max(...ys))/2,lon:wrap(base+(Math.min(...xs)+Math.max(...xs))/2)};
    this.zoom=Math.max(.02,Math.min(maxZoom,(this.width*.76)/(60*this.aspect*(Math.max(...xs)-Math.min(...xs))),
      (this.height*.76)/(60*(Math.max(...ys)-Math.min(...ys)))));
  }
}
