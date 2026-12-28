import {get,position,type Point,type Scenario} from "./scenario";
import {destination,measure} from "./scenario-placement";

export type FishingZone={name:string;points:Point[];types:string[];count:number};
export type Passage={from:string;to:string;points:Point[];types:string[];reverse?:Point[]};
export type Shipping={routes:Passage[];corridors?:Passage[];zones:FishingZone[];files:string[]};

const id=(name:string)=>name?.trim().toLowerCase();
const tuples=(value:string)=>Array.from((value??"").matchAll(/\{([^{}]+)\}/g),m=>m[1].split(",").map(s=>s.trim()));
const clean=(p:Point)=>p&&({lat:p.lat,lon:p.lon});

// Resolve named ports and sea links in the selected map only. A straight chord
// between two ports is not a substitute for a missing channel or strait.
type NetworkFile={uri:string;target:string;doc:Scenario};
export function shipping(files:NetworkFile[]):Shipping {
  const airports=(file:NetworkFile)=>/(?:^|[/_])(?:airports|air_points|air_links)\.ini$/i.test(file.target);
  const sea=network(files.filter(f=>!airports(f)),false),air=network(files.filter(airports),true);
  return {...sea,corridors:air.routes,files:[...sea.files,...air.files]};
}

function network(files:NetworkFile[],air:boolean) {
  type Node={name:string;point:Point;port:boolean;destinations:string[][];links:Map<Node,number>};
  const nodes=new Map<string,Node>(),links=new Map<string,[string,string,boolean]>(),areas=new Map<string,FishingZone>();
  const sources=new Set<string>();
  for(const {uri,target,doc} of files){
    const waypoint=/(?:^|[/_])(?:air|sea)_points\.ini$/i.test(target);
    const ports=/(?:^|[/_])(?:airports|ports)\.ini$/i.test(target);
    for(const s of doc.sections){
      const read=(key:string)=>get(s,key);
      if(read("StartPoint")&&read("EndPoint")&&!/land_links\.ini$/i.test(target)){
        links.set(target+"|"+id(s.name),[id(read("StartPoint")),id(read("EndPoint")),!/^false$/i.test(read("Bidirectional"))]);
      }else if(/^fishing$/i.test(read("Role"))&&(!read("Environment")||/^sea$/i.test(read("Environment")))){
        const points=s.keys.filter(k=>/^Point\d+$/i.test(k.name)).sort((a,b)=>+a.name.slice(5)- +b.name.slice(5)).map(k=>clean(position(k.value)));
        if(points.length<3||points.some(p=>!p)||points.length!==Number(read("NumberOfPoints")??points.length))continue;
        const types=[...new Set(tuples(read("LinkedSpawns")||read("LinkedSurfaceSpawns")).flatMap(r=>r.slice(2)).filter(Boolean))];
        areas.set(id(s.name),{name:s.name,points,types,count:Number(read("AssignedUnitCount"))||1});
      }else {
        const port=ports||/^port$/i.test(read("Type"))||!!read("Destinations")||/\bport\b/i.test(read("ShowAs"));
        if(!port&&!waypoint)continue;
        const prev=nodes.get(id(s.name)),point=clean(position(read("EgressPointLocation"))||position(read("Location")))??prev?.point;
        if(!point)continue;
        const destinations=read("Destinations")===undefined?prev?.destinations??[]:tuples(read("Destinations"));
        nodes.set(id(s.name),{name:s.name,point,port:port||!!prev?.port,destinations,links:new Map()});
      }
      sources.add(uri);
    }
  }
  for(const [a,b,both] of links.values()){
    const p=nodes.get(a),q=nodes.get(b);
    if(!p||!q||p===q)continue;
    const d=measure(p.point,q.point).range;
    p.links.set(q,d);if(both)q.links.set(p,d);
  }

  // One shortest-path tree per departure port. The return route can be a
  // different shipping lane, or unavailable entirely.
  const trees=new Map<Node,Map<Node,Node>>();
  function path(start:Node,end:Node){
    // Vanilla declares airport destinations but leaves air_links empty.
    // Subdivide long flights before clipping them against the scenario.
    if(air&&!links.size){
      const {range,bearing}=measure(start.point,end.point);
      if(range<.001)return [];
      const steps=Math.ceil(range/60);
      return Array.from({length:steps+1},(_,i)=>i===steps?end.point:destination(start.point,range*i/steps,bearing));
    }
    if(!trees.has(start)){
      const prev=new Map<Node,Node>(),dist=new Map([[start,0]]),open=new Set([start]);
      while(open.size){
        let p:Node;
        for(const v of open)if(!p||dist.get(v)<dist.get(p))p=v;
        open.delete(p);
        for(const [q,len] of p.links){
          const d=dist.get(p)+len;
          if(d>=(dist.get(q)??Infinity))continue;
          dist.set(q,d);prev.set(q,p);open.add(q);
        }
      }
      trees.set(start,prev);
    }
    const prev=trees.get(start);
    if(!prev.has(end))return [];
    const points:Point[]=[];
    for(let v=end;v;v=prev.get(v))if(!points.length||measure(v.point,points.at(-1)).range>.001)points.push(v.point);
    return points.reverse();
  }
  const routes:Passage[]=[],seen=new Set<string>();
  const ports=[...nodes.values()].filter(n=>n.port);
  const declared=ports.some(p=>p.destinations.length);
  for(const p of ports){
    if(!p.links.size&&!(air&&!links.size&&declared))continue;
    // Custom maps may define a network with no destination lists at all.
    const rows=declared?p.destinations:ports.map(q=>[q.name]);
    for(const [name,,...types] of rows){
      const q=nodes.get(id(name));
      if(!q?.port||q===p)continue;
      const key=[p.name,q.name].sort().join("\n");
      if(seen.has(key))continue;
      const points=path(p,q);
      if(points.length<2)continue;
      const reverse=air&&!links.size?[...points].reverse():path(q,p);
      seen.add(key);
      routes.push({from:p.name,to:q.name,points,reverse,types:types.filter(Boolean)});
    }
  }
  return {routes,zones:[...areas.values()],files:[...sources]};
}
