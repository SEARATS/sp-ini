import {field} from "./ini";
import {position,wrap,type Point,type Scenario} from "./scenario";
import {layersByPriority,type Poi,type PoiLayer} from "./scenario-poi";
import {samples,location,tileSize} from "./scenario-terrain";

export type SiteIssue={name:string;line:number;message:string};
export type SiteRow={layer:PoiLayer;name:string;line:number;point?:Poi;problem?:string;hint?:string;height?:number|null};

// Location errors have no marker. Inspect the actual sections while the
// documents are available, including invalid rows in an otherwise empty file.
export function siteIssues(doc:Scenario) {
  const issues:SiteIssue[]=[],ids=new Set<string>();
  for(const s of doc.sections) {
    const id=s.name.toLowerCase();
    if(ids.has(id))issues.push({name:s.name,line:s.line,message:"Duplicate ID in this file"});
    ids.add(id);
    for(const key of ["location","egresspointlocation"]) {
      const entry=field(s,key);
      if(entry&&!position(entry.value))issues.push({name:s.name,line:entry.line,message:"Invalid "+entry.name});
    }
  }
  return issues;
}

export function checkSiteLinks(layers:PoiLayer[],docs:Map<string,Scenario>) {
  for(const [key,kind] of [["ports","Port"],["airports","Airport"]] as const) {
    // A patch or a regional subset alone does not prove that an ID is missing.
    if(!layers.some(l=>l.target==="campaigns/"+key+".ini"&&!l.extendsTarget))continue;
    const known=new Set<string>();
    for(const layer of layers) {
      if(layer.kind===kind)for(const s of docs.get(layer.uri)?.sections??[])known.add(s.name.toLowerCase());
      for(const p of layer.points)if(p.kinds.includes(kind))known.add(p.name.toLowerCase());
    }
    for(const layer of layers) {
      if(layer.kind!=="City")continue;
      for(const section of docs.get(layer.uri)?.sections??[]) {
        const entry=field(section,key);
        if(!entry)continue;
        for(const name of entry.value.split(",").map(t=>t.trim()).filter(Boolean)) {
          if(!known.has(name.toLowerCase()))(layer.issues??=[]).push({name:section.name,line:entry.line,message:"Unknown "+kind.toLowerCase()+" · "+name});
        }
      }
    }
  }
}

export function reviewSites(layers:PoiLayer[],visible?:Set<string>,contains?:(point:Point)=>boolean) {
  const rows:SiteRow[]=[],seen=new Set<string>();
  for(const layer of layersByPriority(layers)) {
    if(visible&&!visible.has(layer.uri))continue;
    for(const issue of layer.issues??[]) {
      const point=layer.points.find(p=>p.name===issue.name);
      if(!point||!contains||contains(point))rows.push({layer,name:issue.name,line:issue.line,problem:issue.message,point});
    }
    for(const point of layer.points) {
      const id=layer.target+"\n"+point.name.toLowerCase();
      if(seen.has(id))continue;
      seen.add(id);
      if(!contains||contains(point))rows.push({layer,name:point.name,line:point.line,point});
    }
  }
  return rows;
}

// The existing DEM endpoint groups up to 500 samples by tile. Take an extra
// cell on each side of a runway to avoid warnings on the water's edge.
export async function sampleSites(rows:SiteRow[],heights:(points:Point[])=>Promise<number[]>,
    signal:AbortSignal,progress:(done:number,total:number)=>void) {
  const sites=rows.filter(r=>r.point&&!r.problem);
  // Keep sites in the same DEM tile together across batch boundaries. The
  // reader's four-tile cache otherwise churns on globally distributed files.
  const tile=(p:Point)=>{
    const {x,y}=location(p);
    return Math.floor(y/tileSize)*32+Math.floor(x/tileSize);
  };
  sites.sort((a,b)=>tile(a.point)-tile(b.point));
  progress(0,sites.length);
  for(let i=0;i<sites.length&&!signal.aborted;i+=100) {
    const batch=sites.slice(i,i+100),points:Point[]=[];
    const spans=batch.map(({point})=>{
      const start=points.length,{lat,lon,kinds}=point;
      points.push({lat,lon});
      if(kinds.includes("Airport")&&!kinds.includes("Port")&&Math.abs(lat)<90-1/samples) {
        for(const delta of [-1/samples,1/samples])points.push({lat:lat+delta,lon},{lat,lon:wrap(lon+delta)});
      }
      return {start,end:points.length};
    });
    const values=await heights(points).catch(()=>undefined);
    if(signal.aborted)return;
    batch.forEach((row,j)=>{
      const {start,end}=spans[j],group=values?.slice(start,end);
      row.height=group?.length===end-start&&group.every(Number.isFinite)?group[0]:null;
      if(row.height!==null&&group.length===5&&group.every(n=>n< -5))row.hint="Airport below sea level";
    });
    progress(i+batch.length,sites.length);
  }
}
