import { spawn, ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { stat } from "node:fs/promises";
import * as path from "node:path";
import { stockPixels as decode } from "./resource-registry";
import { stockIndex,stockScope } from "./stock-index";
import { parse } from "./ini";
import { Materials, diffusePreview } from "./materials";
import type {ParticleSystemData} from "./entity-particles";

type StockImage = { name: string, png: string };
export type StockReuse=Record<string,{topology:string;triangles:number;exact?:string}|null>;
type StockMaterial = { shader: string, references?:Record<string,string>, floats: Record<string,number>, maps: Record<string, StockImage> };
export interface StockMeshNode {
  path:string; name:string; parent:number; drawable:boolean;
  position:[number,number,number]; scale:[number,number,number]; quaternion:[number,number,number,number];
}
export function stockMeshNode(nodes:StockMeshNode[],name:string) {
  return nodes.find(node=>node.path===name) ?? (nodes[0]?.name===name ? nodes[0] : undefined);
}
// Instantiated meshes keep their world scale when parented. An explicit
// INI Scale is local and bypasses this conversion.
export function localMeshScale(scale:StockMeshNode["scale"],parent:StockMeshNode["scale"]) {
  return scale.map((v,i)=>parent[i] ? v/parent[i] : v) as StockMeshNode["scale"];
}
// Keep a hierarchy for the duration of a build, even if geometry reads evict it
// from the stock reader's small request cache.
export function stockHierarchies(stock:StockAssets) {
  const roots=new Map<string,Promise<StockMeshNode[]>>();
  return (stem:string)=>{
    if (!roots.has(stem)) roots.set(stem,stock.read("MeshHierarchy","*",stem).then(nodes=>nodes ?? []));
    return roots.get(stem);
  };
}
type StockTypes = { MeshReuse:StockReuse, MeshInventoryPage:{models:StockTypes["MeshInventory"];total:number;next:number|null}, MeshGeometry:{positions:string;uvs:string;normals?:string}, MaterialDiffuse:StockMaterial, MeshHierarchy:StockMeshNode[], MeshInventory:Record<string,{root:string;sizes:Record<string,number|null>;simple?:Record<string,true|string>;shapes?:Record<string,[string,number[],number?,string?]>}>, MeshSurface:{shaders?:Pick<StockMaterial,"shader"|"floats">[];images:(StockImage|null)[];counts:number[]}, MeshExists:boolean, MeshOwners:string[], Mesh: {obj: string}, Material: StockMaterial, Texture2D: StockImage, ResourceTexture: StockImage, ParticlePrefab:ParticleSystemData[] };

const previewVersions:Partial<Record<keyof StockTypes,string>>={
  MeshInventoryPage:"stock-inventory-page-v3",MeshInventory:"stock-inventory-v5",
  MeshSurface:"stock-surface-v3",MaterialDiffuse:"stock-material-v3",
  MeshHierarchy:"stock-preview-v2",MeshGeometry:"stock-preview-v2"
};

export class StockAssets {
  directory?: string;
  previewCache?:import("./preview-cache").PreviewCache;
  private stamp = "";
  private index?:Awaited<ReturnType<typeof stockIndex>>;

  private resourcePath(kind:string,name:string,scope:string) {
    return JSON.stringify(["stock",this.directory,kind,stockScope(scope),name]);
  }

  private hint(kind:string,scope:string) {
    const key=stockScope(scope);
    if (kind==="MaterialDiffuse") {
      const row=this.index?.materials[key];
      if (row?.length===2) return {blur:row[0],hash:row[1]};
    } else if (kind==="Texture2D" || kind==="ResourceTexture") {
      const row=this.index?.textures[key];
      if (row?.length===4) return {name:row[0],blur:row[1],hash:row[kind==="Texture2D"?3:2]};
    }
  }

  placeholder(kind:"MaterialDiffuse"|"Texture2D"|"MeshSurface",name:string,scope:string) {
    const baked=this.hint(kind,scope);
    return this.previewCache?.resources.blur(this.resourcePath(kind,name,scope),baked) ?? baked?.blur;
  }
  private process?: ChildProcessWithoutNullStreams;
  private id = 0;
  private pending = new Map<number, (value: unknown) => void>();
  private cache = new Map<string, Promise<unknown>>();

  close() {
    this.process?.kill();
    this.process = undefined;
    this.pending.forEach(resolve => resolve(undefined));
    this.pending.clear();
    this.cache.clear();
    this.index=undefined;
    this.stamp="";
  }

  private start(directory: string) {
    const child = spawn(path.resolve(__dirname, "../dist/stock-reader", process.platform === "win32" ? "stock-reader.exe" : "stock-reader"),
      [directory], {windowsHide: true, stdio: "pipe"});
    this.process = child;
    const stop = () => { if (child === this.process) this.close(); };
    child.on("error", stop);
    child.on("exit", stop);
    child.stdin.on("error", stop);
    child.stderr.resume();
    createInterface({input: child.stdout}).on("line", line => {
      if (child !== this.process) return;
      try {
        const {id, value} = JSON.parse(line);
        this.pending.get(id)?.(value);
        this.pending.delete(id);
      } catch { stop(); }
    });
    return child;
  }

  // The first card can arrive before any archive request starts the reader.
  async prepare(useIndex=false) {
    const directory = this.directory;
    if (!directory) return;
    const stamps = await Promise.all(["resources.assets", "resources.assets.resS", "globalgamemanagers"].map(async file => {
      const s = await stat(path.join(directory,file)).catch(() => undefined);
      return s && [s.mtimeMs,s.size].join("/");
    }));
    if (!stamps[0] || this.directory !== directory) return;
    const stamp = [directory,...stamps].join("|");
    if (stamp !== this.stamp) { this.close(); this.stamp = stamp; }
    if ((useIndex || this.previewCache?.directory) && !this.index) {
      const index=await stockIndex(stamps.map(s=>Number(s?.split("/")[1])));
      if (this.stamp!==stamp) return;
      this.index=index;
    }
    return {stamp,stamps,directory};
  }

  async starterLists() {
    if (await this.prepare(true)) return this.index?.gallery;
  }

  bakedPreview(digest:string | undefined) {
    return digest ? this.index?.previews?.[digest] : undefined;
  }

  meshPreview(name:string,scope:string) {
    const key=stockScope(scope);
    const known=this.previewCache?.resources.meshDigest(this.resourcePath("MeshGeometry",name,scope));
    const hint=this.bakedPreview(known ?? this.index?.meshes[key]?.[name]);
    if (hint) return {hint,scale:this.index?.scales?.[key]?.[name] ?? [1,1,1] as StockMeshNode["scale"]};
  }

  async read<K extends keyof StockTypes>(kind: K, name: string, scope: string): Promise<StockTypes[K] | undefined> {
    if (!name || /[\r\n]/.test(name)) return;
    const ready=await this.prepare();
    if (!ready || ready.stamp!==this.stamp) return;
    const {directory,stamp,stamps}=ready;
    const key = JSON.stringify([kind,name,scope]);
    if (!this.cache.has(key)) {
      const read=()=>{
        if (this.directory!==directory || this.stamp!==stamp) return Promise.resolve(undefined);
        const child=this.process || this.start(directory),id=++this.id;
        return new Promise<unknown>(resolve=>{
          // A full inventory reads every model before returning one response.
          const timer=setTimeout(()=>{if (this.process===child) this.close();},kind==="MeshInventory" || kind==="MeshInventoryPage"?300000:90000);
          this.pending.set(id,value=>{clearTimeout(timer);resolve(value);});
          child.stdin.write(JSON.stringify({id,kind,name,scope})+"\n");
        });
      };
      // Direct texture overrides otherwise start the archive reader even
      // when every mesh and material on the page is already cached.
      const resources=this.previewCache?.resources,scopeKey=stockScope(scope);
      const pathKey=this.resourcePath(kind,name,scope);
      const version=(previewVersions[kind]??"stock-preview-v1")+":"+stamps.join("|");
      const invalidate=()=>{if (this.cache.get(key)===result) this.cache.delete(key);};
      let result:Promise<unknown>;
      if (resources && kind==="MeshGeometry") {
        result=resources.geometry(pathKey,version,read as ()=>Promise<StockTypes["MeshGeometry"]>,
          this.index?.meshes[scopeKey]?.[name],invalidate);
      } else if (resources && ["MaterialDiffuse","Material","MeshSurface","Texture2D","ResourceTexture"].includes(kind)) {
        const seed=this.hint(kind,scopeKey);
        result=resources.stock(pathKey,version,read as ()=>Promise<StockImage|StockMaterial|StockTypes["MeshSurface"]>,seed,invalidate);
      } else if (this.previewCache && ["MeshInventoryPage","MeshInventory","MeshHierarchy","MeshExists"].includes(kind)) {
        result=this.previewCache.meshes.get([previewVersions[kind]??"stock-preview-v1",stamp,key],read);
      } else result=read();
      if (this.cache.size >= 18) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(key, result);
      if (kind==="MeshInventoryPage") void result.then(value=>{
        if (!value && this.cache.get(key)===result) this.cache.delete(key);
      });
    }
    return await this.cache.get(key) as StockTypes[K];
  }
}


export const materialDoc = (m: Pick<StockMaterial,"shader"|"floats">) => parse(["[Shader]", "Path=" + m.shader, "[Properties]",
  ...Object.entries(m.floats).map(([k,v]) => k+"="+v)].join("\n"));

export async function stockDiffuse(stock: StockAssets, name: string, scope: string) {
  const m = await stock.read("MaterialDiffuse",name,scope);
  if (!m) return;
  const terrainDecal=m.shader==="Nils/Terrain/Terrain Decal";
  const diffuse=(terrainDecal && m.maps._Texture1) || m.maps._MainTex || m.maps._BaseMap || m.maps._BaseColorMap;
  if (diffuse) return terrainDecal ? decode(diffuse) : diffusePreview(decode(diffuse),materialDoc(m));
}

export function resolvedDiffuse(stock: StockAssets, materials: Materials, catalog, loose, name: string, scope: string) {
  return catalog.withPacked(loose,()=>materials.diffuse(loose,catalog).catch(()=>undefined),
    async()=>name && !/\.(ini|mat)$/i.test(name) ? stockDiffuse(stock,name,scope) : undefined);
}
