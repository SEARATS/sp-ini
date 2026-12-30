// Inspired by null's spawn circles and playable-area tool. Traffic is generated
// from editor-only paths, never by deleting or repurposing mission sections.
import {createItem,find,format,geo,get,wrap,mapCenter,oldKey,position,conversions,unitPattern,placement,moved,route,shiftedSpawn,type Point,type Scenario,type Change} from "./scenario";
import {circle,destination,earth,heading,measure,rad,type Spawn} from "./scenario-placement";

export const aisTraffic="NOAA / AIS";
export const trafficKinds=["Trade route",aisTraffic,"Air corridor","Fishing area","Port anchorage","Biological area","Aircraft area","Spawn area"];
export const spawnShapes=["Circle","Custom shape","Square","Oval","Mission bounds"] as const;
export const spawnMovements=["Wander","Random turns","Hold course","Search pattern","Spiral"] as const;
export const defaultSearchLegs=12,maxSearchLegs=128;
export const fishingPatterns=["Loop","Trawl passes","Expanding square","Spiral","Stationary"] as const;
export type FishingWeights=Partial<Record<typeof fishingPatterns[number],number>>;
export const searchMovement=(mode:string)=>mode==="Search pattern"||mode==="Spiral";
export type SpawnShape=typeof spawnShapes[number];
export const centeredShape=(shape:string)=>shape==="Circle"||shape==="Square"||shape==="Oval";
export function trafficShape(kind:string){
  if(kind==="Trade route"||kind==="Air corridor"||kind===aisTraffic)return "route";
  return kind==="Spawn area"||kind==="Spawn circle"?"spawn":"area";
}
export type SpawnOptions={shape?:SpawnShape;placement?:"Random"|"Grid";heightNm?:number;course:number;endCourse:number;topSpeed:number;topHeight:number;chance:number;
  searchLegs?:number;searchSpacingNm?:number;
  repeats:boolean;randomVariant:boolean;fuel:boolean;movement:typeof spawnMovements[number]};
export type Traffic={spawn?:SpawnOptions;fishingWeights?:FishingWeights;kind:string;points:Point[];count:number;types:string[];seed:number;spread:number;altitude:number;speed:number;unitKind:string;wander?:boolean;
  direction?:"Both"|"Forward"|"Reverse";reverse?:Point[];fromStart?:boolean;maxAltitude?:number;loop?:boolean;circular?:boolean};

function lane(points:Point[],offset:number,circular=false){
  if(circular&&points.length>2&&measure(points[0],points.at(-1)).range<.001)points=points.slice(0,-1);
  if(points.length<2||points.slice(1).some((p,i)=>measure(p,points[i]).range<.001))throw Error("Separate adjacent route points.");
  if(!offset)return circular?points.slice():points;
  // A vessel keeps the same signed cross-track offset through bends. Bisect
  // incoming and outgoing bearings to avoid doubling the spread at a corner.
  return points.map((p,i)=>{
    const incoming=i||circular?measure(p,points.at(i-1)).bearing+180:undefined;
    const outgoing=i+1<points.length||circular?measure(p,points[(i+1)%points.length]).bearing:undefined;
    const bearing=incoming===undefined?outgoing:outgoing===undefined?incoming:incoming+wrap(outgoing-incoming)/2;
    return destination(p,offset,bearing+90);
  });
}
function offsetPoint(origin:Point,x:number,y:number){
  return destination(origin,Math.hypot(x,y),Math.atan2(x,y)/rad);
}
export function spawnOutline(shape:SpawnShape,points:Point[],width:number,height:number){
  if(!points.length)return [];
  if(shape==="Circle")return circle(points[0],width);
  if(shape==="Square")return [[-1,-1],[-1,1],[1,1],[1,-1],[-1,-1]].map(([x,y])=>offsetPoint(points[0],x*width/2,y*width/2));
  if(shape==="Oval")return Array.from({length:65},(_,i)=>offsetPoint(points[0],width/2*Math.cos(i*Math.PI/32),height/2*Math.sin(i*Math.PI/32)));
  return points.length>2?[...points,points[0]]:points;
}
const advance=(state:number)=>(Math.imul(state,1664525)+1013904223)>>>0;
// Largest remainders give predictable whole-boat counts even in small groups.
// Shuffle separately so changing the mix leaves hulls and spawn positions alone.
export function fishingMix(weights:FishingWeights,count:number,seed:number){
  const values=fishingPatterns.map(key=>weights[key]??0);
  const total=values.reduce((a,b)=>a+b,0);
  if(!Number.isInteger(count)||count<1||count>500)throw Error("Choose 1–500 fishing boats.");
  if(!total||values.some(v=>!Number.isFinite(v)||v<0||v>10000))throw Error("Set at least one positive fishing weight (0–10000).");
  const shares=values.map(v=>v*count/total),sizes=shares.map(Math.floor);
  const remaining=count-sizes.reduce((a,b)=>a+b,0);
  shares.map((v,i)=>({i,part:v-sizes[i]})).sort((a,b)=>b.part-a.part).slice(0,remaining).forEach(({i})=>sizes[i]++);
  const mix=fishingPatterns.flatMap((name,i)=>Array.from({length:sizes[i]},()=>name));
  for(let i=count-1;i>0;i--){
    seed=advance(seed);
    const j=Math.floor(seed/4294967296*(i+1));
    [mix[i],mix[j]]=[mix[j],mix[i]];
  }
  return {mix,sizes};
}
const turnLimits=(spread:number)=>({legs:4,angle:45,min:Math.max(.5,spread/3),max:Math.max(1,spread)});
// These paths are examples only. Sea Power rolls RandomTurns at mission load.
// Keep the preview RNG separate so showing a track never moves another unit.
export function coursePreview(u:Spawn,mode:SpawnOptions["movement"],spread:number,seed:number){
  const speed=+u.fields.Telegraph;
  if(!speed)return [];
  let course=+u.fields.Heading+(speed<0?180:0),point=u.point;
  if(mode==="Hold course")return [destination(point,10,course)];
  if(mode!=="Random turns")return [];
  const random=()=>(seed=advance(seed))/4294967296;
  const {legs,angle,min,max}=turnLimits(spread);
  return Array.from({length:legs},()=>{
    course+=(2*random()-1)*angle;
    return point=destination(point,min+(max-min)*random(),course);
  });
}

function searchPath(start:Point,bearing:number,spec:Pick<SpawnOptions,"movement"|"searchLegs"|"searchSpacingNm">,radius:number,grid?:{dx:number;dy:number}){
  if(spec.movement==="Spiral")return Array.from({length:24},(_,i)=>destination(start,radius*(i+1)/24,bearing+i*30));
  // Fit the actual rotated legs to the cell, including partial last turns.
  // A circular constraint also protects curved and concave area boundaries.
  const halfX=grid?grid.dx/2:Infinity,halfY=grid?grid.dy/2:Infinity;
  let fit=Infinity;
  let x=0,y=0;
  const offsets=Array.from({length:spec.searchLegs??defaultSearchLegs},(_,i)=>{
    const angle=(bearing+i*90)*rad,length=1+Math.floor(i/2);
    x+=Math.sin(angle)*length;y+=Math.cos(angle)*length;
    fit=Math.min(fit,halfX/Math.abs(x),halfY/Math.abs(y),radius/Math.hypot(x,y));
    return {x,y};
  });
  // Retain the original spacing when checking saved groups for manual edits.
  const spacing=spec.searchSpacingNm??(spec.searchLegs===undefined?radius/(3*Math.SQRT2):fit*.96);
  return offsets.map(p=>offsetPoint(start,p.x*spacing,p.y*spacing));
}

export const waterAttempts=16;
type XY={x:number;y:number};
function inside(polygon:XY[],x:number,y:number){
  let hit=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
    const a=polygon[i],b=polygon[j];
    if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)hit=!hit;
  }
  return hit;
}

// Sample cell centers, clipping the grid to the same outline as the chart.
// A retry uses a finer grid, leaving all successful initial slots untouched.
function gridSites(polygon:XY[],left:number,bottom:number,w:number,h:number,count:number){
  if(!(w>0&&h>0))throw Error("Draw a larger spawn area.");
  let cols=Math.max(1,Math.min(count,Math.round(Math.sqrt(count*w/h))));
  let rows=Math.ceil(count/cols);
  for(let attempt=0;attempt<8;attempt++){
    const dx=w/cols,dy=h/rows,sites:XY[]=[];
    for(let j=0;j<rows;j++){
      const y=bottom+(j+.5)*dy;
      for(let i=0;i<cols;i++){
        const x=left+(i+.5)*dx;
        if(inside(polygon,x,y))sites.push({x,y});
      }
    }
    if(sites.length>=count){
      const initial=Array.from({length:count},(_,i)=>sites[Math.floor((i+.5)*sites.length/count)]);
      return {initial,dx,dy};
    }
    if(cols*rows>count*32)break;
    if(dx>=dy)cols=Math.max(cols+1,Math.ceil(cols*1.25));
    else rows=Math.max(rows+1,Math.ceil(rows*1.25));
  }
  throw Error("Cannot fit the grid. Try a larger area or fewer units.");
}

export function generateTraffic(o:Traffic,retry?:(i:number)=>number,legacyLoops=false):Spawn[] {
  const {kind,points,count,types,altitude,spread}=o;
  const shape=trafficShape(kind),line=shape==="route",spec=shape==="spawn"?o.spawn:undefined;
  const region=spec?.shape??"Circle",centered=shape==="spawn"&&centeredShape(region);
  if(shape==="spawn"&&!spawnShapes.includes(region))throw Error("Choose a spawn shape.");
  if(centered&&(!(spread>0)||region==="Oval"&&!(spec.heightNm>0&&spec.heightNm<=500)))throw Error("Choose positive spawn dimensions.");
  if(!types.length)throw Error("Choose at least one unit type.");
  if(!Number.isInteger(count)||count<1||count>500)throw Error("Choose 1–500 units.");
  if(points.length<(line?2:centered?1:3))throw Error(line?"Draw at least two points.":centered?"Choose a center.":"Draw at least three corners.");
  let state=o.seed>>>0;
  const random=()=>(state=advance(state))/4294967296;
  const start=points[0];
  const circuit=kind==="Fishing area"||(!legacyLoops&&kind==="Biological area");
  const patterns=kind==="Fishing area"&&o.wander!==false&&o.fishingWeights?fishingMix(o.fishingWeights,count,o.seed).mix:undefined;
  const search=searchMovement(spec?.movement),gridded=spec?.placement==="Grid";
  const squareSearch=spec?.movement==="Search pattern"&&spec.searchLegs!==undefined;
  if(squareSearch&&(!Number.isInteger(spec.searchLegs)||spec.searchLegs<1||spec.searchLegs>maxSearchLegs))
    throw Error("Choose 1–"+maxSearchLegs+" search legs.");
  if(spec?.searchSpacingNm!==undefined&&(!Number.isFinite(spec.searchSpacingNm)||spec.searchSpacingNm<=0||spec.searchSpacingNm>500))
    throw Error("Use a positive search spacing up to 500 NM or leave it blank for Auto.");
  const boundary=gridded&&centered?spawnOutline(region,points,spread,spec.heightNm):points;
  const polygon=boundary.map(p=>{const {range,bearing}=measure(start,p);return {x:range*Math.sin(bearing*rad),y:range*Math.cos(bearing*rad)};});
  const xs=polygon.map(p=>p.x),ys=polygon.map(p=>p.y);
  const low=Math.min(...xs),left=Math.min(...ys),w=Math.max(...xs)-low,h=Math.max(...ys)-left;
  const grid=gridded?gridSites(polygon,low,left,w,h,count):undefined;
  // On curved edges a legal grid center can sit almost on the boundary.
  // Reserve half a cell for that unit's track, regardless of movement mode.
  if(grid&&centered&&region!=="Square"){
    const outer=Math.max(...grid.initial.map(p=>Math.hypot(2*p.x/w,2*p.y/h)));
    const scale=1/Math.max(1,outer+Math.min(grid.dx,grid.dy)/Math.min(w,h));
    for(const p of grid.initial){p.x*=scale;p.y*=scale;}
    grid.dx*=scale;grid.dy*=scale;
  }
  let clearance=0;
  let cell:{dx:number;dy:number}|undefined=grid;
  function areaPoint(x:number,y:number){
    if(squareSearch&&region==="Square"){
      // A square cell can use its corners. Limit retries near the outer edge.
      cell={dx:Math.min(grid?.dx??spread,spread-2*Math.abs(x)),dy:Math.min(grid?.dy??spread,spread-2*Math.abs(y))};
      clearance=Infinity;
    }else if(circuit||search){
      // An inscribed circle keeps every leg inside even a concave area.
      clearance=squareSearch?Infinity:grid?Math.min(grid.dx,grid.dy)*.46:legacyLoops?3:12;
      for(let i=0;i<polygon.length;i++){
        const a=polygon[i],b=polygon[(i+1)%polygon.length],u=b.x-a.x,v=b.y-a.y;
        const t=Math.max(0,Math.min(1,((x-a.x)*u+(y-a.y)*v)/(u*u+v*v||1)));
        clearance=Math.min(clearance,Math.hypot(x-a.x-t*u,y-a.y-t*v)*(squareSearch?1:legacyLoops ? .7 : .9));
      }
    }
    return offsetPoint(start,x,y);
  }
  function gridPoint(i:number,attempt:number){
    if(!attempt)return areaPoint(grid.initial[i].x,grid.initial[i].y);
    // Each retry gets a distinct offset within a different cell.
    const cell=grid.initial[(i+Math.ceil(attempt*count/waterAttempts))%count];
    const sub=(attempt*7)%16;
    const x=cell.x+((sub%4)-1.5)*grid.dx/4,y=cell.y+(Math.floor(sub/4)-1.5)*grid.dy/4;
    return inside(polygon,x,y)?areaPoint(x,y):areaPoint(grid.initial[i].x,grid.initial[i].y);
  }
  function sample() {
    if(centered){
      // Leave space around the start for the outer legs of the search.
      const scale=search ? .6 : 1;
      if(search)clearance=.38*(region==="Circle"?spread:Math.min(spread,region==="Oval"?spec.heightNm:spread)/2);
      if(region==="Square"){
        const x=(random()-.5)*spread*scale,y=(random()-.5)*spread*scale;
        return squareSearch?areaPoint(x,y):offsetPoint(start,x,y);
      }
      const r=Math.sqrt(random())*scale,angle=random()*360;
      if(squareSearch)clearance=(1-r)*(region==="Circle"?spread:Math.min(spread,spec.heightNm)/2);
      if(region==="Oval")return offsetPoint(start,r*spread/2*Math.cos(angle*rad),r*spec.heightNm/2*Math.sin(angle*rad));
      return destination(start,r*spread,angle);
    }
    for(let attempt=0;attempt<1000;attempt++) {
      const x=low+random()*w,y=left+random()*h;
      if(inside(polygon,x,y))return areaPoint(x,y);
    }
    throw Error("Draw a larger, non-crossing area.");
  }
  const air=/Aircraft|Helicopter/.test(o.unitKind);
  if(air&&o.maxAltitude!==undefined&&(!Number.isFinite(o.maxAltitude)||altitude<0||o.maxAltitude<altitude||o.maxAltitude>70000))
    throw Error("Set aircraft heights between 0 and 70,000 ft with the minimum first.");
  const choices=types.slice();
  if(spec){
    if(!spec.repeats&&count>new Set(types).size)throw Error("Choose more types or allow repeats.");
    if(![spec.course,spec.endCourse,spec.topSpeed,spec.topHeight,spec.chance].every(Number.isFinite)||
      spec.course<0||spec.course>360||spec.endCourse<0||spec.endCourse>360||spec.chance<0||spec.chance>100||
      !Number.isInteger(spec.topSpeed)||spec.topSpeed<o.speed||spec.topSpeed>5||o.speed<(air?2:-1)||spec.topHeight<altitude||
      spec.topHeight>70000||altitude< -35000||o.unitKind==="Submarine"&&spec.topHeight>0||
      spec.placement!==undefined&&!["Random","Grid"].includes(spec.placement)||
      !spawnMovements.includes(spec.movement))throw Error("Check speed, course, height and spawn limits.");
  }
  const offset=random();
  const both=!o.direction||o.direction==="Both";
  function place(i:number,type:string,height:number,attempt:number):Spawn {
    let loop=true;
    let point:Point,path:Point[]=[];
    if(line) {
      const back=o.direction==="Reverse"||both&&i%2===1;
      const pathPoints=back?(o.reverse??[...points].reverse()):points;
      const lateral=(2*random()-1)*spread;
      const track=lane(pathPoints,lateral,o.circular);
      // Include the closing leg when distributing traffic without altering the authored path.
      if(o.circular)track.push(track[0]);
      // Old recipes inferred looping from direction and return channels.
      loop=o.loop??(both&&!o.reverse);
      const legs=track.slice(1).map((p,j)=>measure(track[j],p));
      const size=both?(back?Math.floor(count/2):Math.ceil(count/2)):count;
      const rank=both?Math.floor(i/2):i;
      // Advance from an imported departure in order. Other ships can retry
      // anywhere on their original outbound or return lane.
      const fraction=o.fromStart&&count===1?attempt/(waterAttempts+1):attempt?random():(offset+(rank+.45*random())/size)%1;
      let distance=fraction*legs.reduce((a,b)=>a+b.range,0),leg=0;
      while(leg<legs.length-1&&distance>=legs[leg].range)distance-=legs[leg++].range;
      point=destination(track[leg],distance,legs[leg].bearing);
      path=track.slice(leg+1);
      if(o.circular){
        path.push(...track.slice(1,leg+1));
        if(!loop&&measure(path.at(-1),point).range>.001)path.push(point);
      }else if(loop){
        if(o.reverse?.length){
          const inbound=lane(back?points:o.reverse,lateral);
          for(const p of [...inbound,...track.slice(0,leg+1)]){
            if(measure(path.at(-1),p).range>.001)path.push(p);
          }
        }else path.push(...track.slice(0,-1).reverse(),...track.slice(1,leg+1));
      }
    } else {
      point=grid?gridPoint(i,attempt):sample();
      if(circuit&&o.wander!==false){
        const bearing=random()*360;
        const n=legacyLoops?4:8;
        path=Array.from({length:n},(_,k)=>destination(point,clearance*(legacyLoops ? .5+.5*random() : .8+.2*random()),bearing+k*360/n));
        // Keep the same random draws for all patterns, including moored boats.
        switch(patterns?.[i]){
          case "Trawl passes":
            path=[[-.6,-.75],[-.6,.75],[-.2,.75],[-.2,-.75],[.2,-.75],[.2,.75],[.6,.75],[.6,-.75]]
              .map(([x,y])=>destination(point,clearance*Math.hypot(x,y),bearing+Math.atan2(x,y)/rad));
            break;
          case "Expanding square":path=searchPath(point,bearing,{movement:"Search pattern",searchLegs:defaultSearchLegs},clearance);break;
          case "Spiral":path=searchPath(point,bearing,{movement:"Spiral"},clearance);break;
        }
      }else if(spec?spec.movement==="Wander":kind!=="Port anchorage"&&o.wander!==false)path=Array.from({length:4},sample);
    }
    const fields:Record<string,string>={Heading:format(path.length?measure(point,path[0]).bearing:random()*360),
      Telegraph:kind==="Port anchorage"?"0":String(o.speed)};
    if(patterns?.[i]==="Stationary"){path=[];fields.Telegraph="0";}
    if(spec){
      const span=spec.endCourse-spec.course;
      const bearing=heading(spec.course+random()*(span<0?span+360:span));
      if(path.length&&region==="Circle")path[0]=destination(point,Math.min(spread*.4,Math.max(0,spread-measure(start,point).range))*.9,bearing);
      fields.Heading=format(bearing);
      fields.Telegraph=String(o.speed+Math.floor(random()*(spec.topSpeed-o.speed+1)));
      if(spec.chance<100)fields.SpawnChance=format(spec.chance/100);
      if(air&&spec.fuel)fields.UnlimitedFuel="True";
      if(spec.movement==="Random turns"){
        const {legs,angle,min,max}=turnLimits(spread);
        fields.Waypoints="RandomTurns,"+legs+",-"+angle+"/"+angle+","+format(min)+"/"+format(max)+",current";
      }
      if(search){path=searchPath(point,bearing,spec,clearance,cell);loop=false;}
    }
    if(path.length)fields.Waypoints=path.map(p=>"geo,"+geo(p)+","+height).concat(loop?["Loop"]:[]).join("|");
    return {type,kind:o.unitKind,point,height:String(height),fields,reference:spec&&spec.randomVariant?"Random":undefined};
  }
  return Array.from({length:count},(_,i)=>{
    const j=Math.floor(random()*choices.length);
    const type=spec&&!spec.repeats?choices.splice(j,1)[0]:choices[j];
    const top=spec?spec.topHeight:o.maxAltitude;
    const height=spec||air&&top>altitude?Math.round(altitude+random()*(top-altitude)):altitude;
    const original=place(i,type,height,0),attempt=retry?.(i);
    if(!attempt)return original;
    // Keep the original RNG stream for every other member of the group.
    const next=state;
    state=(state+Math.imul(attempt,0x9e3779b9))>>>0;
    const replacement=place(i,type,height,attempt);
    state=next;
    return replacement;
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
export function fitPlayArea(points:Point[],rotation:number,fixed?:Point) {
  if(!points.length)throw Error("No positions to fit.");
  const lon=points[0].lon;
  const mid=(ns:number[])=>(Math.min(...ns)+Math.max(...ns))/2;
  const center=fixed??{lon:wrap(lon+mid(points.map(p=>wrap(p.lon-lon)))),lat:mid(points.map(p=>p.lat))};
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
export function sketch(kind:string,points:Point[]) {
  if(kind==="Circle"&&points.length>1)return circle(points[0],measure(points[0],points[1]).range);
  if(points.length>=3&&/area|anchorage|polygon/i.test(kind))return [...points,points[0]];
  return points;
}
const relativeField=({name,value}:{name:string;value:string})=>oldKey.test(name)||
  (/^RandomSpawnCenter$|(?:Waypoints|PositionNM)$/i.test(name)&&/(^|\|)\s*[+-]?[\d.]+\s*,/.test(value));

// A suggestion is only editor state. Preserve the original origin when legacy
// coordinates depend on it, so accepting the suggestion needs no migration.
export function suggestedArea(doc:Scenario){
  const origin=mapCenter(doc),relative=doc.entries.some(relativeField);
  if(!find(doc,"Environment")||relative&&!origin)return;
  const points:Point[]=[];
  for(const s of doc.sections){
    const p=unitPattern.test(s.name)&&placement(s,origin)?.point;
    if(p)points.push(p);
    for(const k of s.keys)if(/(?:Waypoints|PositionNM)$/i.test(k.name))
      for(const wp of route(k.value,origin))if(wp.point)points.push(wp.point);
  }
  const {center,edge}=points.length?fitPlayArea(points,0,relative?origin:undefined):{center:origin,edge:100};
  if(!center||Math.abs(center.lat)>89)return;
  return {center,edge:Math.min(5000,Math.max(10,edge))};
}

export function preservePositions(doc:Scenario,center:Point):Change[]{
  const origin=mapCenter(doc),changes:Change[]=[];
  const stationary=origin&&Math.abs(origin.lat-center.lat)<1e-10&&Math.abs(wrap(origin.lon-center.lon))<1e-10;
  // Resizing in place can migrate simple offsets too. Leave anchored units
  // and unresolved spawn rules intact. The loader prefers a valid GeoPosition.
  if(stationary)changes.push(...conversions(doc).changes);
  for(const s of doc.sections)for(const k of s.keys){
    if(!relativeField(k))continue;
    if(oldKey.test(k.name)&&unitPattern.test(s.name)&&!get(s,"PositionRelativeTo")&&
      !s.keys.some(e=>/^PositionsList/i.test(e.name)||e.repeated)&&position(get(s,"GeoPosition"))){
      changes.push({section:s.name,key:k.name,value:null});continue;
    }
    if(stationary)continue;
    const error=()=>Error("Cannot safely recenter ["+s.name+"] "+k.name+". Check its coordinates or keep the existing center.");
    if(!origin)throw error();
    if(oldKey.test(k.name)){
      if(get(s,"PositionRelativeTo"))continue;
      const loc=placement(s,origin);
      if(!loc?.legacy||!unitPattern.test(s.name))throw error();
      changes.push(moved(s,origin,loc.point));
    }else if(/^RandomSpawnCenter$/i.test(k.name)){
      // RandomSpawnCenter remains an offset. Unit-ID anchors are already independent.
      changes.push({section:s.name,key:k.name,value:shiftedSpawn(k.value,center,origin)});
    }else{
      const parts=k.value.split("|");
      for(const {index,point,suffix} of route(k.value,origin)){
        if(!/^\s*[+-]?[\d.]+\s*,/.test(parts[index]))continue;
        if(!point)throw error();
        parts[index]="geo,"+geo(point)+","+point.height+suffix;
      }
      changes.push({section:s.name,key:k.name,value:parts.join("|")});
    }
  }
  return changes;
}
export function offsetPoints(from:Point,to:Point,p:Point) {
  const {range,bearing}=measure(from,p);
  return destination(to,range,heading(bearing));
}
