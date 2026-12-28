import {createReadStream} from "node:fs";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import {createZstdDecompress,createGunzip} from "node:zlib";
import {type Point,valid,wrap} from "./scenario";
import {measure} from "./scenario-placement";
import type {missionArea} from "./scenario-passages";
import {vesselRole,type Track} from "./scenario-hulls";

type Area=ReturnType<typeof missionArea>;
type Report=Point & {time:number;stopped:boolean};
type Ship=Pick<Track,"role"|"length"|"beam"|"name"> & {reports:Report[]};
export type ImportResult={tracks:Track[];source:string};
const date=(ms:number)=>new Date(ms).toISOString().slice(0,10);
const root="https://noaaocm.blob.core.windows.net/ais/csv2/csv";

// The archive is published in batches. Use its actual most recent finished day,
// never the live position of a ship with an unknown onward track.
export async function archiveDay(requested:string,signal:AbortSignal){
  const today=date(Date.now());
  if(requested){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(requested)||!Number.isFinite(Date.parse(requested))||
      date(Date.parse(requested))!==requested||requested<"2015-01-01"||requested>=today)throw Error("Select a past UTC day from 2015 onwards.");
    return requested;
  }
  const year=+today.slice(0,4);
  for(const y of [year,year-1]){
    const res=await fetch(root+y+"/index.html",{signal});
    if(res.status===404)continue;
    if(!res.ok)throw Error("NOAA index unavailable ("+res.status+").");
    const dates=Array.from((await res.text()).matchAll(/href="ais-(\d{4}-\d\d-\d\d)\.csv\.zst"/g),m=>m[1]);
    const last=dates.filter(d=>d<today).sort().at(-1);
    if(last)return last;
  }
  throw Error("No recent completed day in the NOAA archive. Choose a date or local CSV.");
}

function split(line:string,sep:string){
  if(!line.includes('"'))return line.split(sep);
  const cells:string[]=[];
  let quoted=false,s="";
  for(let i=0;i<line.length;i++){
    if(line[i]==='"'){
      if(quoted&&line[i+1]==='"'){s+='"';i++;}
      else quoted=!quoted;
    }else if(!quoted&&line[i]===sep){cells.push(s);s="";}
    else s+=line[i];
  }
  return [...cells,s];
}

// Retain bends while dropping redundant one-minute fixes on straight runs.
function simplify(reports:Report[],area:Area){
  const xy=reports.map(area.project);
  const keep=new Set([0,xy.length-1]),stack=[[0,xy.length-1]];
  while(stack.length&&keep.size<256){
    const [i,j]=stack.pop(),a=xy[i],b=xy[j],x=b.x-a.x,z=b.z-a.z;
    let max=100**2,index=-1;
    for(let k=i+1;k<j;k++){
      const u=xy[k].x-a.x,v=xy[k].z-a.z;
      const f=Math.min(1,Math.max(0,(u*x+v*z)/(x*x+z*z||1)));
      const err=(u-f*x)**2+(v-f*z)**2;
      if(err>max){index=k;max=err;}
    }
    if(index>=0){keep.add(index);stack.push([i,index],[index,j]);}
  }
  const points:Point[]=[];
  for(const i of [...keep].sort((a,b)=>a-b)){
    const {lat,lon}=reports[i];
    if(!points.length||measure(points.at(-1),reports[i]).range>.001)points.push({lat,lon});
  }
  return points;
}

export function aisReader(area:Area){
  const ships=new Map<string,Ship>();
  let count=0;
  // Cheap rejection before projecting the millions of records in a national file.
  const center=area.inverse(0,0),radius=area.limit*2/110000;
  const dx=radius/Math.max(.001,Math.cos(Math.min(90,Math.abs(center.lat)+radius)*Math.PI/180));
  function file(){
    let read:(line:string)=>void,tail="";
    function header(line:string){
      const sep=line.includes(";")?";":",";
      const names=split(line,sep).map(s=>s.toLowerCase().replace(/[^a-z]/g,""));
      const col=(...keys:string[])=>names.findIndex(k=>keys.includes(k));
      const id=col("mmsi"),stamp=col("basedatetime","timestamp","datetime","time"),y=col("latitude","lat"),x=col("longitude","lon","lng");
      const type=col("vesseltype","shiptype","type"),len=col("length","lengthm"),width=col("beam","width","widthm");
      const title=col("name","vesselname","shipname"),speed=col("sog","speed"),status=col("status","navigationalstatus");
      if([id,stamp,y,x,type].includes(-1))throw Error("Expected AIS CSV with MMSI, timestamp, latitude, longitude and vessel type.");
      return (line:string)=>{
        const cells=split(line,sep);
        const lat=+cells[y],lon=+cells[x];
        if(Math.abs(lat-center.lat)>radius||Math.abs(wrap(lon-center.lon))>dx||!valid({lat,lon})||!cells[y]?.trim()||!cells[x]?.trim())return;
        const key=cells[id]?.trim(),role=vesselRole(cells[type]?.trim()||"");
        if(!/^\d{7,9}$/.test(key)||!role)return;
        const raw=cells[stamp]?.trim().replace(/^(\d\d)\/(\d\d)\/(\d{4})/,"$3-$2-$1").replace(" ","T");
        if(!raw)return;
        const time=Date.parse(/[zZ]$|[+-]\d\d:?\d\d$/.test(raw)?raw:raw+"Z");
        if(!Number.isFinite(time)||time>Date.now())return;
        if(++count>1200000)throw Error("Too many local AIS reports. Narrow the mission area or date range.");
        let ship=ships.get(key);
        if(!ship){
          ship={role,name:cells[title]?.trim()||role,reports:[]};
          ships.set(key,ship);
        }
        if(+cells[len]>0&&+cells[len]<1000)ship.length=+cells[len];
        if(+cells[width]>0&&+cells[width]<150)ship.beam=+cells[width];
        const stopped=/^(1|5|moored|at anchor)$/i.test(cells[status])||!!cells[speed]&&+cells[speed]<.5;
        ship.reports.push({lat,lon,time,stopped});
      };
    }
    return (chunk:string)=>{
      const lines=(tail+chunk).split("\n");tail=lines.pop();
      if(tail.length>65536)throw Error("Invalid AIS CSV row.");
      for(const line of lines){
        if(!line.trim())continue;
        if(!read)read=header(line);
        else read(line);
      }
    };
  }
  function finish(){
    const tracks:Track[]=[];
    for(const {reports,...info} of ships.values()){
      reports.sort((a,b)=>a.time-b.time);
      // Ferry shuttles can contribute hundreds of short legs. Give each vessel
      // its best observed passage before applying the webview result limit.
      let best:Track,bestDistance=0;
      let run:Report[]=[],entered=false,prev:Report,dist=0;
      function flush(exited:boolean){
        if(run.length>=2&&dist>=.5){
          const complete=entered&&exited;
          if(!best||complete&&!best.complete||complete===best.complete&&dist>bestDistance){
            const points=simplify(run,area);
            if(points.length>1){
              bestDistance=dist;
              best={...info,points,complete,start:new Date(run[0].time).toISOString(),end:new Date(run.at(-1).time).toISOString()};
            }
          }
        }
        run=[];dist=0;
      }
      for(const p of reports){
        const dt=prev?(p.time-prev.time)/3600000:0;
        if(prev&&!dt)continue;
        const d=prev?measure(prev,p).range:0;
        const gap=dt>.5||d>dt*65+.05;
        if(gap)flush(false);
        if(!area.contains(p)||p.stopped)flush(true);
        else{
          if(!run.length)entered=!!prev&&!gap;
          else dist+=d;
          run.push(p);
        }
        prev=p;
      }
      flush(false);
      if(best)tracks.push(best);
    }
    // Keep observed passages ahead of archive fragments and dropouts.
    return tracks.sort((a,b)=>Number(b.complete)-Number(a.complete)||b.start.localeCompare(a.start)).slice(0,1500);
  }
  return {file,finish};
}

export async function importAis(area:Area,files:string[],requested:string,signal:AbortSignal,progress:(text:string)=>void):Promise<ImportResult>{
  const reader=aisReader(area);
  let source="Local AIS";
  async function scan(input:Readable,name:string){
    if(name.endsWith(".zst")&&typeof createZstdDecompress!=="function")throw Error("This editor needs an uncompressed CSV or CSV.gz.");
    signal.throwIfAborted();
    const feed=reader.file();
    let bytes=0,next=0;
    const codec=name.endsWith(".zst")?createZstdDecompress({chunkSize:256*1024}):name.endsWith(".gz")?createGunzip():undefined;
    async function consume(chunks:AsyncIterable<Buffer>){
      const decoder=new TextDecoder();
      for await(const chunk of chunks){
        feed(decoder.decode(chunk,{stream:true}));
        bytes+=chunk.length;
        if(bytes>=next){progress(source+" · "+Math.floor(bytes/1048576)+" MiB read");next=bytes+16*1048576;}
      }
      feed(decoder.decode()+"\n");
    }
    if(codec)await pipeline(input,codec,consume,{signal});
    else await pipeline(input,consume,{signal});
  }
  if(files.length){
    for(const path of files)await scan(createReadStream(path),path.toLowerCase());
  }else{
    if(typeof createZstdDecompress!=="function")throw Error("NOAA requires Node 22.15+ in the editor. Import a local CSV instead.");
    const d=await archiveDay(requested,signal);
    source="NOAA · "+d;
    progress(source+" · downloading");
    const res=await fetch(root+d.slice(0,4)+"/ais-"+d+".csv.zst",{signal});
    if(!res.ok)throw Error("NOAA has no available archive for "+d+" ("+res.status+").");
    await scan(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream),"ais.csv.zst");
  }
  return {tracks:reader.finish(),source};
}
