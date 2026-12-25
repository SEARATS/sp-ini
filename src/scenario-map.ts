import {feature} from "topojson-client";
import {get,wrap,format,position,placement,route,unitPattern,type Point,type Scenario} from "./scenario";
import type {IniSection} from "./ini";

// Natural Earth, public domain. Keep the coastline local to the webview.
const atlas=require("world-atlas/land-10m.json");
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
export type Mark=Point & {section:IniSection;key:string;index?:number;unit?:boolean;label?:string};
export function marks(doc:Scenario,origin:Point) {
  const result:Mark[]=[];
  for(const section of doc.sections) {
    const loc=unitPattern.test(section.name)&&placement(section,origin);
    if(loc) result.push({...loc.point,section,key:loc.entry.name,unit:true,label:get(section,"Type")||section.name});
    for(const {name:key,value} of section.keys) {
      if(/^(?:Action_Unit)?Waypoints$/i.test(key) && !/^PatrolZone/i.test(section.name)) {
        for(const {index,point} of route(value,origin)) if(point) result.push({...point,index,section,key});
      } else if(/^GeoPoint\d*$|^Center$|_PositionNM$/i.test(key)) {
        if(/_PositionNM$/i.test(key)&&get(section,key.replace(/PositionNM$/i,"PositionRelativeTo")))continue;
        const p=position(value.replace(/^geo,/i,""),origin,/_PositionNM$/i.test(key)&&!/^geo,/i.test(value));
        if(p) result.push({...p,section,key,label:get(section,"Name")||section.name});
      }
    }
  }
  return result;
}
export class Chart {
  center:Point={lat:0,lon:0};
  zoom=4;
  get aspect(){return Math.max(.03,Math.cos(this.center.lat*Math.PI/180));}
  constructor(public canvas:HTMLCanvasElement){}
  get width(){return this.canvas.clientWidth;}
  get height(){return this.canvas.clientHeight;}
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
  draw(points:Mark[],selected:string,player:string,enemy:string,labels:boolean,origin?:Point,areas=true) {
    const {canvas,width:w,height:h,zoom,center}=this,ratio=window.devicePixelRatio;
    if(canvas.width!==Math.round(w*ratio)) canvas.width=Math.round(w*ratio);
    if(canvas.height!==Math.round(h*ratio)) canvas.height=Math.round(h*ratio);
    const c=canvas.getContext("2d");
    c.setTransform(ratio,0,0,ratio,0,0);
    c.fillStyle="#102333";c.fillRect(0,0,w,h);
    const dx=zoom*60*this.aspect,dy=zoom*60;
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
    c.font="11px Segoe UI, sans-serif";c.fillStyle="#8ca7b8";c.strokeStyle="#a6c4cd20";c.beginPath();
    const step=(scale:number)=>[.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2,5,10,15,30,60,90,180].find(n=>n*scale>105)??180;
    for(let x=Math.ceil(left/step(dx))*step(dx);x<right;x+=step(dx)) {
      const a=(x-left)*dx;c.moveTo(a,0);c.lineTo(a,h);c.fillText(format(wrap(x))+"°",a+4,15);
    }
    for(let y=Math.ceil(bottom/step(dy))*step(dy);y<top;y+=step(dy)) {
      const b=(top-y)*dy;c.moveTo(0,b);c.lineTo(w,b);if(Math.abs(y)<=90)c.fillText(format(y)+"°",5,b-4);
    }
    c.stroke();
    const color=(s:IniSection)=>{
      const side=unitPattern.exec(s.name)?.[1]??get(s,"Side")??get(s,"Taskforce");
      return side===player?"#67c4ff":side===enemy||side==="Hostile"?"#ff887f":side?"#79ddbd":"#e1ba74";
    };
    const paths=new Map<IniSection,Mark[]>();
    for(const m of points) {
      if(!paths.has(m.section)) paths.set(m.section,[]);
      paths.get(m.section).push(m);
    }
    for(const [s,group] of paths) {
      const tint=color(s),active=s.name===selected;
      c.strokeStyle=tint+(active?"ee":"80");c.fillStyle=tint+"12";c.lineWidth=active?2:1;
      c.setLineDash(active?[]:[5,4]);
      const poly=(vertices:Point[],closed=false)=>{
        c.beginPath();
        vertices.forEach((p,i)=>{const {x,y}=this.project(p);if(i)c.lineTo(x,y);else c.moveTo(x,y);});
        if(closed) {c.closePath();c.fill();}
        c.stroke();
      };
      for(const key of new Set(group.filter(m=>m.index!==undefined).map(m=>m.key)))
        poly(group.filter(m=>m.unit||m.key===key));
      const corners=group.filter(m=>/^GeoPoint\d+$/i.test(m.key));
      if(corners.length) poly(corners,corners.length>=3);
      for(const m of group) {
        if(active && areas && m.unit && get(s,"RandomSpawnRange")) {
          const raw=get(s,"RandomSpawnCenter");
          const center=raw?position(raw,origin,true):m;
          if(center) {
            const {x,y}=this.project(center);
            c.save();c.setLineDash([5,4]);c.strokeStyle="#ffcf72";
            for(const radius of get(s,"RandomSpawnRange").split(",").map(Number)) {
              if(!Number.isFinite(radius)||radius<=0)continue;
              c.beginPath();c.arc(x,y,radius*zoom,0,Math.PI*2);c.stroke();
            }
            c.restore();
          }
        }
        if(m.index!==undefined || m.unit) continue;
        if(/^center$/i.test(m.key)&&get(s,"AreaPoints")) {
          const offsets=get(s,"AreaPoints").split("|").map(v=>position(v)).filter(Boolean);
          poly(offsets.map(p=>({lat:p.lat+m.lat,lon:p.lon+m.lon})),true);
        }
        const radiusKey=/_PositionNM$/i.test(m.key)?m.key.replace(/PositionNM$/i,"AreaRadiusNM"):"RadiusNm";
        const radius=Number(get(s,radiusKey)||get(s,"RecoveryRadiusNm"));
        const {x,y}=this.project(m);
        c.save();c.translate(x,y);c.rotate((Number(get(s,"Bearing"))||0)*Math.PI/180);c.beginPath();
        const width=Number(get(s,"WidthNm"))*zoom,height=Number(get(s,"HeightNm"))*zoom;
        if(radius>0 && Number.isFinite(radius)) c.arc(0,0,radius*zoom,0,Math.PI*2);
        else if(width>0&&height>0) c.rect(-width/2,-height/2,width,height);
        c.fill();c.stroke();c.restore();
      }
    }
    c.setLineDash([]);
    const occupied=points.map(p=>{const {x,y}=this.project(p);return [x-9,x+9,y-9];});
    const ordered=points.slice().sort((a,b)=>Number(b.section.name===selected)-Number(a.section.name===selected));
    for(const m of ordered) {
      const {x,y}=this.project(m),active=m.section.name===selected;
      if(!m.label || (!labels&&!active) || x<0 || x>w || y<0 || y>h) continue;
      c.font=(active?"bold ":"")+"12px Segoe UI, sans-serif";
      const size=c.measureText(m.label).width+10,l=x+size+15>w?x-size-12:x+12;
      const t=[y-11,y-30,y+10].find(t=>!occupied.some(([a,b,d])=>a<l+size && l<b && Math.abs(d-t)<20));
      if(t===undefined) continue;
      occupied.push([l,l+size,t]);
      c.fillStyle="#071421db";c.fillRect(l,t,size,19);
      c.fillStyle=active?"#fff":color(m.section);c.fillText(m.label,l+5,t+14);
    }
    for(const m of ordered.reverse()) {
      const {x,y}=this.project(m),active=m.section.name===selected;
      c.save();c.translate(x,y);c.lineWidth=1.5;
      if(active&&m.index===undefined) {c.strokeStyle="#fff";c.beginPath();c.arc(0,0,13,0,Math.PI*2);c.stroke();}
      c.strokeStyle="#091724";c.fillStyle=color(m.section);c.beginPath();
      if(m.unit) {
        c.rotate((Number(get(m.section,"Heading"))||0)*Math.PI/180);
        c.moveTo(0,-10);c.lineTo(7,7);c.lineTo(0,4);c.lineTo(-7,7);c.closePath();
      } else if(m.index!==undefined) c.arc(0,0,active?5:3,0,Math.PI*2);
      else c.rect(-5,-5,10,10);
      c.fill();c.stroke();c.restore();
    }
    const nm=10**Math.floor(Math.log10(120/zoom)),length=nm*zoom;
    c.fillStyle="#c1d2da";c.fillRect(14,h-15,length,2);c.fillText(format(nm)+" nm",14,h-21);
  }
}
