import {feature} from "topojson-client";
import {wrap,type Point} from "./scenario";

// Natural Earth, public domain. Prepare each polygon once per editor and
// discard off-screen polygons before asking the canvas to rasterize them.
export function coastline(atlas:any) {
  const land=feature(atlas,atlas.objects.land).features[0].geometry.coordinates.map(polygon=>{
    const path=new Path2D();
    let west=180,east=-180,north=-90,south=90;
    for(const ring of polygon) {
      for(const [i,[x,y]] of ring.entries()) {
        west=Math.min(west,x);east=Math.max(east,x);north=Math.max(north,y);south=Math.min(south,y);
        if(!i) path.moveTo(x,-y);else path.lineTo(x,-y);
      }
      path.closePath();
    }
    return {path,west,east,north,south};
  });
  return (c:CanvasRenderingContext2D,view:Projection)=>{
    const {width:w,height:h,zoom,center}=view;
    c.fillStyle="#102333";c.fillRect(0,0,w,h);
    const dx=zoom*60*view.aspect,dy=zoom*60;
    const left=center.lon-w/2/dx,right=center.lon+w/2/dx,top=center.lat+h/2/dy,bottom=center.lat-h/2/dy;
    c.fillStyle="#374a4a";c.strokeStyle="#728784";
    for(const offset of [-360,0,360]) {
      c.save();c.translate((offset-left)*dx,top*dy);c.scale(dx,dy);c.lineWidth=.8/dy;
      for(const item of land) {
        if(item.east+offset<left||item.west+offset>right||item.south>top||item.north<bottom) continue;
        c.fill(item.path,"evenodd");c.stroke(item.path);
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
  fit(points:Point[],origin?:Point) {
    if(!points.length) {this.center=origin??{lat:0,lon:0};this.zoom=1;return;}
    const base=points[0].lon,xs=points.map(p=>wrap(p.lon-base)),ys=points.map(p=>p.lat);
    this.center={lat:(Math.min(...ys)+Math.max(...ys))/2,lon:wrap(base+(Math.min(...xs)+Math.max(...xs))/2)};
    this.zoom=Math.max(.02,Math.min(15,(this.width*.76)/(60*this.aspect*(Math.max(...xs)-Math.min(...xs))),
      (this.height*.76)/(60*(Math.max(...ys)-Math.min(...ys)))));
  }
}
