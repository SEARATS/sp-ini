import { spawn, ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { stat } from "node:fs/promises";
import * as path from "node:path";
import { PNG } from "pngjs";
import { parse, IniEntry } from "./ini";
import { Materials, diffusePreview, imageMarkdown } from "./materials";
import { parseObj } from "./meshes";
import { meshHover } from "./mesh-hover";
import type {ParticleSystemData} from "./entity-particles";

type StockImage = { name: string, png: string };
type StockMaterial = { shader: string, floats: Record<string,number>, maps: Record<string, StockImage> };
export interface StockMeshNode {
  path:string; name:string; parent:number; drawable:boolean;
  position:[number,number,number]; scale:[number,number,number]; quaternion:[number,number,number,number];
}
export function stockMeshNode(nodes:StockMeshNode[],name:string) {
  return nodes.find(node=>node.path===name) ?? (nodes[0]?.name===name ? nodes[0] : undefined);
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
type StockTypes = { MeshInventoryPage:{models:StockTypes["MeshInventory"];total:number;next:number|null}, MeshGeometry:{positions:string;uvs:string;normals?:string}, MaterialDiffuse:StockMaterial, MeshHierarchy:StockMeshNode[], MeshInventory:Record<string,{root:string;sizes:Record<string,number|null>;simple?:Record<string,true|string>;shapes?:Record<string,[string,number[],number?,string?]>}>, MeshSurface:{shaders?:Pick<StockMaterial,"shader"|"floats">[];images:(StockImage|null)[];counts:number[]}, MeshExists:boolean, MeshOwners:string[], Mesh: {obj: string}, Material: StockMaterial, Texture2D: StockImage, ResourceTexture: StockImage, ParticlePrefab:ParticleSystemData[] };

export class StockAssets {
  directory?: string;
  previewCache?:import("./preview-cache").PreviewCache;
  private stamp = "";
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

  async read<K extends keyof StockTypes>(kind: K, name: string, scope: string, fullTextures=false): Promise<StockTypes[K] | undefined> {
    const directory = this.directory;
    if (!directory || !name || /[\r\n]/.test(name)) return;
    const stamps = await Promise.all(["resources.assets", "resources.assets.resS", "globalgamemanagers"].map(async file => {
      const s = await stat(path.join(directory,file)).catch(() => undefined);
      return s && [s.mtimeMs,s.size].join("/");
    }));
    if (!stamps[0] || this.directory !== directory) return;
    const stamp = [directory,...stamps].join("|");
    if (stamp !== this.stamp) { this.close(); this.stamp = stamp; }
    const key = JSON.stringify([kind,name,scope,fullTextures]);
    if (!this.cache.has(key)) {
      const read=()=>{
        if (this.directory!==directory || this.stamp!==stamp) return Promise.resolve(undefined);
        const child=this.process || this.start(directory),id=++this.id;
        return new Promise<unknown>(resolve=>{
          // A full inventory reads every model before returning one response.
          const timer=setTimeout(()=>{if (this.process===child) this.close();},kind==="MeshInventory" || kind==="MeshInventoryPage"?300000:90000);
          this.pending.set(id,value=>{clearTimeout(timer);resolve(value);});
          child.stdin.write(JSON.stringify({id,kind,name,scope,fullTextures})+"\n");
        });
      };
      const persist=this.previewCache && ["MeshGeometry","MeshInventoryPage","MeshInventory","MeshHierarchy","MaterialDiffuse","MeshSurface"].includes(kind);
      const result=persist ? (kind === "MaterialDiffuse" || kind === "MeshSurface" ? this.previewCache.textures : this.previewCache.meshes).get([kind==="MeshInventoryPage"?"stock-inventory-page-v3":kind==="MeshInventory"?"stock-inventory-v5":kind==="MeshSurface"?"stock-surface-v2":kind==="MaterialDiffuse"?"stock-material-v2":"stock-preview-v1",stamp,key],read) : read();
      if (this.cache.size >= 18) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(key, result);
      if (kind==="MeshInventoryPage") void result.then(value=>{
        if (!value && this.cache.get(key)===result) this.cache.delete(key);
      });
    }
    return await this.cache.get(key) as StockTypes[K];
  }
}

const decode = (image: StockImage) => PNG.sync.read(Buffer.from(image.png, "base64"));
const field = (section, name: string) => section?.keys.find(k => k.name.toLowerCase() === name)?.value;
export const materialDoc = (m: Pick<StockMaterial,"shader"|"floats">) => parse(["[Shader]", "Path=" + m.shader, "[Properties]",
  ...Object.entries(m.floats).map(([k,v]) => k+"="+v)].join("\n"));

export async function stockDiffuse(stock: StockAssets, name: string, scope: string, fullTextures=false) {
  const m = await stock.read("MaterialDiffuse",name,scope,fullTextures);
  if (!m) return;
  const terrainDecal=m.shader==="Nils/Terrain/Terrain Decal";
  const diffuse=(terrainDecal && m.maps._Texture1) || m.maps._MainTex || m.maps._BaseMap || m.maps._BaseColorMap;
  if (diffuse) return terrainDecal ? decode(diffuse) : diffusePreview(decode(diffuse),materialDoc(m));
}

export function resolvedDiffuse(stock: StockAssets, materials: Materials, catalog, loose, name: string, scope: string) {
  return catalog.withPacked(loose,()=>materials.diffuse(loose,catalog).catch(()=>undefined),
    async()=>name && !/\.(ini|mat)$/i.test(name) ? stockDiffuse(stock,name,scope,materials.fullTextures) : undefined);
}

export async function stockHover(stock: StockAssets, materials: Materials, doc: ReturnType<typeof parse>, uri: string,
    entry: IniEntry, catalog, images: boolean, meshScope?:string) {
  if (!entry?.value || /\.(ini|obj|fbx|png|jpe?g)$/i.test(entry.value)) return;
  const models = doc.sections.find(s => /^models$/i.test(s.name));
  const folder = field(models,"resourcesfolder") || "";
  const matKey = /^resourcesmesh$/i.test(entry.name) ? "resourcesmaterial" : "material";
  const matEntry = meshScope ? entry.section?.keys.find(k => k.name.toLowerCase() === matKey) : entry;
  const matName = matEntry?.value;
  const matScope = path.posix.join(field(entry.section,"resourcesmaterialfolder") || folder, matName || "");
  if (meshScope) {
    const asset=await stock.read("Mesh",entry.value,meshScope);
    if (!asset) return;
    const model = parseObj(asset.obj), obj = model.objects[0];
    if (!obj) return;
    if (!images) return {contents:{kind:"plaintext" as const,value:obj.name + " · " + obj.faces.length + " faces"}};
    const textures = new Map();
    const loose = materials.materialFile(matEntry,doc,uri,catalog);
    const image = await resolvedDiffuse(stock,materials,catalog,loose,matName,matScope);
    if (image) textures.set("",image);
    return meshHover(model,obj,textures);
  }
  if (/^(resourcesmaterial|material)$/i.test(entry.name)) {
    const m = await stock.read("Material",matName,matScope);
    if (!m) return;
    const maps = Object.entries(m.maps).map(([name,image]) => ({key:{name,value:image.name}}));
    if (!images) return {contents:{kind:"plaintext" as const,value:[matName,...maps.map(v=>v.key.value)].join("\n")}};
    return materials.render(matName, materialDoc(m), maps,
      new Map(Object.entries(m.maps).map(([k,image]) => [k.toLowerCase(),decode(image)])));
  }
  if (images && /^textures$/i.test(entry.section?.name)) {
    const asset = await stock.read("Texture2D",path.posix.basename(entry.value),entry.value);
    if (asset) return {contents:{kind:"markdown" as const,value:imageMarkdown("Texture",decode(asset))}};
  }
}
