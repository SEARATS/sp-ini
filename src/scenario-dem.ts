import {readFile,stat} from "node:fs/promises";
import {join} from "node:path";
import {setImmediate} from "node:timers/promises";
import {chunk,columns,rows,tileSize as size,radius,width,location,type Grid,type TerrainPatch} from "./scenario-terrain";
import {valid,type Point} from "./scenario";

const bytes=size*size*2;
// The terrain files are raw LZ4 blocks followed by their little-endian
// output length. Enforce a fixed size before allocating and during expansion.
export async function expandDEM(src:Buffer,expected=bytes) {
  const end=src.length-4;
  const invalid=()=>{throw Error("Invalid Sea Power elevation block");};
  if(end<1||src.readUInt32LE(end)!==expected)invalid();
  const out=Buffer.alloc(expected);
  let input=0,output=0,yieldAt=262144;
  function length(n:number) {
    if(n===15) {
      let part:number;
      do {
        if(input>=end)invalid();
        part=src[input++];n+=part;
      } while(part===255);
    }
    return n;
  }
  while(input<end) {
    const token=src[input++],literals=length(token>>4);
    if(input+literals>end||output+literals>expected)invalid();
    if(literals)src.copy(out,output,input,input+literals);
    input+=literals;output+=literals;
    if(input===end)break;
    if(input+2>end)invalid();
    const offset=src.readUInt16LE(input);input+=2;
    const count=length(token&15)+4;
    if(!offset||offset>output||output+count>expected)invalid();
    // Overlapping matches can consume bytes written by this same run.
    for(let i=0;i<count;i++,output++)out[output]=out[output-offset];
    if(output>=yieldAt) {
      await setImmediate(); // keep language server requests responsive
      yieldAt=output+262144;
    }
  }
  if(output!==expected)invalid();
  return out;
}

export function tileAt(x:number,y:number) {
  const column=((x%columns)+columns)%columns,row=Math.max(0,Math.min(rows-1,y));
  const tile="y"+(1+Math.floor(row/size))+"x"+String(1+Math.floor(column/size)).padStart(2,"0");
  return {tile,offset:2*((row%size)*size+column%size)};
}

async function readTile(dir:string,key:string) {
  const name=join(dir,key);
  const file=await stat(name+".lz4").catch(()=>undefined);
  if(file) {
    if(file.size>bytes+65536)throw Error("Invalid compressed DEM size");
    return expandDEM(await readFile(name+".lz4"));
  }
  if((await stat(name+".raw")).size!==bytes)throw Error("Invalid raw DEM size");
  return readFile(name+".raw");
}

// A viewport straddling a corner needs at most four 20° tiles. Share in-flight
// reads between the inspector, hover and editor. Never persist terrain data.
export class TerrainReader {
  private tiles=new Map<string,Promise<Buffer>>();
  constructor(private dir:string,private load=readTile) {}
  private tile(key:string) {
    let result=this.tiles.get(key);
    if(result)this.tiles.delete(key);
    else {
      result=this.load(this.dir,key);
      result.catch(()=>{if(this.tiles.get(key)===result)this.tiles.delete(key);});
      if(this.tiles.size>=4)this.tiles.delete(this.tiles.keys().next().value);
    }
    this.tiles.set(key,result);
    return result;
  }
  // Batch the four bilinear samples per position by tile. A long shipping
  // route should not require sending a full terrain patch per vessel.
  async heights(points:Point[]) {
    if(!Array.isArray(points)||points.length>500||points.some(p=>!p||!valid(p)))throw Error("Invalid terrain samples");
    const tiles=new Map<string,{index:number;offset:number;weight:number}[]>();
    const heights=points.map(()=>0);
    points.forEach((p,index)=>{
      const {x,y}=location(p),a=Math.floor(x),b=Math.floor(y);
      for(const col of [a,a+1])for(const row of [b,b+1]){
        const weight=(1-Math.abs(x-col))*(1-Math.abs(y-row));
        if(!weight)continue;
        const {tile,offset}=tileAt(col,row);
        if(!tiles.has(tile))tiles.set(tile,[]);
        tiles.get(tile).push({index,offset,weight});
      }
    });
    for(const [tile,list] of tiles){
      const data=await this.tile(tile).catch(()=>undefined);
      for(const {index,offset,weight} of list){
        if(!data)heights[index]=null;
        else if(heights[index]!==null)heights[index]+=weight*data.readInt16LE(offset);
      }
    }
    return heights;
  }
  async detail({x,y,step}:Grid & {step:number}) {
    if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>columns||y<0||y>rows||![1,2,4].includes(step))return;
    // A 600² window fits at most four DEM blocks, even across the dateline.
    const out=Buffer.alloc(600*600);
    for(let row=0;row<600;row++) {
      for(let col=0;col<600;) {
        const {tile,offset}=tileAt(x+(col-300)*step,y+(row-300)*step);
        const count=Math.min(600-col,Math.ceil((size-(offset/2)%size)/step));
        const data=await this.tile(tile);
        for(let i=0;i<count;i++)out[row*600+col+i]=relief(data.readInt16LE(offset+2*i*step));
        col+=count;
      }
    }
    return out.toString("base64");
  }
  async patch({x,y}:Grid):Promise<TerrainPatch|undefined> {
    if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>columns||y<0||y>rows||x%chunk||y%chunk)return;
    const out=Buffer.alloc(width*width*2);
    const windows=new Map<string,Promise<Buffer>>();
    for(let row=0;row<width;row++) {
      for(let col=0;col<width;) {
        const {tile,offset}=tileAt(x-radius+col,y-radius+row);
        const count=Math.min(width-col,size-(offset/2)%size);
        if(!windows.has(tile))windows.set(tile,this.tile(tile));
        const data=await windows.get(tile);
        data.copy(out,2*(row*width+col),offset,offset+count*2);
        col+=count;
      }
    }
    return {x,y,heights:out.toString("base64")};
  }
}

// One byte per sample retains the shoreline and relief. Exact elevations for
// picking and 3D editing still come from the original signed 16-bit patches.
function relief(m:number) {
  return m<0?127-Math.min(127,Math.floor(Math.sqrt(-m))):128+Math.min(127,Math.floor(Math.sqrt(m)));
}
export async function terrainOverview(directory:string) {
  const file=join(directory,"lowres.raw");
  if((await stat(file)).size!==7200*3600*2)throw Error("Invalid lowres.raw dimensions");
  const data=await readFile(file),pixels=Buffer.alloc(1800*900);
  for(let y=0;y<900;y++)for(let x=0;x<1800;x++)
    pixels[y*1800+x]=relief(data.readInt16LE(2*((y*4+2)*7200+x*4+2)));
  return pixels.toString("base64");
}
