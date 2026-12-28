import type {ChartProjection} from "./scenario-projection";
import {location,samples,type Grid} from "./scenario-terrain";
import {wrap} from "./scenario";

// In-memory relief from the selected mod. The small world image is also the
// fallback while the camera is moving or a high-resolution window is pending.
function raster(data:string,w:number,h:number) {
  const canvas=document.createElement("canvas");
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext("2d"),image=ctx.createImageData(w,h);
  const bytes=atob(data);
  if(bytes.length!==w*h)throw Error("Invalid terrain dimensions");
  for(let i=0;i<bytes.length;i++) {
    const v=bytes.charCodeAt(i)-128;
    const rgb=v<0?[22+v*.12,57+v*.32,76+v*.32]:[59+v*1.15,83+v*.79,77+v*.58];
    image.data[i*4]=rgb[0];image.data[i*4+1]=rgb[1];image.data[i*4+2]=rgb[2];image.data[i*4+3]=255;
  }
  ctx.putImageData(image,0,0);
  return {canvas,pixels:new Uint32Array(image.data.buffer)};
}
type Window=Grid & {step:number};
export class Relief {
  private world:ReturnType<typeof raster>;
  private pending:Window;
  private detail:Window & {canvas:HTMLCanvasElement};
  private sphere=document.createElement("canvas");
  private ticket=0;
  constructor(data:string,private send:(data:unknown)=>void) {
    if(data)this.world=raster(data,1800,900);
  }
  receive(ticket:number,patch?:string) {
    if(ticket!==this.ticket||!this.pending)return false;
    if(patch)this.detail={...this.pending,canvas:raster(patch,600,600).canvas};
    this.pending=undefined;
    return !!patch;
  }
  chart(c:CanvasRenderingContext2D,view:ChartProjection,moving:boolean) {
    const {width:w,height:h,zoom,center}=view;
    const dx=zoom*60*view.aspect,dy=zoom*60;
    const left=center.lon-w/2/dx,right=center.lon+w/2/dx,top=center.lat+h/2/dy,bottom=center.lat-h/2/dy;
    c.fillStyle="#102333";c.fillRect(0,0,w,h);
    if(this.world)for(const shift of [-360,0,360])
      c.drawImage(this.world.canvas,(shift-180-left)*dx,(top-90)*dy,360*dx,180*dy);
    const span=Math.max(w/dx,h/dy),step=[1,2,4].find(n=>span<=4*n);
    if(step) {
      const {x,y}=location(center);
      const near=(a:Window)=>a&&a.step===step&&Math.abs(wrap((a.x-x)/samples))<step*.45&&Math.abs(a.y-y)<samples*step*.45;
      if(!moving&&!near(this.pending)&&!near(this.detail)) {
        this.pending={x:Math.max(0,Math.round(x)),y:Math.max(0,Math.round(y)),step};
        this.send({type:"terrain",...this.pending,ticket:++this.ticket});
      }
      const d=this.detail;
      if(d) {
        const size=600*d.step/samples;
        c.drawImage(d.canvas,w/2+(wrap((d.x-x)/samples)-size/2-d.step/2/samples)*dx,
          h/2+((d.y-y)/samples-size/2-d.step/2/samples)*dy,size*dx,size*dy);
      }
    }
    return {left,right,top,bottom,dx,dy};
  }
  globe(c:CanvasRenderingContext2D,view:ChartProjection,moving:boolean) {
    if(!this.world)return;
    const {width,height,radius,center}=view;
    const scale=Math.min(1,(moving?320:940)/Math.max(width,height));
    const w=this.sphere.width=Math.ceil(width*scale),h=this.sphere.height=Math.ceil(height*scale);
    const ctx=this.sphere.getContext("2d"),image=ctx.createImageData(w,h);
    const out=new Uint32Array(image.data.buffer),angle=center.lat*Math.PI/180;
    const sin=Math.sin(angle),cos=Math.cos(angle);
    for(let j=0;j<h;j++) {
      const y=(h/2-j-.5)/(radius*scale);
      for(let i=0;i<w;i++) {
        const x=(i+.5-w/2)/(radius*scale),z2=1-x*x-y*y;
        if(z2<0)continue;
        const z=Math.sqrt(z2);
        const lon=center.lon+180/Math.PI*Math.atan2(x,z*cos-y*sin);
        const lat=180/Math.PI*Math.asin(y*cos+z*sin);
        const row=Math.min(899,Math.floor((90-lat)*5));
        out[j*w+i]=this.world.pixels[row*1800+Math.floor((lon+540)*5)%1800];
      }
    }
    ctx.putImageData(image,0,0);
    c.drawImage(this.sphere,0,0,width,height);
  }
}
