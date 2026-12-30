import {lstat,readFile,readdir} from "node:fs/promises";
import {join} from "node:path";

export interface ShotRecord {
  file:string;
  view:{name:string;unit:string;variant:number;[key:string]:string|number|boolean};
  width:number;
  height:number;
  image?:string;
}
export interface ShotBatch {requested:number;frames:ShotRecord[]}
export interface ShotPair {name:string;baseline?:ShotRecord;current?:ShotRecord;changes:string[]}

export async function readShotBatch(folder:string,imageUrl:(file:string)=>string):Promise<ShotBatch> {
  const manifest=join(folder,"manifest.json");
  const info=await lstat(manifest);
  if(!info.isFile()||info.size>1024*1024)throw Error("Expected a local screenshot manifest up to 1 MB.");
  const {requested,frames}=JSON.parse(await readFile(manifest,"utf8"));
  if(!Number.isInteger(requested)||requested<1||requested>128||!Array.isArray(frames)||frames.length>requested)
    throw Error("Expected a Sea Power CLI screenshot manifest.");
  const files=new Set((await readdir(folder,{withFileTypes:true})).filter(f=>f.isFile()).map(f=>f.name));
  const names=new Set<string>();
  const shots:ShotRecord[]=[];
  for(const entry of frames){
    const {file,view,width,height}=entry??{};
    const name=view?.name;
    if(typeof name!=="string"||!/^[a-z0-9_-]{1,64}$/i.test(name)||names.has(name.toLowerCase())||
      typeof file!=="string"||!/^\d{3}-[a-z0-9_-]+\.png$/i.test(file)||file.slice(4,-4)!==name||
      typeof view.unit!=="string"||!view.unit||!Number.isInteger(view.variant)||
      ![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=16384)||width*height>36_000_000||
      Object.values(view).some(v=>!["string","number","boolean"].includes(typeof v)))
      throw Error("Invalid or duplicate screenshot entry "+(shots.length+1)+".");
    names.add(name.toLowerCase());
    shots.push({file,view,width,height,image:files.has(file)?imageUrl(file):undefined});
  }
  return {requested,frames:shots};
}

// The CLI prefixes filenames with the bake order. A reordered shot is the same named view.
export function matchShots(baseline:ShotBatch,current:ShotBatch):ShotPair[] {
  const shots=new Map<string,ShotPair>();
  for(const [key,batch] of [["baseline",baseline],["current",current]] as const){
    for(const frame of batch.frames){
      const name=frame.view.name;
      const row=shots.get(name.toLowerCase())??{name,changes:[]};
      row[key]=frame;
      shots.set(name.toLowerCase(),row);
    }
  }
  for(const {baseline:a,current:b,changes} of shots.values()){
    if(!a||!b)continue;
    if(a.width!==b.width||a.height!==b.height)changes.push("resolution");
    const fields=new Set([...Object.keys(a.view),...Object.keys(b.view)]);
    fields.delete("name");
    for(const key of fields)if(a.view[key]!==b.view[key])changes.push(key);
  }
  return [...shots.values()];
}
