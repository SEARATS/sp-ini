// Inspired by null's spawn circles and playable-area tool. Traffic is generated
// from editor-only paths, never by deleting or repurposing mission sections.
import {createItem,find,format,geo,get,wrap,type Point,type Scenario,type Change} from "./scenario";
import {circle,destination,earth,heading,measure,rad,type Spawn} from "./scenario-placement";

export const trafficKinds=["Trade route","Air corridor","Fishing area","Port anchorage","Biological area","Aircraft area","Spawn circle"];
export type Traffic={kind:string;points:Point[];count:number;types:string[];seed:number;spread:number;altitude:number;speed:number;unitKind:string;wander?:boolean};
export function generateTraffic(o:Traffic):Spawn[] {
  const {kind,points,count,types,altitude,spread}=o;
  const line=kind===trafficKinds[0]||kind===trafficKinds[1],disk=kind==="Spawn circle";
  if(!types.length)throw Error("Choose at least one unit type.");
  if(!Number.isInteger(count)||count<1||count>500)throw Error("Choose 1–500 units.");
  if(points.length<(line?2:disk?1:3))throw Error(line?"Draw at least two points.":disk?"Choose a center.":"Draw at least three corners.");
  let state=o.seed>>>0;
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
  const start=points[0];
  const polygon=points.map(p=>{const {range,bearing}=measure(start,p);return {x:range*Math.sin(bearing*rad),y:range*Math.cos(bearing*rad)};});
  const xs=polygon.map(p=>p.x),ys=polygon.map(p=>p.y);
  const low=Math.min(...xs),left=Math.min(...ys),w=Math.max(...xs)-low,h=Math.max(...ys)-left;
  function sample() {
    if(disk)return destination(start,Math.sqrt(random())*spread,random()*360);
    for(let attempt=0;attempt<1000;attempt++) {
      const x=low+random()*w,y=left+random()*h;
      let inside=false;
      for(let i=0;i<polygon.length;i++){
        const a=polygon[i],b=polygon[(i+1)%polygon.length];
        if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside;
      }
      if(inside)return destination(start,Math.hypot(x,y),Math.atan2(x,y)/rad);
    }
    throw Error("Draw a larger, non-crossing area.");
  }
  const offset=random();
  if(line&&points.slice(1).some((p,i)=>measure(p,points[i]).range<.001))throw Error("Separate adjacent route points.");
  return Array.from({length:count},(_,i)=>{
    const type=types[Math.floor(random()*types.length)];
    let point:Point,path:Point[]=[];
    if(line) {
      const shift=spread*Math.sqrt(random()),angle=random()*360;
      const track=points.map(p=>destination(p,shift,angle));
      const loop=[...track,...track.slice(1,-1).reverse()];
      const legs=loop.map((p,j)=>measure(p,loop[(j+1)%loop.length]));
      let distance=((offset+(i+.45*random())/count)%1)*legs.reduce((a,b)=>a+b.range,0),leg=0;
      while(leg<legs.length-1&&distance>=legs[leg].range)distance-=legs[leg++].range;
      point=destination(loop[leg],distance,legs[leg].bearing);
      path=loop.slice(leg+1).concat(loop.slice(0,leg+1));
    } else {
      point=sample();
      if(kind!=="Port anchorage"&&o.wander!==false)path=Array.from({length:4},sample);
    }
    const fields:Record<string,string>={Heading:format(path.length?measure(point,path[0]).bearing:random()*360),
      Telegraph:kind==="Port anchorage"?"0":String(o.speed)};
    if(path.length)fields.Waypoints=path.map(p=>"geo,"+geo(p)+","+altitude).concat("Loop").join("|");
    return {type,kind:o.unitKind,point,height:String(altitude),fields};
  });
}

export function playable(center:Point,edge:number,rotation:number,margin:number) {
  if(Math.abs(center.lat)>89||edge<1||edge>5000||margin<0||margin>500||![center.lat,center.lon,edge,rotation,margin].every(Number.isFinite))
    throw Error("Use an edge of 1–5000 NM, a margin of 0–500 NM and a center within 89° of the equator.");
  const pole=destination(center,earth*Math.PI/4,rotation),control=destination(center,edge/2,rotation);
  const p1=45-edge/180,p2=45+edge/180;
  const t=(v:number)=>Math.tan(Math.PI/4+v*rad/2);
  const n=Math.log(Math.cos(p1*rad)/Math.cos(p2*rad))/Math.log(t(p2)/t(p1));
  const rho=(v:number)=>Math.cos(p1*rad)/n*(t(p1)/t(v))**n;
  const values={MapCenterLatitude:center.lat,MapCenterLongitude:wrap(center.lon),LambertParallel1:p1,LambertParallel2:p2,
    LambertAxisLatitude:pole.lat,LambertAxisLongitude:pole.lon,LambertControlPointLatitude:control.lat,LambertControlPointLongitude:control.lon,
    LambertExtent:rho(45)-rho(45+edge/(2*earth*rad))+margin/earth,LambertMarginNm:margin};
  return Object.entries(values).map(([key,v])=>({section:"Environment",key,value:String(+v.toPrecision(15))}));
}
export function fitPlayArea(points:Point[],rotation:number) {
  if(!points.length)throw Error("No positions to fit.");
  const lon=points[0].lon;
  const mid=(ns:number[])=>(Math.min(...ns)+Math.max(...ns))/2;
  const center={lon:wrap(lon+mid(points.map(p=>wrap(p.lon-lon)))),lat:mid(points.map(p=>p.lat))};
  let half=0;
  for(const p of points){
    const {range,bearing}=measure(center,p),a=rad*(bearing-rotation);
    half=Math.max(half,range*Math.abs(Math.cos(a)),range*Math.abs(Math.sin(a)));
  }
  return {edge:Math.ceil(half*2.05+2),center};
}
export function graphic(doc:Scenario,kind:string,points:Point[],name:string,side:string,color:string) {
  if(points.length<(kind==="Label"?1:kind==="Polygon"?3:2))throw Error("Choose more points on the chart.");
  const center=points[0];
  const {changes,section}=createItem(doc,"Symbol",side,name,center);
  changes.find(c=>c.key==="Kind").value=kind;
  const set=(key:string,value:string)=>changes.push({section,key,value});
  set("Color",color);
  if(kind==="Circle")set("RadiusNm",format(measure(center,points[1]).range));
  else if(kind!=="Label") {
    if(kind==="ThreatArrow"){
      set("Bearing",format(measure(center,points[1]).bearing));
      points=[center];
    }
    points.forEach((p,i)=>set("GeoPoint"+(i+1),geo(p)));
    set("NumberOfGeoPoints",String(points.length));
  }
  return {changes,section};
}
export function sketch(kind:string,points:Point[],radius=1) {
  if(kind==="Spawn circle"&&points.length)return circle(points[0],radius);
  if(kind==="Circle"&&points.length>1)return circle(points[0],measure(points[0],points[1]).range);
  if(points.length>=3&&/area|anchorage|polygon/i.test(kind))return [...points,points[0]];
  return points;
}
export function previewArea(doc:Scenario,changes:Change[]){
  const env=find(doc,"Environment");
  if(!env)throw Error("Add an Environment section first.");
  if(changes.some(c=>/^MapCenter/.test(c.key)&&Number(c.value)!==Number(get(env,c.key)))&&doc.entries.some(k=>
    /^(RelativePositionIn|RandomSpawnCenter)/i.test(k.name)||(/(Waypoints|PositionNM)$/i.test(k.name)&&/(^|\|)\s*[+-]?\d/.test(k.value))))
    throw Error("This map contains relative positions. Keep the existing center to avoid moving them.");
}
export function offsetPoints(from:Point,to:Point,p:Point) {
  const {range,bearing}=measure(from,p);
  return destination(to,range,heading(bearing));
}
