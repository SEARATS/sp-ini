import type {IniSection} from "./ini";
import {get,position,unitPattern} from "./scenario";

export const symbolKinds=["UnitIcon","ThreatArrow","Label","Circle","Rectangle","Oval","Line","Polygon","Marker"];
export const domains=["Surface","Submarine","Air","Helicopter","Land","SAM","AAA","Installation","Airbase","MobileUnit","Radar"];
export const iconSides=["Friendly","Hostile","Neutral","Unknown"];
const colors={red:"#ff827b",blue:"#69c4ff",green:"#7cdeb0",white:"#f4f6fa",yellow:"#ffd15f",orange:"#ffab61"};
const sides={friendly:colors.blue,enemy:colors.red,neutral:colors.green,unknown:"#efbe73"};
type Side=keyof typeof sides;
export const symbolColors=["Default",...Object.keys(colors).map(c=>c[0].toUpperCase()+c.slice(1))];
export const iconKeys=["friendly","enemy","neutral","unknown"].flatMap(side=>["air","surface","sub"].map(domain=>side+"_"+domain)).concat("helo","structure");

export function symbolKind(s:IniSection) {
  const kind=get(s,"Kind")?.toLowerCase();
  return kind&&symbolKinds.some(k=>kind===k.toLowerCase())?kind:undefined;
}
export function affiliation(s:IniSection,player:string,enemy:string):Side {
  return sideFor(unitPattern.exec(s.name)?.[1]||get(s,"Side")||get(s,"Taskforce"),player,enemy);
}
function sideFor(name:string,player:string,enemy:string):Side {
  const side=name?.toLowerCase();
  if(!side)return "unknown";
  if(side==="friendly"||side===player?.toLowerCase())return "friendly";
  if(side==="hostile"||side==="enemy"||side===enemy?.toLowerCase())return "enemy";
  return side==="unknown"?"unknown":"neutral";
}
export function symbolColor(s:IniSection,side:Side,border=false):string {
  const key=(border&&get(s,"BorderColor"))||get(s,"Color");
  return colors[key?.toLowerCase()]||(/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(key)?key:sides[side]);
}
export function iconKey(s:IniSection,side:Side,classification?:string) {
  return domainKey(unitPattern.exec(s.name)?.[2]||get(s,"Domain")||"surface",side,classification,get(s,"Type"));
}
export function placementIcon(mission:IniSection,taskforce:string,kind:string,classification?:string,type?:string){
  const side=sideFor(taskforce,get(mission,"PlayerTaskforce"),get(mission,"EnemyTaskforce"));
  return {key:domainKey(kind,side,classification,type),ink:sides[side]};
}
// A tracking radar alone doesn't identify a launcher in the group.
export function airDefenceSystem(type:string){
  const sa=type.match(/_(?:sam_site_)?sa-?(\d+)(?:_|$)/i);
  if(sa&&/sam_site_|_launcher|_tel|_sa-?\d+$/i.test(type))return "SA-"+sa[1];
  if(/_mim-23_launcher/i.test(type))return "HAWK";
  if(/_rapier_launcher/i.test(type))return "Rapier";
  if(/_sam_roland_launcher/i.test(type))return "Roland";
  if(/_sam_site_nike_hercules/i.test(type))return "Nike Hercules";
  if(/_sam_type81/i.test(type))return "Type 81";
  if(/_sam_skyguard$/i.test(type))return "Skyguard";
}
function domainKey(kind:string,side:Side,classification?:string,type?:string){
  let domain=kind.toLowerCase();
  if(domain==="vessel")domain=/submarine/i.test(classification)?"submarine":"surface";
  if(domain==="aircraft")domain="air";
  if(domain==="submarine"||domain==="subsurface")domain="sub";
  if(domain==="helicopter")return "helo";
  if(["land","installation","landunit"].includes(domain)){
    const role=(type??"")+" "+(classification??"");
    if(/radar|_flaplid|_straightflush|_squarepair|_longtruck|_pathand/i.test(role))return "radar";
    if(airDefenceSystem(type??"")||/_sam_|\bSAM\b/i.test(role))return "sam";
    if(/_aaa_|_zsu|bofors|\bAAA\b|anti.aircraft gun/i.test(role))return "aaa";
    if(/airfield|airbase|airport/i.test(role))return "airbase";
    return "structure";
  }
  return ["surface","air","sub"].includes(domain)?side+"_"+domain:domain;
}
export function duplicateAnchor(s:IniSection) {
  if(!["line","threatarrow"].includes(symbolKind(s)))return false;
  const a=position(get(s,"GeoPoint")||""),b=position(get(s,"GeoPoint1")||"");
  return !!a&&!!b&&a.lat===b.lat&&a.lon===b.lon;
}

type Context=CanvasRenderingContext2D;
type XY={x:number;y:number};
const radians=(degrees:string)=>(Number.isFinite(+degrees)?+degrees:0)*Math.PI/180;
function number(s:IniSection,key:string,fallback:number,min:number,max:number) {
  const n=Number(get(s,key));
  return Number.isFinite(n)?Math.max(min,Math.min(n,max)):fallback;
}

// Keep the game's single-color masks in memory. Only tint the small icon once per color.
export class TacticalIcons {
  private images=new Map<string,HTMLImageElement>();
  private tinted=new Map<string,HTMLCanvasElement>();
  private revision=0;
  async load(source:Record<string,string>) {
    const revision=++this.revision;
    const images=new Map<string,HTMLImageElement>();
    await Promise.all(iconKeys.map(async key=>{
      if(!source[key])return;
      const image=new Image();
      image.src="data:image/png;base64,"+source[key];
      try { await image.decode();images.set(key,image); } catch { /* Use the vector fallback. */ }
    }));
    if(revision===this.revision) {this.images=images;this.tinted.clear();}
  }
  marker(c:Context,key:string,ink:string,size:number,bearing?:number){
    if(Number.isFinite(bearing)){
      c.save();c.rotate(bearing*Math.PI/180);
      c.strokeStyle=ink;c.lineWidth=1.5;c.beginPath();c.moveTo(0,-9);c.lineTo(0,-19);c.stroke();c.restore();
    }
    c.fillStyle="#091724dc";c.beginPath();c.arc(0,0,10,0,Math.PI*2);c.fill();
    this.draw(c,key,ink,size);
  }
  draw(c:Context,key:string,ink:string,size:number) {
    const image=this.images.get(key);
    c.save();
    c.shadowColor="#06131f";c.shadowBlur=3;
    if(image) {
      const id=key+ink;
      if(!this.tinted.has(id)) {
        const canvas=document.createElement("canvas");
        canvas.width=canvas.height=64;
        const g=canvas.getContext("2d");
        g.drawImage(image,0,0,64,64);
        g.globalCompositeOperation="source-in";
        g.fillStyle=ink;g.fillRect(0,0,64,64);
        this.tinted.set(id,canvas);
      }
      c.drawImage(this.tinted.get(id),-size/2,-size/2,size,size);
    } else {
      c.scale(size/22,size/22);c.lineWidth=2;c.lineJoin="round";c.lineCap="round";
      c.strokeStyle=c.fillStyle=ink;
      const [side,domain]=key.split("_");
      c.beginPath();
      if(domain) {
        const top=domain!=="sub",bottom=domain!=="air";
        if(side==="friendly")c.arc(0,0,8,top?Math.PI:0,top?Math.PI*2+(bottom?Math.PI:0):Math.PI);
        else {
          const diamond=side==="enemy";
          c.moveTo(-8,0);
          for(const sign of [-1,1]) {
            if(sign===-1?!top:!bottom)continue;
            c.moveTo(-8,0);
            if(diamond)c.lineTo(0,sign*8);
            else {c.lineTo(-8,sign*8);c.lineTo(8,sign*8);}
            c.lineTo(8,0);
          }
        }
        c.stroke();c.fillRect(-1.5,-1.5,3,3);
      } else {
        const glyphs:Record<string,string>={
          structure:"M-6 -6L6 6M-6 6L6 -6",helo:"M-8 4V-2Q0 -12 8 -2V4M-6 -4H6M0 -8V4",
          sam:"M-8 6H8M-5 3L6 -8M1 -8H6V-3",aaa:"M-7 6H7M0 6V-2M-5 1L0 -6L5 1",
          radar:"M0 7V1M-5 7H5M-4 -4Q0 -8 4 -4M-8 -6Q0 -14 8 -6",
          airbase:"M0 -8V8M-8 1L0 -3L8 1M-3 8L0 6L3 8",mobileunit:"M-8 -5H8V4H-8ZM-5 7H-3M3 7H5",
          biologic:"M0 6Q0 -4 -8 -5Q-4 0 0 1Q4 0 8 -5Q0 -4 0 6"
        };
        c.stroke(new Path2D(glyphs[key]||glyphs.structure));
        if(key==="radar")c.fillRect(-1.5,-2,3,3);
      }
    }
    c.restore();
  }
}

export function drawArrow(c:Context,bearing:string,ink:string) {
  c.save();c.rotate(radians(bearing));
  c.lineWidth=1.5;c.strokeStyle="#091724";c.fillStyle=ink;
  const arrow=new Path2D("M0 -16 L10 -2 H4 V12 H-4 V-2 H-10 Z");
  c.fill(arrow);c.stroke(arrow);c.restore();
}

function lineDash(s:IniSection) {
  const style=get(s,"LineStyle");
  return /^dotted$/i.test(style)?[1.5,3]:/^dashed$/i.test(style)?[6,4]:[];
}

export function drawLine(c:Context,s:IniSection,points:XY[],ink:string,curve?:XY) {
  if(points.length<2)return;
  c.save();c.strokeStyle=c.fillStyle=ink;c.lineWidth=number(s,"BorderWidth",2,.5,10);
  c.setLineDash(lineDash(s));
  c.beginPath();c.moveTo(points[0].x,points[0].y);
  if(curve&&points.length===2)c.quadraticCurveTo(curve.x,curve.y,points[1].x,points[1].y);
  else for(const p of points.slice(1))c.lineTo(p.x,p.y);
  c.stroke();
  const head=(end:XY,from:XY)=>{
    c.save();c.translate(end.x,end.y);c.rotate(Math.atan2(end.y-from.y,end.x-from.x));
    c.fill(new Path2D("M0 0L-12 -5L-9 0L-12 5Z"));c.restore();
  };
  if(/^true$/i.test(get(s,"StartArrowHead")))head(points[0],curve??points[1]);
  if(/^true$/i.test(get(s,"EndArrowHead")))head(points.at(-1),curve??points.at(-2));
  c.restore();
}

export function drawRegion(c:Context,s:IniSection,kind:string,zoom:number,side:Side) {
  const length=(key:string)=>number(s,key,0,0,22000)*zoom;
  const width=length("WidthNm"),height=length("HeightNm");
  c.save();c.rotate(radians(get(s,"Bearing")));c.beginPath();
  if(kind==="oval")c.ellipse(0,0,length("RadiusXNm"),length("RadiusZNm"),0,0,Math.PI*2);
  if(kind==="circle")c.arc(0,0,length("RadiusNm"),0,Math.PI*2);
  if(kind==="rectangle")c.rect(-width/2,-height/2,width,height);
  const fill=symbolColor(s,side),style=get(s,"FillStyle")?.toLowerCase();
  c.globalAlpha=number(s,"FillOpacity",.16,0,1);
  c.fillStyle=fill;
  if(style==="radialgradient") {
    const r=Math.max(width/2,height/2,length("RadiusNm"),length("RadiusXNm"),length("RadiusZNm"),1);
    const gradient=c.createRadialGradient(0,0,0,0,0,r);
    gradient.addColorStop(0,fill);gradient.addColorStop(1,"transparent");c.fillStyle=gradient;
  }
  if(["plus","pluspattern","grid","cross","xpattern","hatchleft","hatchright"].includes(style)||style?.startsWith("crosshatch")) {
    const tile=document.createElement("canvas");tile.width=tile.height=12;
    const g=tile.getContext("2d");g.strokeStyle=fill;g.lineWidth=1.5;
    g.beginPath();
    if(style==="grid") {g.moveTo(0,6);g.lineTo(12,6);g.moveTo(6,0);g.lineTo(6,12);}
    else if(style==="xpattern"||style==="cross") {g.moveTo(3,3);g.lineTo(9,9);g.moveTo(3,9);g.lineTo(9,3);}
    else if(style==="pluspattern"||style==="plus") {g.moveTo(3,6);g.lineTo(9,6);g.moveTo(6,3);g.lineTo(6,9);}
    else {
      if(style!=="crosshatchleft"&&style!=="hatchleft"){g.moveTo(0,12);g.lineTo(12,0);}
      if(style!=="crosshatchright"&&style!=="hatchright"){g.moveTo(0,0);g.lineTo(12,12);}
    }
    g.stroke();c.fillStyle=c.createPattern(tile,"repeat");
  }
  if(style!=="none")c.fill();
  c.globalAlpha=number(s,"BorderOpacity",.75,0,1);
  c.strokeStyle=symbolColor(s,side,true);c.lineWidth=number(s,"BorderWidth",1.5,.5,10);
  c.setLineDash(lineDash(s));c.stroke();c.restore();
}
