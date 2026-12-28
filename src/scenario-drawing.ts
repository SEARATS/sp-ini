// Inspired by null's spawn circles and playable-area tool. Traffic is generated
// from editor-only paths, never by deleting or repurposing mission sections.
import {createItem,find,format,geo,get,wrap,type Point,type Scenario,type Change} from "./scenario";
import {circle,destination,earth,heading,measure,rad,type Spawn} from "./scenario-placement";

export const trafficKinds=["Trade route","Air corridor","Fishing area","Port anchorage","Biological area","Aircraft area","Spawn circle"];
export function trafficShape(kind:string){
  if(kind==="Trade route"||kind==="Air corridor")return "route";
  return kind==="Spawn circle"?"circle":"area";
}
export type SpawnOptions={course:number;endCourse:number;topSpeed:number;topHeight:number;chance:number;
  repeats:boolean;randomVariant:boolean;fuel:boolean;movement:"Wander"|"Random turns"|"Hold course"};
export type Traffic={spawn?:SpawnOptions;kind:string;points:Point[];count:number;types:string[];seed:number;spread:number;altitude:number;speed:number;unitKind:string;wander?:boolean;
  direction?:"Both"|"Forward"|"Reverse";reverse?:Point[];fromStart?:boolean};

function lane(points:Point[],offset:number){
  if(points.length<2||points.slice(1).some((p,i)=>measure(p,points[i]).range<.001))throw Error("Separate adjacent route points.");
  if(!offset)return points;
  // A vessel keeps the same signed cross-track offset through bends. Bisect
  // incoming and outgoing bearings to avoid doubling the spread at a corner.
  return points.map((p,i)=>{
    const incoming=i?measure(p,points[i-1]).bearing+180:undefined;
    const outgoing=i+1<points.length?measure(p,points[i+1]).bearing:undefined;
    const bearing=incoming===undefined?outgoing:outgoing===undefined?incoming:incoming+wrap(outgoing-incoming)/2;
    return destination(p,offset,bearing+90);
  });
}
export function generateTraffic(o:Traffic):Spawn[] {
  const {kind,points,count,types,altitude,spread}=o;
  const shape=trafficShape(kind),line=shape==="route",disk=shape==="circle";
  if(!types.length)throw Error("Choose at least one unit type.");
  if(!Number.isInteger(count)||count<1||count>500)throw Error("Choose 1–500 units.");
  if(points.length<(line?2:disk?1:3))throw Error(line?"Draw at least two points.":disk?"Choose a center.":"Draw at least three corners.");
  let state=o.seed>>>0;
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
  const start=points[0];
  const polygon=points.map(p=>{const {range,bearing}=measure(start,p);return {x:range*Math.sin(bearing*rad),y:range*Math.cos(bearing*rad)};});
  const xs=polygon.map(p=>p.x),ys=polygon.map(p=>p.y);
  const low=Math.min(...xs),left=Math.min(...ys),w=Math.max(...xs)-low,h=Math.max(...ys)-left;
  let clearance=0;
  function sample() {
    if(disk)return destination(start,Math.sqrt(random())*spread,random()*360);
    for(let attempt=0;attempt<1000;attempt++) {
      const x=low+random()*w,y=left+random()*h;
      let inside=false;
      for(let i=0;i<polygon.length;i++){
        const a=polygon[i],b=polygon[(i+1)%polygon.length];
        if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside;
      }
      if(!inside)continue;
      if(kind==="Fishing area"){
        // Short local fishing circuits, even in a large concave patrol zone.
        clearance=3;
        for(let i=0;i<polygon.length;i++){
          const a=polygon[i],b=polygon[(i+1)%polygon.length],u=b.x-a.x,v=b.y-a.y;
          const t=Math.max(0,Math.min(1,((x-a.x)*u+(y-a.y)*v)/(u*u+v*v||1)));
          clearance=Math.min(clearance,Math.hypot(x-a.x-t*u,y-a.y-t*v)*.7);
        }
      }
      return destination(start,Math.hypot(x,y),Math.atan2(x,y)/rad);
    }
    throw Error("Draw a larger, non-crossing area.");
  }
  const spec=disk&&o.spawn;
  const air=/Aircraft|Helicopter/.test(o.unitKind);
  const choices=types.slice();
  if(spec){
    if(!spec.repeats&&count>new Set(types).size)throw Error("Choose more types or allow repeats.");
    if(![spec.course,spec.endCourse,spec.topSpeed,spec.topHeight,spec.chance].every(Number.isFinite)||
      spec.course<0||spec.course>360||spec.endCourse<0||spec.endCourse>360||spec.chance<0||spec.chance>100||
      !Number.isInteger(spec.topSpeed)||spec.topSpeed<o.speed||spec.topSpeed>5||o.speed<(air?2:-1)||spec.topHeight<altitude||
      spec.topHeight>70000||altitude< -35000||o.unitKind==="Submarine"&&spec.topHeight>0||
      !["Wander","Random turns","Hold course"].includes(spec.movement))throw Error("Check speed, course, height and spawn limits.");
  }
  const offset=random();
  const both=!o.direction||o.direction==="Both";
  const units:Spawn[]=Array.from({length:count},(_,i)=>{
    let loop=true;
    const j=Math.floor(random()*choices.length);
    const type=spec&&!spec.repeats?choices.splice(j,1)[0]:choices[j];
    const height=spec?Math.round(altitude+random()*(spec.topHeight-altitude)):altitude;
    let point:Point,path:Point[]=[];
    if(line) {
      const back=o.direction==="Reverse"||both&&i%2===1;
      const pathPoints=back?(o.reverse??[...points].reverse()):points;
      const track=lane(pathPoints,(2*random()-1)*spread);
      // Separate inbound and outbound lanes have different exits. Joining
      // them would invent a U-turn across the traffic separation scheme.
      loop=both&&!o.reverse;
      const legs=track.slice(1).map((p,j)=>measure(track[j],p));
      const size=both?(back?Math.floor(count/2):Math.ceil(count/2)):count;
      const rank=both?Math.floor(i/2):i;
      let distance=o.fromStart&&count===1?0:((offset+(rank+.45*random())/size)%1)*legs.reduce((a,b)=>a+b.range,0),leg=0;
      while(leg<legs.length-1&&distance>=legs[leg].range)distance-=legs[leg++].range;
      point=destination(track[leg],distance,legs[leg].bearing);
      path=track.slice(leg+1);
      if(loop)path.push(...track.slice(0,-1).reverse(),...track.slice(1,leg+1));
    } else {
      point=sample();
      if(kind==="Fishing area"&&o.wander!==false){
        const bearing=random()*360;
        path=Array.from({length:4},(_,k)=>destination(point,clearance*(.5+.5*random()),bearing+k*90));
      }else if(spec?spec.movement==="Wander":kind!=="Port anchorage"&&o.wander!==false)path=Array.from({length:4},sample);
    }
    const fields:Record<string,string>={Heading:format(path.length?measure(point,path[0]).bearing:random()*360),
      Telegraph:kind==="Port anchorage"?"0":String(o.speed)};
    if(spec){
      const span=spec.endCourse-spec.course;
      const bearing=heading(spec.course+random()*(span<0?span+360:span));
      if(path.length)path[0]=destination(point,Math.min(spread*.4,Math.max(0,spread-measure(start,point).range))*.9,bearing);
      fields.Heading=format(bearing);
      fields.Telegraph=String(o.speed+Math.floor(random()*(spec.topSpeed-o.speed+1)));
      if(spec.chance<100)fields.SpawnChance=format(spec.chance/100);
      if(air&&spec.fuel)fields.UnlimitedFuel="True";
      if(spec.movement==="Random turns")fields.Waypoints="RandomTurns,4,-45/45,"+format(Math.max(.5,spread/3))+"/"+format(Math.max(1,spread))+",current";
    }
    if(path.length)fields.Waypoints=path.map(p=>"geo,"+geo(p)+","+height).concat(loop?["Loop"]:[]).join("|");
    return {type,kind:o.unitKind,point,height:String(height),fields,reference:spec&&spec.randomVariant?"Random":undefined};
  });
  return units;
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
