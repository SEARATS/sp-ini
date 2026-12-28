import type {Relief} from "./scenario-relief";
import {geoGraticule,geoPath} from "d3-geo";
import {feature} from "topojson-client";
import {coastline} from "./scenario-geography";
import {format,wrap} from "./scenario";
import type {ChartProjection} from "./scenario-projection";

const grid=geoGraticule().step([15,15])();
const land=(atlas:any)=>feature(atlas,atlas.objects.land);
let overview:ReturnType<typeof land>,detail:ReturnType<typeof land>,flat:ReturnType<typeof coastline>;

// Lighting only depends on the camera-facing normal, not the orientation of
// the Earth. Rasterize once, then scale the same small image with the globe.
function illumination() {
  const tile=document.createElement("canvas"),x=256,y=256,r=220,w=512,h=512;
  tile.width=w;tile.height=h;
  const c=tile.getContext("2d",{willReadFrequently:true});
  const halo=c.createRadialGradient(x,y,r,x,y,r+Math.min(56,r*.14));
  halo.addColorStop(0,"#4685ad70");halo.addColorStop(.3,"#28537940");halo.addColorStop(1,"#10243600");
  c.fillStyle=halo;c.fillRect(0,0,w,h);
  c.save();c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.clip();c.clearRect(0,0,w,h);
  const light=c.createRadialGradient(x-r*.3,y-r*.4,0,x,y,r);
  light.addColorStop(0,"#89c9d41c");light.addColorStop(.6,"#04111a24");
  light.addColorStop(.94,"#010a1a80");light.addColorStop(1,"#000613ac");
  c.fillStyle=light;c.fillRect(0,0,w,h);
  const rim=c.createRadialGradient(x,y,r*.92,x,y,r);
  rim.addColorStop(0,"#53bdf000");rim.addColorStop(.85,"#64c3f025");rim.addColorStop(1,"#8cdcff99");
  c.fillStyle=rim;c.fillRect(0,0,w,h);
  c.restore();
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.strokeStyle="#8bcae99e";c.lineWidth=1;c.stroke();
  return tile;
}
let shade:HTMLCanvasElement;

function globe(c:CanvasRenderingContext2D,view:ChartProjection,moving:boolean,relief?:Relief) {
  const {width:w,height:h,radius:r}=view,x=w/2,y=h/2;
  const path=geoPath(view.projection,c);
  c.fillStyle="#080f19";c.fillRect(0,0,w,h);
  c.fillStyle="#12344c";c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
  if(relief)relief.globe(c,view,moving);
  else {
    const earth=moving ? overview??=land(require("world-atlas/land-110m.json")) :
      detail??=land(require("world-atlas/land-50m.json"));
    c.beginPath();path(earth);
    c.fillStyle="#466660";c.fill();c.strokeStyle="#92b4a5";c.lineWidth=.7;c.stroke();
  }
  c.beginPath();path(grid);c.lineWidth=.75;c.strokeStyle="#b3deee35";c.stroke();
  const size=r*512/220;
  c.drawImage(shade??=illumination(),x-size/2,y-size/2,size,size);
}

function chart(c:CanvasRenderingContext2D,view:ChartProjection,moving:boolean,relief?:Relief) {
  const {left,right,top,bottom,dx,dy}=relief?relief.chart(c,view,moving):
    (flat??=coastline(require("world-atlas/land-10m.json")))(c,view);
  const {width:w,height:h}=view;
  c.font="11px Segoe UI, sans-serif";c.fillStyle="#8ca7b8";c.strokeStyle="#a6c4cd20";c.beginPath();
  const step=(scale:number)=>[.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2,5,10,15,30,60,90,180].find(n=>n*scale>105)??180;
  for(let x=Math.ceil(left/step(dx))*step(dx);x<right;x+=step(dx)) {
    const a=(x-left)*dx;c.moveTo(a,0);c.lineTo(a,h);c.fillText(format(wrap(x))+"°",a+4,15);
  }
  for(let y=Math.ceil(bottom/step(dy))*step(dy);y<top;y+=step(dy)) {
    const b=(top-y)*dy;c.moveTo(0,b);c.lineTo(w,b);if(b<h-32)c.fillText(format(y)+"°",5,b-4);
  }
  c.stroke();
}

// Keep land and the graticule out of the unit/selection repaint path. A CPU
// canvas avoids tessellating large, intricate coastlines on software WebGL.
export class GeographyLayer {
  private surface=document.createElement("canvas");
  private key="";
  relief?:Relief;
  invalidate(){this.key="";}
  draw(target:CanvasRenderingContext2D,view:ChartProjection,ratio:number,moving:boolean) {
    const {width,height}=target.canvas;
    const key=[width,height,ratio,view.center.lat,view.center.lon,view.zoom,(view.globe||!!this.relief)&&moving].join("/");
    if(!width||!height)return;
    if(key!==this.key) {
      if(this.surface.width!==width)this.surface.width=width;
      if(this.surface.height!==height)this.surface.height=height;
      const c=this.surface.getContext("2d",{alpha:false,willReadFrequently:true});
      c.save();c.setTransform(ratio,0,0,ratio,0,0);
      if(view.globe)globe(c,view,moving,this.relief);
      else chart(c,view,moving,this.relief);
      c.restore();this.key=key;
    }
    target.drawImage(this.surface,0,0,view.width,view.height);
  }
}
