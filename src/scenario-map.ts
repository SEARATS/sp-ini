import {TacticalIcons,affiliation,iconKey,drawArrow,drawRegion,drawLine,symbolKind,symbolColor,duplicateAnchor} from "./scenario-symbols";
import {waypointIcon,type OrderIcon} from "./scenario-waypoint-orders";
import {ChartProjection} from "./scenario-projection";
import {GeographyLayer} from "./scenario-earth";
import {get,format,position,placement,route,unitPattern,type Point,type Scenario} from "./scenario";
import type {IniSection} from "./ini";
import type {Poi} from "./scenario-poi";

function drawPoi(c:CanvasRenderingContext2D,poi:Poi,active:boolean) {
  const port=poi.kinds.includes("Port"),airport=poi.kinds.includes("Airport");
  c.fillStyle="#0b1b28";c.strokeStyle=active?"white":"#c0d6df";
  c.beginPath();c.arc(0,0,airport||port?8:5,0,Math.PI*2);c.fill();c.stroke();
  if(airport||port) {
    c.textAlign="center";c.textBaseline="middle";c.font="13px Segoe UI Symbol, sans-serif";
    c.fillStyle=airport?"#ffdb88":"#99d9f5";c.fillText(airport?"✈":"⚓",0,0);
    if(airport&&port) {
      c.fillStyle="#99d9f5";c.beginPath();c.arc(6,5,3,0,Math.PI*2);c.fill();
    }
  } else {
    c.fillStyle=poi.kinds.includes("Installation")?"#edb989":"#c0d6df";c.fillRect(-2,-2,4,4);
  }
}

const orderPaths:Record<OrderIcon,string>={
  SetTelegraph:"M-5 -3L-2 0L-5 3M0 -3L3 0L0 3",
  SetWeaponStatus:"M0 -5L4 -3V0Q4 3 0 5Q-4 3 -4 0V-3Z",
  SetSensors:"M-5 -1Q0 -7 5 -1M-3 1Q0 -2 3 1M0 3V4",
  AttackAtWaypoint:"M-3.5 0A3.5 3.5 0 1 1 3.5 0A3.5 3.5 0 1 1 -3.5 0M0 -5V-2M0 2V5M-5 0H-2M2 0H5",
  ReturnToBase:"M-5 -1L0 -5L5 -1M-3 -2V4H3V-2",
  other:"M0 -4V0M0 3V4"
};
const glyphs=new Map<OrderIcon,Path2D>();
function drawOrder(c:CanvasRenderingContext2D,order:Mark["order"],ink:string,active:boolean){
  const {icon,count}=order;
  if(!glyphs.has(icon))glyphs.set(icon,new Path2D(orderPaths[icon]));
  c.beginPath();c.arc(0,0,active?9:8,0,Math.PI*2);
  c.fillStyle=active?ink:"#091724";c.fill();
  c.strokeStyle=active?"#091724":ink;c.stroke();
  c.lineCap="round";c.lineJoin="round";c.stroke(glyphs.get(icon));
  if(count>1){
    c.fillStyle="#091724";c.beginPath();c.arc(7,-7,5,0,Math.PI*2);c.fill();
    c.strokeStyle=ink;c.beginPath();c.moveTo(4.5,-7);c.lineTo(9.5,-7);c.moveTo(7,-9.5);c.lineTo(7,-4.5);c.stroke();
  }
}

export type Mark=Point & {order?:ReturnType<typeof waypointIcon>;heading?:number;poi?:Poi;layer?:string;section:IniSection;key:string;index?:number;unit?:boolean;label?:string};
export function marks(doc:Scenario,origin:Point,labelFor:(s:IniSection)=>string) {
  const result:Mark[]=[];
  for(const section of doc.sections) {
    const loc=unitPattern.test(section.name)&&placement(section,origin);
    const alias=duplicateAnchor(section);
    if(loc) result.push({...loc.point,section,key:loc.entry.name,unit:true,label:labelFor(section)});
    for(const {name:key,value} of section.keys) {
      if(/^(?:Action_Unit)?Waypoints$/i.test(key) && !/^PatrolZone/i.test(section.name)) {
        for(const {index,point,suffix} of route(value,origin)) if(point) result.push({...point,index,section,key,order:waypointIcon(suffix),
          label:/^Action_/i.test(key)&&index===0?(get(section,"Name")||section.name):undefined});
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
export class Chart extends ChartProjection {
  readonly background=new GeographyLayer();
  moving=false;
  bounds?:Point[];
  suggestedBounds=false;
  drawn:Mark[]=[];
  readonly sideColors=new Map<string,string>();
  readonly icons=new TacticalIcons();
  private labels:{mark:Mark;left:number;right:number;top:number;bottom:number}[]=[];
  labelAt(x:number,y:number) {
    return this.labels.find(r=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)?.mark;
  }
  draw(points:Mark[],selected:string,player:string,enemy:string,labels:boolean,origin?:Point,areas=true,classification?:(s:IniSection)=>string) {
    const canvas=this.canvas,{width:w,height:h,zoom}=this,ratio=window.devicePixelRatio;
    if(canvas.width!==Math.round(w*ratio)) canvas.width=Math.round(w*ratio);
    if(canvas.height!==Math.round(h*ratio)) canvas.height=Math.round(h*ratio);
    const c=canvas.getContext("2d",{alpha:false,willReadFrequently:true});
    c.setTransform(ratio,0,0,ratio,0,0);
    this.background.draw(c,this,ratio,this.moving);
    const globe=this.globe;
    c.save();
    if(globe) {
      c.beginPath();c.arc(w/2,h/2,this.radius,0,Math.PI*2);c.clip();
    }
    if(this.bounds) {
      c.save();c.beginPath();this.trace(c,this.bounds);
      c.setLineDash(this.suggestedBounds?[3,6]:[8,5]);c.strokeStyle=this.suggestedBounds?"#ffc36299":"#ffc362";c.lineWidth=1.7;c.stroke();c.restore();
    }
    const locate=(p:Point)=>{
      const {x,y}=this.project(p),[a,b,d,e]=this.tangent(p);
      c.save();c.transform(a,b,d,e,x,y);
    };
    const side=(s:IniSection)=>affiliation(s,player,enemy);
    const color=(s:IniSection)=>this.sideColors.get(unitPattern.exec(s.name)?.[1].toLowerCase())??symbolColor(s,side(s));
    const units=new Map<string,Mark>();
    const paths=new Map<IniSection,Mark[]>();
    for(const m of points) {
      if(m.poi)continue;
      if(m.unit)units.set(m.section.name.toLowerCase(),m);
      if(!paths.has(m.section)) paths.set(m.section,[]);
      paths.get(m.section).push(m);
    }
    for(const [s,group] of paths) {
      const tint=color(s),active=s.name===selected;
      c.strokeStyle=tint+(active?"ee":"80");c.fillStyle=tint+"12";c.lineWidth=active?2:1;
      c.setLineDash(active?[]:[5,4]);
      const poly=(vertices:Point[],closed=false)=>{
        c.beginPath();
        this.trace(c,vertices,closed);
        if(closed)c.fill();
        c.stroke();
      };
      for(const key of new Set(group.filter(m=>m.index!==undefined).map(m=>m.key))) {
        c.save();
        const route=group.filter(m=>m.unit||m.key===key);
        if(/^Action_UnitWaypoints$/i.test(key)){
          c.strokeStyle=active?"#ffda88":"#ffc362";
          c.setLineDash([2,5]);
          for(const id of get(s,"Action_Units")?.split(",")??[]){
            const unit=units.get(id.trim().toLowerCase());
            if(unit)poly([unit,route[0]]);
          }
          c.setLineDash([7,3]);
        }
        poly(route);
        c.restore();
      }
      const corners=group.filter(m=>/^GeoPoint\d+$/i.test(m.key));
      const kind=symbolKind(s)||get(s,"Shape")?.toLowerCase();
      if(kind==="line"||kind==="polygon") {
        const path=corners.sort((a,b)=>Number(a.key.slice(8))-Number(b.key.slice(8)));
        if(kind==="polygon"){poly(path,true);continue;}
        const curve=position(get(s,"CurvePoint1"));
        const line=path.map(p=>this.project(p));
        if(line.some(p=>p.hidden)||line.some((p,i)=>i&&Math.abs(p.x-line[i-1].x)>w)) {
          c.strokeStyle=symbolColor(s,side(s),true);
          poly(path);
        } else drawLine(c,s,line,symbolColor(s,side(s),true),curve&&this.project(curve));
        continue;
      }
      if(corners.length&&!kind) poly(corners,corners.length>=3);
      for(const m of group) {
        if(active && areas && m.unit && get(s,"RandomSpawnRange")) {
          const raw=get(s,"RandomSpawnCenter");
          const center=raw?position(raw,origin,true):m;
          if(center&&!this.project(center).hidden) {
            locate(center);c.setLineDash([5,4]);c.strokeStyle="#ffcf72";
            for(const radius of get(s,"RandomSpawnRange").split(",").map(Number)) {
              if(!Number.isFinite(radius)||radius<=0)continue;
              c.beginPath();c.arc(0,0,radius*zoom,0,Math.PI*2);c.stroke();
            }
            c.restore();
          }
        }
        if(m.index!==undefined || m.unit || this.project(m).hidden) continue;
        if(kind) {
          if(["circle","rectangle","oval"].includes(kind)) {
            locate(m);drawRegion(c,s,kind,zoom,side(s));c.restore();
          }
          continue;
        }
        if(/^center$/i.test(m.key)&&get(s,"AreaPoints")) {
          const offsets=get(s,"AreaPoints").split("|").map(v=>position(v)).filter(Boolean);
          poly(offsets.map(p=>({lat:p.lat+m.lat,lon:p.lon+m.lon})),true);
        }
        const radiusKey=/_PositionNM$/i.test(m.key)?m.key.replace(/PositionNM$/i,"AreaRadiusNM"):"RadiusNm";
        const radius=Number(get(s,radiusKey)||get(s,"RecoveryRadiusNm"));
        locate(m);c.rotate((Number(get(s,"Bearing"))||0)*Math.PI/180);c.beginPath();
        const width=Number(get(s,"WidthNm"))*zoom,height=Number(get(s,"HeightNm"))*zoom;
        if(radius>0 && Number.isFinite(radius)) c.arc(0,0,radius*zoom,0,Math.PI*2);
        else if(width>0&&height>0) c.rect(-width/2,-height/2,width,height);
        c.fill();c.stroke();c.restore();
      }
    }
    c.restore();
    const exit=points.find(m=>m.key==="EgressPointLocation");
    if(exit) {
      const port=points.find(m=>m.section===exit.section&&m.key==="Location");
      if(port) {
        const a=this.project(port),b=this.project(exit);
        if(!a.hidden&&!b.hidden) {
          c.save();c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);
          c.setLineDash([5,4]);c.strokeStyle="#ffcf79";c.lineWidth=2;c.stroke();c.restore();
        }
      }
    }
    this.labels=[];
    const priority=(m:Mark)=>m.layer?-1:Number(m.section.name===selected)*4+Number(!!m.unit)*2+Number(m.index===undefined);
    const ordered:Mark[]=[],occupied:number[][]=[];
    // At world scale a whole formation may occupy one pixel. Keep the selected
    // unit on top and use the same visible set for picking and drawing.
    for(const m of points.slice().sort((a,b)=>priority(b)-priority(a))) {
      const {x,y,hidden}=this.project(m);
      if(hidden||x< -20||x>w+20||y< -20||y>h+20)continue;
      if((globe||m.layer)&&occupied.some(([l,,t])=>Math.abs(x-l-9)<18&&Math.abs(y-t-9)<18))continue;
      ordered.push(m);occupied.push([x-9,x+9,y-9,y+9]);
    }
    this.drawn=ordered;
    const named=new Set<IniSection>();
    for(const m of ordered) {
      const {x,y}=this.project(m),active=!m.layer&&m.section.name===selected;
      if(!m.label || named.has(m.section)&&m!==exit || (!labels&&!active) || x<0 || x>w || y<0 || y>h) continue;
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
        const ink=active?"#ffffff":m.poi?"#c6d9df":color(m.section);
        if(offset) {
          c.beginPath();c.moveTo(x,y);c.lineTo(Math.max(l,Math.min(x,l+size)),t+height/2);
          c.strokeStyle=ink+"a0";c.lineWidth=1;c.stroke();
        }
        c.fillStyle="#071421db";c.fillRect(l,t,size,height);
        c.fillStyle=ink;c.fillText(m.label,l+5,t+font+2);
        break;
      }
    }
    for(const m of ordered.slice().reverse()) {
      const {x,y}=this.project(m),active=!m.layer&&m.section.name===selected;
      c.save();c.translate(x,y);c.lineWidth=1.5;
      if(m===exit) {
        c.rotate(Math.PI/4);c.fillStyle="#112638";c.strokeStyle="#ffcf79";c.lineWidth=2;
        c.fillRect(-6,-6,12,12);c.strokeRect(-6,-6,12,12);c.restore();continue;
      }
      if(active&&m.index===undefined) {c.strokeStyle="#fff";c.beginPath();c.arc(0,0,13,0,Math.PI*2);c.stroke();}
      if(m.poi){drawPoi(c,m.poi,active);c.restore();continue;}
      const ink=/^Action_UnitWaypoints$/i.test(m.key)?"#ffc362":color(m.section),kind=symbolKind(m.section);
      c.setLineDash([]);c.strokeStyle="#091724";c.fillStyle=ink;
      if(m.order)drawOrder(c,m.order,ink,active);
      else if(m.unit||kind==="uniticon") {
        const heading=m.heading??Number(get(m.section,"Heading"));
        const bearing=m.unit&&Number.isFinite(heading)?this.bearing(m,heading):undefined;
        this.icons.marker(c,iconKey(m.section,side(m.section),classification?.(m.section)),ink,m.unit?21:25,bearing);
      } else if(kind==="threatarrow")drawArrow(c,String(this.bearing(m,Number(get(m.section,"Bearing"))||0)),ink);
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
    const left=78; // Keep the measure tools fixed beside the scale.
    if(globe) {
      c.fillStyle="#9bbaca";c.fillText("Globe",left,h-19);
      return;
    }
    const nm=10**Math.floor(Math.log10(120/zoom)),length=nm*zoom;
    c.fillStyle="#c1d2da";c.fillRect(left,h-15,length,2);c.fillText(format(nm)+" nm",left,h-21);
  }
}
