import {TacticalIcons,affiliation,iconKey,drawArrow,drawRegion,drawLine,symbolKind,symbolColor,duplicateAnchor} from "./scenario-symbols";
import {coastline,Projection} from "./scenario-geography";
import {get,wrap,format,position,placement,route,unitPattern,type Point,type Scenario} from "./scenario";
import type {IniSection} from "./ini";

const drawCoast=coastline(require("world-atlas/land-10m.json"));
export type Mark=Point & {section:IniSection;key:string;index?:number;unit?:boolean;label?:string};
export function marks(doc:Scenario,origin:Point,labelFor:(s:IniSection)=>string) {
  const result:Mark[]=[];
  for(const section of doc.sections) {
    const loc=unitPattern.test(section.name)&&placement(section,origin);
    const alias=duplicateAnchor(section);
    if(loc) result.push({...loc.point,section,key:loc.entry.name,unit:true,label:labelFor(section)});
    for(const {name:key,value} of section.keys) {
      if(/^(?:Action_Unit)?Waypoints$/i.test(key) && !/^PatrolZone/i.test(section.name)) {
        for(const {index,point} of route(value,origin)) if(point) result.push({...point,index,section,key});
      } else if(/^GeoPoint\d*$|^Center$|_PositionNM$/i.test(key)) {
        if(alias&&/^geopoint$/i.test(key))continue;
        if(/_PositionNM$/i.test(key)&&get(section,key.replace(/PositionNM$/i,"PositionRelativeTo")))continue;
        const p=position(value.replace(/^geo,/i,""),origin,/_PositionNM$/i.test(key)&&!/^geo,/i.test(value));
        if(p) result.push({...p,section,key,label:labelFor(section)});
      }
    }
  }
  return result;
}
export class Chart extends Projection {
  readonly icons=new TacticalIcons();
  private labels:{mark:Mark;left:number;right:number;top:number;bottom:number}[]=[];
  labelAt(x:number,y:number) {
    return this.labels.find(r=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)?.mark;
  }
  draw(points:Mark[],selected:string,player:string,enemy:string,labels:boolean,origin?:Point,areas=true,classification?:(s:IniSection)=>string) {
    const canvas=this.canvas,{width:w,height:h,zoom}=this,ratio=window.devicePixelRatio;
    if(canvas.width!==Math.round(w*ratio)) canvas.width=Math.round(w*ratio);
    if(canvas.height!==Math.round(h*ratio)) canvas.height=Math.round(h*ratio);
    const c=canvas.getContext("2d");
    c.setTransform(ratio,0,0,ratio,0,0);
    const {left,right,top,bottom,dx,dy}=drawCoast(c,this);
    c.font="11px Segoe UI, sans-serif";c.fillStyle="#8ca7b8";c.strokeStyle="#a6c4cd20";c.beginPath();
    const step=(scale:number)=>[.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2,5,10,15,30,60,90,180].find(n=>n*scale>105)??180;
    for(let x=Math.ceil(left/step(dx))*step(dx);x<right;x+=step(dx)) {
      const a=(x-left)*dx;c.moveTo(a,0);c.lineTo(a,h);c.fillText(format(wrap(x))+"°",a+4,15);
    }
    for(let y=Math.ceil(bottom/step(dy))*step(dy);y<top;y+=step(dy)) {
      const b=(top-y)*dy;c.moveTo(0,b);c.lineTo(w,b);if(Math.abs(y)<=90)c.fillText(format(y)+"°",5,b-4);
    }
    c.stroke();
    const side=(s:IniSection)=>affiliation(s,player,enemy);
    const color=(s:IniSection)=>symbolColor(s,side(s));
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
      const kind=symbolKind(s);
      if(kind==="line") {
        const path=corners.sort((a,b)=>Number(a.key.slice(8))-Number(b.key.slice(8)));
        const curve=position(get(s,"CurvePoint1"));
        drawLine(c,s,path.map(p=>this.project(p)),symbolColor(s,side(s),true),curve&&this.project(curve));
        continue;
      }
      if(corners.length&&!kind) poly(corners,corners.length>=3);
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
        if(kind) {
          const {x,y}=this.project(m);
          if(["circle","rectangle","oval"].includes(kind)) {
            c.save();c.translate(x,y);drawRegion(c,s,kind,zoom,side(s));c.restore();
          }
          continue;
        }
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
    this.labels=[];
    const occupied=points.map(p=>{const {x,y}=this.project(p);return [x-9,x+9,y-9,y+9];});
    const priority=(m:Mark)=>Number(m.section.name===selected)*2+Number(!!m.unit);
    const ordered=points.slice().sort((a,b)=>priority(b)-priority(a));
    const named=new Set<IniSection>();
    for(const m of ordered) {
      const {x,y}=this.project(m),active=m.section.name===selected;
      if(!m.label || named.has(m.section) || (!labels&&!active) || x<0 || x>w || y<0 || y>h) continue;
      const kind=symbolKind(m.section);
      // Uncaptioned arrows and icons are already identified by their shape.
      if(kind&&kind!=="label"&&!active&&(m.label===m.section.name||kind==="threatarrow"&&m.label.startsWith("Threat arrow · ")))continue;
      const font=kind==="label"?Math.min(24,Math.max(10,Number(get(m.section,"FontSize"))||14)):12;
      c.font=(active?"bold ":"")+font+"px "+(/^handwritten$/i.test(get(m.section,"Font"))?"Segoe Print, cursive":"Segoe UI, sans-serif");
      const size=c.measureText(m.label).width+10,height=font+7;
      // Try either side of the marker, then fan out with a short leader in a convoy.
      const offsets=active||m.unit?[0,-22,22,-44,44,-66,66]:[0,-22,22];
      for(const offset of offsets) {
        const t=y+offset-Math.ceil(height/2);
        if(t<2||t+height+2>h)continue;
        const positions=[x+15,x-size-15];
        if(offset)positions.push(x-size/2);
        const l=positions.find(l=>l>=2&&l+size<=w-2&&
          !occupied.some(([a,b,d,e])=>a<l+size+2 && l<b+2 && t<e+2 && t+height+2>d));
        if(l===undefined)continue;
        named.add(m.section);
        occupied.push([l,l+size,t,t+height]);
        this.labels.push({mark:m,left:l,right:l+size,top:t,bottom:t+height});
        const ink=active?"#ffffff":color(m.section);
        if(offset) {
          c.beginPath();c.moveTo(x,y);c.lineTo(Math.max(l,Math.min(x,l+size)),t+height/2);
          c.strokeStyle=ink+"a0";c.lineWidth=1;c.stroke();
        }
        c.fillStyle="#071421db";c.fillRect(l,t,size,height);
        c.fillStyle=ink;c.fillText(m.label,l+5,t+font+2);
        break;
      }
    }
    for(const m of ordered.reverse()) {
      const {x,y}=this.project(m),active=m.section.name===selected;
      c.save();c.translate(x,y);c.lineWidth=1.5;
      if(active&&m.index===undefined) {c.strokeStyle="#fff";c.beginPath();c.arc(0,0,13,0,Math.PI*2);c.stroke();}
      const ink=color(m.section),kind=symbolKind(m.section);
      c.setLineDash([]);c.strokeStyle="#091724";c.fillStyle=ink;
      if(m.unit||kind==="uniticon") {
        const heading=Number(get(m.section,"Heading"));
        if(m.unit&&Number.isFinite(heading)) {
          c.save();c.rotate(heading*Math.PI/180);
          c.strokeStyle=ink;c.beginPath();c.moveTo(0,-9);c.lineTo(0,-19);c.stroke();c.restore();
        }
        c.fillStyle="#091724dc";c.beginPath();c.arc(0,0,10,0,Math.PI*2);c.fill();
        this.icons.draw(c,iconKey(m.section,side(m.section),classification?.(m.section)),ink,m.unit?21:25);
      } else if(kind==="threatarrow")drawArrow(c,get(m.section,"Bearing"),ink);
      else {
        c.beginPath();
        if(m.index!==undefined)c.arc(0,0,active?5:3,0,Math.PI*2);
        else if(kind==="label"||kind==="line")c.arc(0,0,active?4:2,0,Math.PI*2);
        else if(kind)c.arc(0,0,4,0,Math.PI*2);
        else c.rect(-5,-5,10,10);
        c.fill();c.stroke();
      }
      c.restore();
    }
    c.font="12px Segoe UI, sans-serif";
    const nm=10**Math.floor(Math.log10(120/zoom)),length=nm*zoom;
    c.fillStyle="#c1d2da";c.fillRect(14,h-15,length,2);c.fillText(format(nm)+" nm",14,h-21);
  }
}
