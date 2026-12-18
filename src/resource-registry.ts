import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { encode } from "blurhash";
import { PNG } from "pngjs";
import {meshHint,type MeshHint} from "./lodhash";
import type { AssetCache } from "./preview-cache";

type Geometry = {positions:string; uvs:string; normals?:string};
type Pixels = {width:number; height:number; data:Uint8Array};
type Image = {name:string; png:string};
type Surface = {images:(Image|null)[]};
type Material = {maps:Record<string,Image>};
type StockTexture = Image | Surface | Material;
type Format = "geometry" | "png";
export type TextureHint = {hash:string; blur:string; collision:string};
type Ref = {hash:string; lod?:MeshHint; blur?:string; collision?:string};
type RecordEntry = {stamp:string; refs:Ref[]; shape?:StockTexture; alias?:boolean};
type Chunk = Ref & {value?:unknown; pixels?:Pixels};
type Parts = {chunks:Chunk[]; shape?:StockTexture};
type Request<T> = {
  path:string; stamp:string; format:Format; seed?:RecordEntry;
  read:()=>Promise<T | undefined>;
  split:(value:T)=>Promise<Parts>;
  restore:(values:unknown[],entry:RecordEntry)=>T;
  invalidate?:()=>void;
};

const digests = new WeakMap<Geometry,string>();
export function geometryHash(value:Geometry) {
  let hash=digests.get(value);
  if (!hash) {
    hash=createHash("sha256").update("geometry|").update(value.positions).update("|")
      .update(value.uvs).update("|").update(value.normals ?? "").digest("hex");
    digests.set(value,hash);
  }
  return hash;
}

export function pixelHash(image:Pixels) {
  return createHash("sha256").update("rgba|"+image.width+"|"+image.height+"|").update(image.data).digest("hex");
}

function textureSample(image:Pixels) {
  // Average each block like the release index. Sampling a single texel
  // picks up atlas seams and can change the preview after the first load.
  const {width,height,data}=image;
  const small=new Uint8ClampedArray(16*16*4);
  for (let j=0;j<16;j++) for (let i=0;i<16;i++) {
    const x0=Math.floor(i*width/16),x1=Math.max(x0+1,Math.floor((i+1)*width/16));
    const y0=Math.floor(j*height/16),y1=Math.max(y0+1,Math.floor((j+1)*height/16));
    let r=0,g=0,b=0;
    for (let y=y0;y<y1;y++) {
      let p=4*(y*width+x0);
      for (let x=x0;x<x1;x++,p+=4) {r+=data[p];g+=data[p+1];b+=data[p+2];}
    }
    const n=(x1-x0)*(y1-y0),at=4*(j*16+i);
    small[at]=r/n;small[at+1]=g/n;small[at+2]=b/n;small[at+3]=255;
  }
  return small;
}

export function previewBlur(image:Pixels) {
  return encode(textureSample(image),16,16,9,9);
}

// Local textures use the whole image. A short hash only identifies possible
// matches. Even alpha-only differences must keep distinct payloads.
function textureHint(image:Pixels,cache:AssetCache,baked?:TextureHint):TextureHint {
  const hash=pixelHash(image);
  if (baked?.hash===hash) return {hash,blur:baked.blur,collision:baked.collision};
  const sample=textureSample(image);
  const collision=encode(sample,16,16,4,3);
  const key="candidate:"+collision;
  const candidate=cache.recall<TextureHint>(key);
  if (candidate?.hash===hash) return candidate;
  const ref={hash,collision,blur:encode(sample,16,16,9,9)};
  cache.remember(key,ref,640);
  return ref;
}

// Keep names, slot bindings, shader settings and submesh counts on the reference.
// The large payload is shared even between distinct materials and direct texture reads.
function mapImages(asset:StockTexture, map:(image:Image)=>Image):StockTexture {
  if ("images" in asset) return {...asset,images:asset.images.map(img=>img && map(img))};
  if ("maps" in asset) return {...asset,maps:Object.fromEntries(Object.entries(asset.maps).map(([k,v])=>[k,map(v)]))};
  return map(asset);
}

// The same lossless PNG serves the material reader and the viewer. Only decoded
// RGBA participates in identity. The memory budget also accounts for decoded maps.
const sources=new WeakMap<Image,{cache:AssetCache;hash:string}>();

function decoded(cache:AssetCache,hash:string,png:string) {
  const key="rgba:"+hash;
  const cached=cache?.recall<PNG>(key);
  if (cached) return cached;
  const image=PNG.sync.read(Buffer.from(png,"base64"));
  cache?.remember(key,image,image.data.byteLength);
  return image;
}

export function stockPixels(image:Image) {
  const ref=sources.get(image);
  return decoded(ref?.cache,ref?.hash,image.png);
}

async function encodePixels(image:Pixels) {
  const output=new PNG({width:image.width,height:image.height});
  output.data=image.data as Buffer;
  const chunks:Buffer[]=[];
  await new Promise<void>((resolve,reject)=>{
    output.on("data",chunk=>chunks.push(chunk)).once("end",resolve).once("error",reject);
    output.pack();
  });
  return Buffer.concat(chunks).toString("base64");
}

async function splitImages(asset:StockTexture,cache:AssetCache,baked?:TextureHint):Promise<Parts> {
  const chunks:Chunk[]=[];
  const shape=mapImages(asset,image=>{
    chunks.push({value:image.png,hash:""});
    return {name:image.name,png:""};
  });
  for (const chunk of chunks) {
    const png=chunk.value as string;
    const image=await new Promise<PNG>(resolve=>new PNG().parse(Buffer.from(png,"base64"),
      (err,image)=>resolve(err ? undefined : image)));
    if (image) {
      chunk.pixels={width:image.width,height:image.height,data:image.data};
      Object.assign(chunk,textureHint(image,cache,baked));
    } else chunk.hash=createHash("sha256").update("invalid-png|").update(png).digest("hex");
  }
  return {shape,chunks};
}

function restoreImages(cache:AssetCache,values:string[],entry:RecordEntry) {
  let index=0;
  const result=mapImages(entry.shape,image=>{
    const value={name:image.name,png:values[index]};
    sources.set(value,{cache,hash:entry.refs[index++].hash});
    return value;
  });
  if (index!==values.length) throw Error("Incomplete texture binding");
  return result;
}

export class ResourceRegistry {
  private entries=new Map<string,RecordEntry>();
  private owners=new Map<string,string>();
  private reads=new Map<string,Promise<unknown>>();
  private writes=new Map<string,Promise<unknown>>();
  private verified=new Map<string,string>();
  private latest=new Map<string,string>();
  private predictions=new Map<string,Map<string,Promise<unknown>>>();
  private queued=new Map<string,()=>Promise<void>>();
  private active=0;
  private timer?:NodeJS.Timeout;
  private checking?:Promise<void>;
  private journal=Promise.resolve();
  private readonly file:string;
  readonly ready:Promise<void>;

  constructor(private directory:string,private meshes:AssetCache,private textures:AssetCache) {
    if (directory) this.file=join(directory,"resource-hashes-v1.jsonl");
    this.ready=this.open();
  }

  private async open() {
    if (!this.file) return;
    const text=await readFile(this.file,"utf8").catch(()=>"");
    const lines=text.split("\n");
    for (const line of lines) {
      if (!line) continue;
      try {
        const [path,entry]=JSON.parse(line) as [string,RecordEntry];
        if (typeof path!=="string") continue;
        if (!entry) this.entries.delete(path);
        else if (typeof entry.stamp==="string" && Array.isArray(entry.refs) &&
          entry.refs.every(ref=>/^[a-f0-9]{64}$/.test(ref.hash))) this.entries.set(path,entry);
      } catch { /* Interrupted or damaged line. Regenerate just this request. */ }
    }
    // Rewrite only when enough replaced records have accumulated. Avoid
    // replacing a journal another window has appended to since we opened it.
    if (lines.length>2*this.entries.size+512) {
      const temp=this.file+"."+randomUUID()+".tmp";
      try {
        await writeFile(temp,Array.from(this.entries,row=>JSON.stringify(row)).join("\n"));
        if ((await stat(this.file)).size===Buffer.byteLength(text)) await rename(temp,this.file);
      } catch { /* The journal is optional on read-only or full disks. */ }
      finally { await unlink(temp).catch(()=>{}); }
    }
  }

  private save(path:string,entry?:RecordEntry) {
    if (entry) this.entries.set(path,entry);
    else this.entries.delete(path);
    this.journal=this.journal.then(async()=>{
      await mkdir(this.directory,{recursive:true});
      // Prefix the delimiter so a truncated final record cannot swallow the next write.
      await appendFile(this.file,"\n"+JSON.stringify([path,entry]));
    }).catch(()=>{});
    return this.journal;
  }

  // A scene holds a lease across geometry, textures, animations and LOD reads.
  // Nested/concurrent previews delay checks until the last lease is released.
  begin() {
    this.active++;
    if (this.timer) clearTimeout(this.timer);
    this.timer=undefined;
    return ()=>{this.active--;this.schedule();};
  }

  private schedule() {
    if (this.active || this.timer || this.checking || !this.queued.size) return;
    this.timer=setTimeout(()=>{this.timer=undefined;void this.verify();},100);
    this.timer.unref();
  }

  async verify() {
    if (this.active) return;
    if (!this.checking) this.checking=(async()=>{
      while (!this.active && this.queued.size) {
        const [key,check]=this.queued.entries().next().value;
        this.queued.delete(key);
        await check().catch(()=>{});
      }
    })().finally(()=>{this.checking=undefined;this.schedule();});
    await this.checking;
  }

  blur(path:string,baked?:TextureHint) {
    const entry=this.entries.get(path);
    const hint=(ref?:Ref)=>baked && (!ref || ref.hash===baked.hash) ? baked.blur : ref?.blur;
    if (entry?.shape && "maps" in entry.shape) {
      const slots=Object.keys(entry.shape.maps);
      for (const slot of ["_Texture1","_MainTex","_BaseMap","_BaseColorMap"]) {
        const index=slots.indexOf(slot);
        if (index===-1) continue;
        const blur=hint(entry.refs[index]);
        if (blur) return blur;
      }
    }
    return hint(entry?.refs[0]);
  }

  meshPreview(path:string,seed?:string,baked?:MeshHint,stamp?:string) {
    const entry=this.entries.get(path);
    if (stamp && entry?.stamp!==stamp) return;
    const ref=entry?.refs[0];
    if (!ref || ref.hash===seed && baked) return baked;
    return ref.lod;
  }

  async geometry<T extends Geometry>(path:string,stamp:string,read:()=>Promise<T>,seed?:string,invalidate?:()=>void,
    previews?:Record<string,MeshHint>) {
    const value=await this.load<T>({path,stamp,format:"geometry",read,invalidate,seed:seed && {stamp,refs:[{hash:seed}]},
      split:async value=>({chunks:[{value,hash:geometryHash(value)}]}),restore:values=>values[0] as T});
    const entry=this.entries.get(path),ref=entry?.refs[0];
    if (value && ref && entry.stamp===stamp && !ref.lod && !previews?.[ref.hash] && this.meshes.enabled) {
      // Fit only after the scene settles. Do not retain an entire scene for this.
      const weak=new WeakRef(value);
      this.queued.set("lod:"+path,async()=>{
        if (this.entries.get(path)!==entry || !this.meshes.enabled) return;
        const data=weak.deref() ?? await this.meshes.get<Geometry>(["geometry",ref.hash],async()=>undefined);
        if (!data || this.entries.get(path)!==entry || !this.meshes.enabled) return;
        const lod=meshHint(data);
        if (lod) await this.save(path,{...entry,refs:[{hash:ref.hash,lod}]});
      });
      this.schedule();
    }
    return value;
  }

  pixels<T extends Pixels>(path:string,stamp:string,read:()=>Promise<T>,invalidate?:()=>void) {
    return this.load<T>({path,stamp,format:"png",read,invalidate,
      split:async pixels=>({chunks:[{pixels,...textureHint(pixels,this.textures)}]}),
      restore:(values,entry)=>decoded(this.textures,entry.refs[0].hash,values[0] as string) as unknown as T});
  }

  png(image:Pixels,hash:string) {
    return this.textures.get(["png",hash],()=>encodePixels(image));
  }

  stock(path:string,stamp:string,read:()=>Promise<StockTexture>,seed?:TextureHint & {name?:string},invalidate?:()=>void) {
    return this.load<StockTexture>({path,stamp,format:"png",read,invalidate,split:value=>splitImages(value,this.textures,seed),
      restore:(values,entry)=>restoreImages(this.textures,values as string[],entry),
      // A material still needs its own shader, map slots and values.
      seed:seed?.name==null ? undefined : {stamp,refs:[{hash:seed.hash,blur:seed.blur,collision:seed.collision}],shape:{name:seed.name,png:""}}});
  }

  private async load<T>(request:Request<T>) {
    const cache=request.format==="geometry" ? this.meshes : this.textures;
    if (!this.file || !cache.enabled) return request.read();
    this.latest.set(request.path,request.stamp);
    const key=JSON.stringify([request.path,request.stamp]);
    const pending=this.reads.get(key);
    if (pending) return pending as Promise<T>;
    const release=this.begin();
    const load=this.resolve(cache,request);
    this.reads.set(key,load);
    try { return await load; }
    finally {this.reads.delete(key);release();}
  }

  private async resolve<T>(cache:AssetCache,request:Request<T>) {
    await this.ready;
    const {path,stamp,format}=request;
    const previous=this.entries.get(path);
    // A known changed file always wins over the shipped prediction.
    const entry=previous ? (previous.stamp===stamp ? previous : undefined) : request.seed;
    // If two predicted aliases arrive together on a cold disk, let the first
    // decode finish. A wrong prediction falls through to the real source.
    const ref=entry?.refs.length===1 ? entry.refs[0] : undefined;
    if (ref) {
      // Distinct content within a 4×3 bucket must neither wait on nor alias
      // the first request. Older journals and meshes have just an exact key.
      const key=format+":"+(ref.collision ?? ref.hash);
      const group=this.predictions.get(key) ?? new Map<string,Promise<unknown>>();
      const pending=group.get(ref.hash);
      if (pending) await pending.catch(()=>{});
      else {
        const work=this.lookup(cache,request,previous,entry);
        group.set(ref.hash,work);
        this.predictions.set(key,group);
        try {return await work;}
        finally {
          group.delete(ref.hash);
          if (!group.size) this.predictions.delete(key);
        }
      }
    }
    return this.lookup(cache,request,previous,entry);
  }

  private async lookup<T>(cache:AssetCache,request:Request<T>,previous:RecordEntry,entry:RecordEntry) {
    const {path,stamp,format}=request;
    if (entry) {
      const values=await Promise.all(entry.refs.map(ref=>cache.get([format,ref.hash],async()=>undefined)));
      if (values.every(v=>v!==undefined)) {
        try {
          const result=request.restore(values,entry);
          let alias=!previous || entry.alias;
          for (const ref of entry.refs) {
            const id=format+":"+ref.hash;
            if (!this.owners.has(id)) this.owners.set(id,path);
            else if (this.owners.get(id)!==path) alias=true;
          }
          if (alias && this.latest.get(path)===stamp && this.verified.get(path)!==stamp) {
            this.queued.set(path,async()=>{
              if (this.latest.get(path)!==stamp || this.entries.get(path)!==previous || !cache.enabled) return;
              await this.readSource(cache,request,previous,entry);
            });
          }
          return result;
        } catch { /* Discard invalid registry metadata and decode the source. */ }
      }
    }
    return this.readSource(cache,request,previous);
  }

  private async readSource<T>(cache:AssetCache,request:Request<T>,previous:RecordEntry,prediction?:RecordEntry) {
    const {path,stamp,format}=request;
    const value=await request.read();
    if (value==null) {
      if (prediction && this.latest.get(path)===stamp && this.entries.get(path)===previous) {
        request.invalidate?.();
        await this.save(path,undefined);
      }
      return value;
    }
    const {chunks,shape}=await request.split(value);
    let alias=false;
    const values=[];
    for (const {hash,value:payload,pixels} of chunks) {
      const id=format+":"+hash;
      if (pixels && !cache.recall("rgba:"+hash)) cache.remember("rgba:"+hash,pixels,pixels.data.byteLength);
      if (!this.owners.has(id)) this.owners.set(id,path);
      else if (this.owners.get(id)!==path) alias=true;
      // Concurrent cold loads converge on one write and a single JS object.
      let write=this.writes.get(id);
      if (!write) {
        write=cache.get([format,hash],async()=>payload ?? encodePixels(pixels)).finally(()=>this.writes.delete(id));
        this.writes.set(id,write);
      }
      values.push(await write);
    }
    const refs=chunks.map(({hash,blur,collision})=>({hash,blur,collision}));
    const sameContent=prediction?.refs.length===refs.length && refs.every((ref,i)=>ref.hash===prediction.refs[i].hash);
    if (sameContent && format==="geometry" && prediction.refs[0]?.lod) Object.assign(refs[0],{lod:prediction.refs[0].lod});
    const entry={stamp,refs,shape,alias:alias || !!sameContent};
    if (cache.enabled && this.latest.get(path)===stamp && this.entries.get(path)===previous) {
      if (prediction && (JSON.stringify(prediction.refs)!==JSON.stringify(refs) ||
        JSON.stringify(prediction.shape)!==JSON.stringify(shape))) request.invalidate?.();
      this.verified.set(path,stamp);
      if (JSON.stringify(previous)!==JSON.stringify(entry)) await this.save(path,entry);
    }
    return request.restore(values,entry);
  }
}
