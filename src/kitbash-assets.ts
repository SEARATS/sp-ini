import type {ThumbnailProgress} from "./thumbnail-progress";
import stockBounds from "./kitbash-assembly-bounds.json";
import baked from "./kitbash-stock-index.json";
import {assemblyMembers,assemblyTransform,meshAssembly} from "./kitbash-assemblies";
import {proportions,type MeshProfile} from "./kitbash-profile";
import {orientedDimensions,simpleShapeTags,simpleTags} from "./mesh-shape";
import {randomUUID,createHash} from "node:crypto";
import {hintSize,previewPixels,proxyPixels} from "./preview-blur";
import {PNG} from "pngjs";
import {geometryHash,pixelHash,previewBlur,stockPixels} from "./resource-registry";
import {parse,field} from "./ini";
import {type Catalog,type CatalogFile,normalize,uriKey} from "./catalog";
import {posix as path} from "node:path";
import * as jpeg from "jpeg-js";
import {readFile} from "node:fs/promises";
import {readFbx} from "./fbx-reader";
import {type MeshFiles} from "./meshes";
import {modelResources,resourceFiles} from "./model-resources";
import {siblingModels} from "./entity-resources";
import {partNode} from "./entity-viewer";
import {entityParts,type EntityScene} from "./entity-model";
import {entityDocument} from "./entity-selection";
import {hintSurface,type MeshHint} from "./lodhash";
import {Box3,Euler,Group,Matrix4,Quaternion,Vector3} from "three";
import {memberFrame} from "./kitbash-frame";
import {paintTexture,type Appearance} from "./entity-selection";
import {meshLibraryThumbnail,type ThumbnailSurface} from "./section-preview";
import {appearanceTexture,partDiffuse} from "./part-material";
import {diffusePreview,resize,type Materials} from "./materials";
import {localMeshScale,materialDoc,stockDiffuse,stockHierarchies,stockMeshNode,type StockAssets,type StockMeshNode} from "./stock-assets";
import {kitSections,rawMesh,resourceMeshKey,type KitPart} from "./kitbash-library";
import {kitMaterialKey,usesAirbaseRadarAtlas} from "./kitbash-material-key";

export type KitGeometry=EntityScene["geometry"][number] & {digest?:string};
type Assembly={scene:EntityScene;paint:Appearance};
const geometryBytes=(data:KitGeometry)=>data.positions.length+data.uvs.length+(data.normals?.length??0);
export interface KitAssetRequest {id:string;panel?:string;ticket?:number;appearanceTexture?:string;opaque?:boolean;kind:"lodAssembly"|"lodThumbnail"|"assemblyBounds"|"assemblyIni"|"subassembly"|"subassemblyGeometryThumbnail"|"subassemblyThumbnail"|"thumbnail"|"texturedThumbnail"|"geometry"|"texture"}
export interface KitGroup {start:number;count:number;slot:number}
export interface KitPaint {maps:(string|null)[];alpha:("opaque"|"cutout"|"blend")[];groups?:KitGroup[]}
interface SurfacePaint {dependencies?:string[];maps:Pick<PNG,"width"|"height"|"data">[];groups?:KitGroup[];error?:string}
export interface KitMember {
  blurHash?:string;
  owner:string; part:KitPart; chain:Pick<StockMeshNode,"position"|"quaternion"|"scale">[]; geometry:KitGeometry;
}
export interface KitAsset {lod?:{count:number;chars:number};cardBlur?:string;blurHash?:string;dependencies?:string[];dimensions?:number[];ini?:string;members?:KitMember[];image?:string;geometry?:KitGeometry;scale?:StockMeshNode["scale"];paint?:KitPaint;error?:string}

export function assemblyBoundsKey(parts:KitPart[],geometry=true) {
  const signature=parts.map(p=>[p.folder,p.root,p.mesh,p.assemblyPose,geometry?p.profile?.geometryId:undefined]);
  return createHash("sha256").update(JSON.stringify(signature)).digest("hex").slice(0,24);
}
// The pose key is available with the INI. Validate against the model digest
// once the packed inventory arrives so changed assets get remeasured.
export function stockAssemblyDimensions(parts:KitPart[],verify:boolean) {
  const row=(stockBounds as unknown as Record<string,[string,number[]]>)[assemblyBoundsKey(parts,false)];
  return row && (!verify || row[0]===assemblyBoundsKey(parts)) ? row[1] : undefined;
}
const floats=(encoded:string)=>{
  const bytes=Buffer.from(encoded,"base64");
  return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
};

function analyzeSample(sample:string) {
  const positions=floats(sample);
  const dimensions=orientedDimensions(positions);
  return {tags:simpleShapeTags(positions,dimensions),dimensions,geometryId:"triangles:"+createHash("sha256").update(sample).digest("hex")};
}

const stackByFingerprint=new Map(baked.groups.flatMap((keys,i)=>keys.map(key=>[key,i] as const)));

type InventoryChunk={entries:KitPart[];metrics:Record<string,{assemblyDimensions?:number[];meshSize?:number;pickCount:number;shapeTags?:string[];profile?:MeshProfile}>;more:boolean;progress?:number};

function assemblyChain(part:KitPart,scales:StockMeshNode["scale"][]) {
  const world:StockMeshNode["scale"]=[1,1,1];
  return part.assemblyPose.map(pose=>{
    const transform=assemblyTransform(pose);
    const scale=pose.scaleMember==null ? undefined : scales[pose.scaleMember];
    if (scale) transform.scale=localMeshScale(scale,world);
    for (let i=0;i<3;i++) world[i]*=transform.scale[i];
    return transform;
  });
}

export class KitAssets {
  private thumbs=new Map<string,KitAsset>();
  private readonly generation=randomUUID();
  private loading=new Map<string,Promise<KitGeometry>>();
  private paints=new Map<string,Promise<SurfacePaint>>();
  private pages:Promise<InventoryChunk>[]=[];
  private scan?:AsyncGenerator<InventoryChunk>;
  constructor(private catalog:Catalog,private meshes:MeshFiles,private materials:Materials,private stock:StockAssets) {}

  // INI owners are fixed once template expansion finishes. Inventory pages
  // append packed/loose entries only, so they don't invalidate these lookups.
  private ownersByUri?:Map<string,KitPart[]>;
  owners(uri:string) {
    if (!this.ownersByUri) {
      this.ownersByUri=new Map();
      for (const p of this.catalog.kitParts.values()) {
        if (p.origin) continue;
        if (!this.ownersByUri.has(p.uri)) this.ownersByUri.set(p.uri,[]);
        this.ownersByUri.get(p.uri).push(p);
      }
    }
    return this.ownersByUri.get(uri) ?? [];
  }

  private declaredMeshes?:Map<string,string[]>;
  private meshOwners() {
    if (!this.declaredMeshes) {
      this.declaredMeshes=new Map();
      for (const p of this.catalog.kitParts.values()) {
        if (p.origin) continue;
        const key=resourceMeshKey(p);
        if (!this.declaredMeshes.has(key)) this.declaredMeshes.set(key,[]);
        this.declaredMeshes.get(key).push(p.id);
      }
    }
    return this.declaredMeshes;
  }

  private resource(part:KitPart) {
    return modelResources(undefined,parse("[Models]\nResourcesFolder="+part.folder+"\nResourcesRoot="+part.root).sections[0])[0];
  }
  private async resolvedDonor(part:KitPart) {
    if (!part.primary?.root) return part;
    const primary={...part,...part.primary,primary:undefined},scope=this.resource(primary);
    const present=resourceFiles(this.catalog,scope).length ? await this.geometry(primary) :
      await this.stock.read("MeshExists",part.mesh,scope.stem);
    return present ? primary : part;
  }
  private async displayScale(part:KitPart,hierarchy=stockHierarchies(this.stock)) {
    if (part.scale) {
      const values=part.scale.split(",").map(Number);
      if (values.length===3 && values.every(Number.isFinite)) return values as StockMeshNode["scale"];
      return;
    }
    if (part.origin==="loose" || !this.stock.directory) return;
    const scope=this.resource(part);
    if (resourceFiles(this.catalog,scope).length) return;
    return stockMeshNode(await hierarchy(scope.stem),part.mesh)?.scale;
  }

  // One producer per catalog. Consumers can replay completed pages and a
  // closed panel leaves the iterator parked until somebody requests more.
  inventoryPage(index:number):Promise<InventoryChunk> {
    if (!Number.isSafeInteger(index) || index<0 || index>this.pages.length) throw Error("Invalid inventory page");
    if (this.pages[index]) return this.pages[index];
    const scan=this.scan??=this.scanInventory();
    const page=scan.next().then(result=>{
      if (result.done) throw Error("Inventory already complete");
      return result.value;
    }).catch(error=>{
      if (scan===this.scan) {this.pages=[];this.scan=undefined;}
      throw error;
    });
    this.pages.push(page);
    return page;
  }
  async modelInventory(_withSizes=true) {
    const entries:KitPart[]=[];
    for (let i=0;;i++) {
      const page=await this.inventoryPage(i);
      entries.push(...page.entries);
      if (!page.more) return {entries,metrics:page.metrics};
    }
  }
  private async *scanInventory():AsyncGenerator<InventoryChunk> {
    const declared=[...this.catalog.kitParts.values()].filter(p=>!p.origin);
    const known=this.meshOwners();
    let updates:InventoryChunk["metrics"]=Object.create(null);
    let parts:KitPart[]=[],lastFlush=Date.now(),progress:number;
    const flush=(more:boolean,metrics:InventoryChunk["metrics"]=updates):InventoryChunk=>{
      for (const p of parts) this.catalog.kitParts.set(p.id,p);
      const entries=parts;
      parts=[];updates=Object.create(null);lastFlush=Date.now();
      return {entries,metrics,more,progress};
    };
    const measurements=new Map<string,{assemblyDimensions?:number[];meshSize?:number;pickCount:number;shapeTags?:string[];profile?:MeshProfile}>();
    function add(part:KitPart,meshSize:number|null,pickCount:number,shapeTags?:string[],profile?:MeshProfile) {
      if (profile && profile.dimensions[0]>0 && profile.dimensions.every(Number.isFinite)) {
        part.profile=profile;
        shapeTags=[...(shapeTags ?? []),...proportions(profile.dimensions)];
      }
      if (shapeTags?.length) part.shapeTags=shapeTags;
      part.meshSize=meshSize??undefined;part.pickCount=pickCount;
      const key=resourceMeshKey(part);
      const meter={meshSize:part.meshSize,pickCount,...(part.shapeTags && {shapeTags:part.shapeTags}),...(part.profile && {profile:part.profile})};
      measurements.set(key,meter);
      for (const id of known.get(key)??[]) updates[id]=meter;
      if (!known.has(key) || part.mesh.includes("/")) parts.push(part);
    }
    if (this.stock.directory) {
      const shapeCache=new Map<string,ReturnType<typeof analyzeSample>>();
      let offset:number|null=0;
      while (offset!==null) {
        const page=await this.stock.read("MeshInventoryPage",String(offset),"");
        if (!page || (page.next!==null && !(page.next>offset))) throw Error("The stock reader could not list packed model meshes.");
        offset=page.next;
        progress=page.total ? (offset??page.total)/page.total : undefined;
        // Cache one batch per archive page. The ordered geometry samples alone
        // determine the result, even if model names or donor metadata change.
        const unique=new Set<string>();
        for (const {simple} of Object.values(page.models)) {
          for (const sample of Object.values(simple??{})) if (typeof sample==="string") unique.add(sample);
        }
        if (unique.size) {
          const samples=[...unique],digest=createHash("sha256");
          for (const sample of samples) digest.update(sample).update("\0");
          const build=async()=>samples.map(sample=>shapeCache.get(sample)??analyzeSample(sample));
          const cache=this.stock.previewCache?.meshes;
          const results=cache ? await cache.get(["shape-analysis-v1",digest.digest("hex")],build) : await build();
          samples.forEach((sample,i)=>shapeCache.set(sample,results[i]));
        }
        for (const [scope,{sizes,root,simple,shapes}] of Object.entries(page.models)) {
          const names=Object.keys(sizes),children=new Map<string,number>();
          for (const name of names) {
            let i=name.indexOf("/");
            while (i>=0) {
              const parent=name.slice(0,i);
              children.set(parent,(children.get(parent)??0)+1);
              i=name.indexOf("/",i+1);
            }
          }
          // A referenced transform can have children even if it has no renderer itself.
          for (const [mesh,count] of children) measurements.set(resourceMeshKey(rawMesh(scope,mesh)),{pickCount:1+count});
          measurements.set(resourceMeshKey(rawMesh(scope,root)),{pickCount:1+names.length});
          for (const mesh of names) {
            const sample=simple?.[mesh];
            const analyzed=typeof sample==="string" ? shapeCache.get(sample) : undefined;
            const shape=shapes?.[mesh];
            const profile=shape && {stackId:stackByFingerprint.get(shape[3]),triangles:shape[2],geometryId:analyzed?.geometryId ?? "stock:"+shape[0],dimensions:analyzed?.dimensions || shape[1].slice().sort((a,b)=>b-a)};
            add(rawMesh(scope,mesh),sizes[mesh],mesh===root?names.length:1+(children.get(mesh)??0),analyzed?.tags || (sample?simpleTags:undefined),profile);
          }
        }
        if (parts.length>=4000 || Date.now()-lastFlush>=1500) yield flush(true);
      }
    }
    for (const file of this.catalog.filesByUri.values()) {
      if (!/\.(obj|fbx)$/i.test(file.rel)) continue;
      // A Unity mirror can contain many source FBXs. Its manifest supplies the resource scopes.
      // Loose OBJ files are addressable directly by their relative resource path.
      let scope=file.rel.replaceAll("\\","/");
      if (/\.fbx$/i.test(scope)) {
        const resource=/^(?:.*\/)?Assets\/Resources\/(.+)\.fbx$/i.exec(scope);
        if (!resource) continue;
        scope=resource[1];
      }
      try {
        const model=await this.meshes.model(file);
        if (!model) continue;
        const names=new Set<string>();
        for (const object of model.objects) {
          if (!object.faces.length || names.has(object.name)) continue;
          names.add(object.name);
          const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
          for (const face of object.faces) for (const i of face.indices) {
            const v=model.vertices[i];
            if (v) for (let axis=0;axis<3;axis++) {
              low[axis]=Math.min(low[axis],v[axis]);high[axis]=Math.max(high[axis],v[axis]);
            }
          }
          const span=Math.max(...high.map((v,i)=>v-low[i]));
          const triangles=object.faces.reduce((n,f)=>n+Math.max(0,f.indices.length-2),0);
          let tags=triangles>0 && triangles<=32 ? simpleTags : undefined;
          const geometry=this.meshes.previewTriangles(model,object,false);
          if (!geometry) continue;
          const positions=tags && floats(geometry.positions);
          const oriented=positions && orientedDimensions(positions);
          if (oriented) tags=simpleShapeTags(positions,oriented);
          const dimensions=oriented || high.map((v,i)=>v-low[i]).sort((a,b)=>b-a);
          const geometryId="triangles:"+createHash("sha256").update(geometry.positions).digest("hex");
          add(rawMesh(scope,object.name,file),Number.isFinite(span)?span:null,1,tags,{geometryId,dimensions,triangles});
        }
      } catch { /* Other donors remain browsable if an individual asset is unreadable. */ }
      if (parts.length && Date.now()-lastFlush>=1200) yield flush(true);
    }
    const metrics:Record<string,{assemblyDimensions?:number[];meshSize?:number;pickCount:number;shapeTags?:string[];profile?:MeshProfile}>=Object.create(null);
    const totals=new Map<string,number>();
    for (const part of declared) {
      const value=measurements.get(resourceMeshKey(part)) ?? {pickCount:1};
      metrics[part.id]={...value};
      totals.set(part.uri,(totals.get(part.uri)??0)+value.pickCount);
    }
    for (const part of declared) if (part.role==="Body") metrics[part.id].pickCount=totals.get(part.uri);
    for (const part of declared) {
      if (part.source!=="Vanilla" || part.assembly?.members[0]?.id!==part.id) continue;
      const members=assemblyMembers(part,this.catalog.kitParts);
      if (members.length!==part.assembly.members.length) continue;
      const parts=members.map(({part:p})=>({...p,profile:metrics[p.id]?.profile}));
      metrics[part.id].assemblyDimensions=stockAssemblyDimensions(parts,true)??null;
    }
    yield flush(false,metrics);
  }

  private placeholder(part:KitPart,override?:string) {
    if (part.source!=="Vanilla" || usesAirbaseRadarAtlas(part) || !this.stock.placeholder) return;
    const texture=override || (part.diffuse && path.join(part.materialFolder,part.diffuse));
    if (texture) {
      const scope=texture.replace(/\.(png|jpe?g|tga|dds)$/i,"");
      return this.stock.placeholder("Texture2D",path.basename(scope),scope);
    }
    if (part.material) return this.stock.placeholder("MaterialDiffuse",part.material,path.join(part.materialFolder,part.material));
    return this.stock.placeholder("MeshSurface",part.mesh,this.resource(part).stem);
  }

  // Geometry cards must not wait for a texture read. The full paint pass
  // has a separate cache key and replaces these small, opaque UV maps.
  private hints=new Map<string,SurfacePaint>();
  private hintPaint(hash?:string,proxy=false):SurfacePaint | undefined {
    if (!hash) return;
    const key=proxy?"proxy:"+hash:hash;
    if (!this.hints.has(key)) {
      let paint:SurfacePaint;
      try {
        const data=Buffer.from(proxy ? proxyPixels(hash) : previewPixels(hash));
        paint={maps:[{data,width:hintSize,height:hintSize}]};
      } catch { /* Invalid hints fall back to the untextured geometry. */ }
      if (this.hints.size>=256) this.hints.delete(this.hints.keys().next().value);
      this.hints.set(key,paint);
    }
    return this.hints.get(key);
  }

  private override(part:KitPart,body:KitPart,paint:Appearance) {
    if (!part.origin) return paintTexture(paint,part.section.toLowerCase(),!!body.material && part.material.toLowerCase()===body.material.toLowerCase());
  }

  async assembly(id:string,load:()=>Promise<Assembly>) {
    const cache=this.meshes.previewCache.meshes,key=this.generation+"/assembly/"+id;
    const existing=cache.recall<Assembly>(key);
    if (existing) return existing;
    const result=await load();
    const body=this.catalog.kitParts.get(id);
    if (body && result?.scene.geometry.length) {
      const sections=new Map(this.owners(body.uri).map(p=>[p.section.toLowerCase(),p]));
      for (const node of result.scene.parts) {
        const part=sections.get(node.id);
        if (part && node.geometry!==undefined) {
          const hash=this.placeholder(part,this.override(part,body,result.paint));
          if (hash) node.blurHash=hash;
        }
      }
    }
    if (result?.scene.geometry.length) cache.remember(key,result,4096+result.scene.parts.length*512+
      result.scene.geometry.reduce((n,g)=>n+geometryBytes(g),0));
    return result;
  }

  async members(owners:KitPart[],cancelled:()=>boolean) {
    const members:KitMember[]=[];
    const geometry=new Map<string,KitGeometry>();
    const hierarchy=stockHierarchies(this.stock);
    for (const donor of owners) {
      if (cancelled()) break;
      const owner=await this.resolvedDonor(donor);
      const cache=this.meshes.previewCache.meshes,key=this.generation+"/members/"+owner.id;
      const existing=cache.recall<KitMember[]>(key);
      if (existing) {members.push(...existing);continue;}
      const start=members.length;
      const scope=this.resource(owner);
      if (owner.origin==="loose" || !this.stock.directory || resourceFiles(this.catalog,scope).length) continue;
      const nodes=await hierarchy(scope.stem);
      if (!nodes?.length) continue;
      const anchor=stockMeshNode(nodes,owner.mesh);
      if (!anchor) continue;
      for (const node of nodes) {
        if (!node.drawable || node===anchor) continue;
        const chain:KitMember["chain"]=[];
        let cursor=node;
        while (cursor && cursor!==anchor) {
          chain.unshift({position:cursor.position,quaternion:cursor.quaternion,scale:cursor.scale});
          cursor=nodes[cursor.parent];
        }
        if (!cursor || cancelled()) continue;
        const part=rawMesh(scope.stem,node.path);
        const data=geometry.get(part.id) ?? await this.geometry(part);
        if (!data) continue;
        geometry.set(part.id,data);
        this.catalog.kitParts.set(part.id,part);
        members.push({owner:owner.id,part,geometry:data,chain,blurHash:this.placeholder(part)});
      }
      if (!cancelled()) {
        const placed=members.slice(start);
        cache.remember(key,placed,256+placed.reduce((n,m)=>n+512+geometryBytes(m.geometry),0));
      }
    }
    return members;
  }

  private async geometry(part:KitPart) {
    const key=this.generation+JSON.stringify([part.origin==="loose"?part.uri:"",part.folder,part.root,part.mesh]);
    const cache=this.meshes.previewCache.meshes,hit=cache.recall<KitGeometry>(key);
    if (hit) return hit;
    if (!this.loading.has(key)) {
      this.loading.set(key,this.load(part).then(data=>{
        if (!data) return;
        const result={...data,digest:geometryHash(data)};
        cache.remember(key,result,geometryBytes(data));
        return result;
      }).finally(()=>this.loading.delete(key)));
    }
    return this.loading.get(key);
  }

  private async load(part:KitPart):Promise<KitGeometry> {
    if (part.origin==="loose") {
      const file=this.catalog.filesByUri.get(uriKey(part.uri));
      const lookup=file && await this.meshes.previewSource(file);
      return lookup?.(part.mesh,/\.obj$/i.test(file.rel));
    }
    const resource=this.resource(part);
    for (const {file} of resourceFiles(this.catalog,resource)) {
      const files=/\.(obj|fbx)$/i.test(file.rel) ? [file] : await siblingModels(file);
      for (const source of files) {
        if (!/\.(obj|fbx)$/i.test(source.rel)) continue;
        const lookup=await this.meshes.previewSource(source);
        const data=await lookup?.(part.mesh,resource.mirrorObjX && /\.obj$/i.test(source.rel));
        if (data) return data;
      }
    }
    return this.stock.read("MeshGeometry",part.mesh,resource.stem);
  }

  // LOD meshes can have an empty prefab renderer because the ship INI supplies the material.
  private lodDonor(part:KitPart) {
    if (!part.origin || !/_lod\d+$/i.test(part.mesh)) return;
    const key=resourceMeshKey({...part,mesh:part.mesh.replace(/_lod\d+$/i,"")});
    let donor:KitPart;
    for (const id of this.meshOwners().get(key)??[]) {
      const candidate=this.catalog.kitParts.get(id);
      if (!candidate.material || donor && (candidate.material!==donor.material ||
        candidate.materialFolder!==donor.materialFolder || candidate.diffuse!==donor.diffuse)) return;
      donor=candidate;
    }
    return donor;
  }

  private stockBindings?:Map<string,KitPart[]>;
  private async alternateMaterial(part:KitPart) {
    if (part.origin!=="packed" || part.material || part.diffuse) return;
    const keys=(p:KitPart)=>{
      const folder=normalize(p.folder),name=p.mesh.split(/[\\/]/).at(-1).toLowerCase();
      const local=folder+":"+name.replace(/_\d+$/,"_#");
      return [local,"collection:"+folder.split("/")[0]+":"+name];
    };
    if (!this.stockBindings) {
      this.stockBindings=new Map();
      for (const p of this.catalog.kitParts.values()) {
        if (p.origin || p.source!=="Vanilla" || !p.material) continue;
        for (const key of keys(p)) {
          if (!this.stockBindings.has(key)) this.stockBindings.set(key,[]);
          this.stockBindings.get(key).push(p);
        }
      }
    }
    const [local,standalone]=keys(part);
    const root=part.root.toLowerCase();
    const name=part.mesh.split("/").at(-1).toLowerCase();
    for (const key of name===root || name.startsWith(root+"_") ? [local,standalone] : [local]) {
      const matches=this.stockBindings.get(key);
      if (!matches?.length) continue;
      const first=matches[0];
      if (matches.some(p=>p.material!==first.material || p.materialFolder!==first.materialFolder || p.diffuse!==first.diffuse)) continue;
      // Numbered siblings can use different atlases. Require identical UVs for that fallback.
      if (first.mesh!==part.mesh || (key===standalone && name!==root)) {
        const [a,b]=await Promise.all([this.geometry(first),this.geometry(part)]);
        if (!a?.uvs || a.uvs!==b?.uvs) continue;
      }
      return this.paint(first);
    }
    // Standalone stock models often ship with a matching sibling material but no renderer binding.
    if (name===root && normalize(part.folder).split("/").filter(Boolean).at(-1)===root) {
      const material=root+"_mat";
      const image=await stockDiffuse(this.stock,material,path.join(part.folder,material));
      if (image) return {maps:[image]};
    }
  }

  private partDocument(part:KitPart) {
    return parse("[Models]\nResourcesFolder="+part.folder+"\n[Part]\nResourcesMaterialFolder="+part.materialFolder+
        "\nMaterial="+part.material+"\nMaterialTextureDiffuse="+part.diffuse);
  }

  private async appearance(part:KitPart, override:string) {
    const image=await appearanceTexture(override,this.catalog,this.materials,this.stock);
    if (!image || !part.material) return image;
    const doc=this.partDocument(part);
    const file=this.materials.materialFile(field(doc.sections[1],"material"),doc,part.uri,this.catalog);
    return this.materials.tintAppearance(image,file,this.catalog);
  }

  private async surface(part:KitPart):Promise<SurfacePaint> {
    const dependencies=new Set<string>();
    const reader=this.materials.forPreview(uri=>dependencies.add(uri),this.meshes.previewCache);
    if (part.material || part.diffuse) {
      const doc=this.partDocument(part);
      const {image,missing}=await partDiffuse(field(doc.sections[1],"material"),doc,part.uri,this.catalog,reader,this.stock);
      if (image) return {maps:[image],dependencies:[...dependencies],error:missing && "Missing override: "+missing};
    }
    const resource=this.resource(part);
    const file=part.origin==="loose" ? this.catalog.filesByUri.get(uriKey(part.uri)) : resourceFiles(this.catalog,resource)[0]?.file;
    if (file && /\.obj$/i.test(file.rel)) {
      const model=await this.meshes.model(file),object=model?.objects.find(o=>o.name===part.mesh && o.faces.length);
      if (object) {
        const images=await reader.objTextures(file,model,object,this.catalog);
        if (images.size) {
          const slots=[...new Set<string>(object.faces.map(f=>f.material))],groups:KitGroup[]=[];
          let start=0;
          for (const f of object.faces) {
            let count=0;
            for (let j=1;j+1<f.indices.length;j++)
              if ([0,j,j+1].every(k=>model.vertices[f.indices[k]])) count+=3;
            if (!count) continue;
            const slot=slots.indexOf(f.material),last=groups.at(-1);
            if (last?.slot===slot) last.count+=count;else groups.push({slot,start,count});
            start+=count;
          }
          return {maps:slots.map(name=>images.get(name)),groups,dependencies:[...dependencies]};
        }
      }
    } else if (file && /\.fbx$/i.test(file.rel)) {
      const scene=readFbx(await readFile(file.full),"preview");
      const node=scene.nodes.find(n=>n.mesh>=0 && (n.name===part.mesh || scene.meshes[n.mesh].name===part.mesh));
      if (node?.materials.length===1) {
        const binding=scene.materials[node.materials[0]],bytes=binding?.content && Buffer.from(binding.content);
        if (bytes?.length>=8 && bytes.readUInt32BE(0)===0x89504e47) return {maps:[resize(PNG.sync.read(bytes),384)]};
        if (bytes?.length>=2 && bytes.readUInt16BE(0)===0xffd8) return {maps:[resize(jpeg.decode(bytes,{useTArray:false}),384)]};
        if (binding?.path) {
          const rel=normalize(path.join(path.dirname(file.rel),binding.path.replaceAll("\\","/")));
          const tex=this.catalog.ordered(this.catalog.assets.get(rel) ?? [])[0]?.file;
          const image=tex && await reader.texture(tex);
          if (image) return {maps:[image],dependencies:[...dependencies]};
        }
      }
    } else {
      const surface=await this.stock.read("MeshSurface",part.mesh,resource.stem);
      if (surface?.images.some(Boolean)) {
        let start=0;
        const groups=surface.counts.map((count,slot)=>{const group={start,count,slot};start+=count;return group;});
        return {maps:surface.images.map((image,i)=>{
          if (!image) return null;
          const pixels=stockPixels(image), settings=surface.shaders?.[i];
          return settings?.shader==="Nils/Terrain/Terrain Decal" ? pixels : diffusePreview(pixels,settings && materialDoc(settings));
        }),groups};
      }
    }
    const donor=this.lodDonor(part);
    if (donor) return this.paint(donor);
    return await this.alternateMaterial(part) ?? {maps:[],error:"Diffuse texture unavailable."};
  }
  private paint(part:KitPart) {
    const key=kitMaterialKey(part);
    if (!this.paints.has(key)) {
      if (this.paints.size>=24) this.paints.delete(this.paints.keys().next().value);
      this.paints.set(key,this.surface(part).catch(()=>({maps:[],error:"Could not load the donor material."})));
    }
    return this.paints.get(key);
  }

  async assemblyThumbnail(body:KitPart,textured:boolean,load:()=>Promise<{scene:EntityScene;paint:Appearance}>,cancelled:()=>boolean,progress?:ThumbnailProgress):Promise<KitAsset> {
    const done=this.meshes.previewCache.resources.begin();
    try { return await this.renderAssembly(body,textured,load,cancelled,progress); }
    finally {done();}
  }

  private async renderAssembly(body:KitPart,textured:boolean,load:()=>Promise<Assembly>,cancelled:()=>boolean,progress?:ThumbnailProgress):Promise<KitAsset> {
    const key=JSON.stringify(["assembly",body.id,textured]);
    if (this.thumbs.has(key)) return this.thumbs.get(key);
    const result=await this.assembly(body.id,load);
    if (!result || cancelled()) return {};
    const {scene,paint}=result;
    const owners=this.owners(body.uri);
    const sections=new Map(owners.map(p=>[p.section.toLowerCase(),p]));
    const frames=new Map(scene.parts.map(p=>[p.id,partNode(p)]));
    for (const p of scene.parts) frames.get(p.parent)?.add(frames.get(p.id));
    const surfaces:ThumbnailSurface[]=[];
    const appearances=new Map<string,SurfacePaint>();
    const visible=new Set(scene.parts.filter(p=>p.visible).map(p=>p.id));
    const members=await this.members(owners.filter(p=>visible.has(p.section.toLowerCase())),cancelled);
    const total=members.length+scene.parts.filter(p=>p.visible && scene.geometry[p.geometry]).length;
    if (textured) progress?.work(0,total);
    const append=async (data:KitGeometry,frame:Group,part?:KitPart,blurHash?:string)=>{
      frame.updateWorldMatrix(true,false);
      let surface=textured ? undefined : this.hintPaint(blurHash);
      if (textured && part) {
        const override=this.override(part,body,paint);
        const key=override && JSON.stringify([override,kitMaterialKey(part)]);
        if (key && !appearances.has(key)) {
          const image=await this.appearance(part,override);
          appearances.set(key,image ? {maps:[image]} : undefined);
        }
        surface=appearances.get(key) ?? (usesAirbaseRadarAtlas(part) ? undefined : await this.paint(await this.resolvedDonor(part)));
      }
      surfaces.push({positions:floats(data.positions),world:frame.matrixWorld,uvs:surface && floats(data.uvs),paint:surface});
      if (textured) progress?.work(surfaces.length,total);
    };
    for (const p of scene.parts) {
      if (cancelled()) return {};
      if (p.visible && scene.geometry[p.geometry]) await append(scene.geometry[p.geometry],frames.get(p.id),sections.get(p.id),p.blurHash);
    }
    for (const member of members) {
      if (cancelled()) return {};
      const owner=this.catalog.kitParts.get(member.owner);
      const parent=frames.get(owner.section.toLowerCase());
      await append(member.geometry,memberFrame(parent,member.chain),member.part,member.blurHash);
    }
    if (cancelled()) return {};
    progress?.render();
    return this.thumbnail(key,surfaces);
  }

  async get(request:KitAssetRequest,progress?:ThumbnailProgress):Promise<KitAsset> {
    const done=this.meshes.previewCache.resources.begin();
    try { return await this.loadAsset(request,progress); }
    finally {done();}
  }

  // This path only reads the INI and preview metadata. Exact geometry, pick
  // targets, bounds and exports always use the normal loader.
  private async lodSurfaces(donor:KitPart,assembly:boolean) {
    const surfaces:ThumbnailSurface[]=[];
    let chars=0;
    const append=(part:KitPart,hint:MeshHint,world:Matrix4)=>{
      const mesh=hintSurface(hint);
      if (!mesh) return;
      chars+=hint[0].length;
      surfaces.push({...mesh,world,paint:this.hintPaint(this.placeholder(part),true)});
    };
    const local=async (file:CatalogFile,mesh:string,mirror:boolean):Promise<{hint:MeshHint;scale?:StockMeshNode["scale"]} | undefined>=>{
      const hash=await this.meshes.previewDigest(file,mesh,mirror);
      const hint=this.stock.bakedPreview(hash);
      if (hint) return {hint};
    };
    const lookup=async (part:KitPart)=>{
      if (part.origin==="loose") {
        const file=this.catalog.filesByUri.get(uriKey(part.uri));
        return file && local(file,part.mesh,/\.obj$/i.test(file.rel));
      }
      for (const p of part.primary ? [{...part,...part.primary},part] : [part]) {
        const resource=this.resource(p);
        const files=resourceFiles(this.catalog,resource);
        if (files.length) {
          const {file}=files[0];
          return local(file,p.mesh,resource.mirrorObjX && /\.obj$/i.test(file.rel));
        }
        const preview=this.stock.meshPreview(p.mesh,resource.stem);
        if (preview) return preview;
      }
    };
    if (assembly) {
      if (!donor.assembly) return;
      const scales:StockMeshNode["scale"][]=[];
      for (const {part} of assemblyMembers(donor,this.catalog.kitParts)) {
        const preview=await lookup(part);
        scales.push(part.scale ? undefined : preview?.scale);
        if (!preview || !part.assemblyPose) continue;
        const chain=assemblyChain(part,scales);
        const frame=memberFrame(new Group(),chain);
        frame.updateWorldMatrix(true,false);
        append(part,preview.hint,frame.matrixWorld);
      }
    } else if (donor.role==="Body") {
      const file=this.catalog.filesByUri.get(uriKey(donor.uri));
      const source=file && await this.materials.readIni(file);
      if (!source) return;
      const doc=await entityDocument(source.lines.join("\n"),file.uri,this.catalog,this.materials);
      const sections=new Map(this.owners(donor.uri).map(p=>[p.section.toLowerCase(),p]));
      const frames=new Map<string,Group>();
      const scales=new Map<string,StockMeshNode["scale"]>();
      for (const {part} of entityParts(doc,new Set())) {
        if (part.collider) continue;
        const owner=sections.get(part.id);
        const preview=owner && await lookup(owner);
        // Keep placed children when the root of a port or airfield is not drawable.
        const parent=scales.get(part.parent) ?? [1,1,1];
        if (preview?.scale && (part.id==="models" || !owner.scale)) part.scale=localMeshScale(preview.scale,parent);
        scales.set(part.id,part.scale.map((v,i)=>v*parent[i]) as StockMeshNode["scale"]);
        const frame=partNode(part);
        frames.set(part.id,frame);
        frames.get(part.parent)?.add(frame);
        if (!part.visible || !preview) continue;
        frame.updateWorldMatrix(true,false);
        append(owner,preview.hint,frame.matrixWorld);
      }
    } else {
      const preview=await lookup(donor);
      if (!preview) return;
      const scale=donor.scale ? await this.displayScale(donor) : preview.scale;
      append(donor,preview.hint,scale && new Matrix4().makeScale(...scale));
    }
    if (surfaces.length) return {surfaces,chars};
  }

  async cardHint(part:KitPart,assembly=false) {
    const preview=await this.lodSurfaces(part,assembly);
    const png=preview && meshLibraryThumbnail(preview.surfaces);
    return png ? cardBlur(png) : null;
  }

  private async lodThumbnail(donor:KitPart,assembly:boolean):Promise<KitAsset> {
    const key=(assembly?"lodAssembly:":"lod:")+donor.id;
    if (this.thumbs.has(key)) return this.thumbs.get(key);
    await Promise.all([this.stock.prepare(true),this.meshes.previewCache.resources.ready]);
    const preview=await this.lodSurfaces(donor,assembly);
    if (!preview) return {};
    const {surfaces,chars}=preview;
    const result=this.thumbnail(key,surfaces,undefined,1);
    result.lod={count:surfaces.length,chars};
    return result;
  }

  private async loadAsset(request:KitAssetRequest,progress?:ThumbnailProgress):Promise<KitAsset> {
    const donor=this.catalog.kitParts.get(request.id);
    if (!donor) return {error:"This part is no longer in the library."};
    if (request.kind==="lodThumbnail" || request.kind==="lodAssembly") return this.lodThumbnail(donor,request.kind==="lodAssembly");
    if (["assemblyBounds","assemblyIni","subassemblyGeometryThumbnail","subassemblyThumbnail","subassembly"].includes(request.kind)) {
      const members=assemblyMembers(donor,this.catalog.kitParts);
      if (!members.length || members.length!==meshAssembly(donor)?.members.length) return {error:"Assembly members unavailable."};
      const key=JSON.stringify([request.kind,...members.map(m=>m.part.id)]);
      if (this.thumbs.has(key)) return this.thumbs.get(key);
      progress?.work(0,members.length);
      const placed:KitMember[]=[];
      const bounds=new Box3(),point=new Vector3();
      const hierarchy=stockHierarchies(this.stock);
      const nodes=donor.assembly ? [] : await hierarchy(this.resource(donor).stem);
      const surfaces:ThumbnailSurface[]=[];
      const placements=new Map<string,string[]>();
      const exportParts:KitPart[]=[];
      const scales:StockMeshNode["scale"][]=[];
      let anchor:Vector3;
      for (const member of members) {
        const part=await this.resolvedDonor(member.part);
        const chain:KitMember["chain"]=[];
        if (part.assemblyPose) {
          // Members are parent-first. Resolve each prefab once and reuse its
          // scale in descendant chains, including non-drawable helper nodes.
          scales.push(part.scale ? undefined : await this.displayScale(part,hierarchy));
          chain.push(...assemblyChain(part,scales));
        } else {
          let node=stockMeshNode(nodes,part.mesh);
          if (!node) return {error:"Assembly placement unavailable."};
          while (node) {chain.unshift(node);node=nodes[node.parent];}
        }
        if (request.kind==="assemblyIni") {
          exportParts.push(part);
          const matrix=new Matrix4();
          for (const n of chain) matrix.multiply(new Matrix4().compose(new Vector3(...n.position),new Quaternion(...n.quaternion),new Vector3(...n.scale)));
          const pos=new Vector3(),q=new Quaternion(),scale=new Vector3();
          matrix.decompose(pos,q,scale);
          anchor ??= pos.clone();
          const rot=new Euler().setFromQuaternion(q,"YXZ");
          const vector=(values:number[])=>values.map(v=>Number(v.toFixed(8))).join(",");
          placements.set(part.id,["Position="+vector(pos.sub(anchor).toArray()),"Rotation="+vector([rot.x,rot.y,rot.z].map(r=>r*180/Math.PI)),"Scale="+vector(scale.toArray())]);
          continue;
        }
        const geometry=await this.geometry(part);
        if (!geometry) return {error:"Assembly geometry unavailable."};
        if (request.kind==="subassembly") {placed.push({owner:donor.id,part,geometry,chain,blurHash:this.placeholder(part)});continue;}
        const frame=memberFrame(new Group(),chain);
        frame.updateWorldMatrix(true,false);
        if (request.kind==="assemblyBounds") {
          const vertices=floats(geometry.positions);
          for (let i=0;i<vertices.length;i+=3)
            bounds.expandByPoint(point.fromArray(vertices,i).applyMatrix4(frame.matrixWorld));
          continue;
        }
        const paint=request.kind==="subassemblyGeometryThumbnail" ? this.hintPaint(this.placeholder(part)) :
          usesAirbaseRadarAtlas(part) ? undefined : await this.paint(part);
        surfaces.push({positions:floats(geometry.positions),world:frame.matrixWorld,uvs:paint && floats(geometry.uvs),paint});
        progress?.work(surfaces.length,members.length);
      }
      if (request.kind==="assemblyBounds") {
        const dimensions=bounds.getSize(point).toArray();
        return !bounds.isEmpty() && dimensions.every(Number.isFinite) ? {dimensions} : {error:"Assembly bounds unavailable."};
      }
      if (request.kind==="assemblyIni") return {ini:kitSections(exportParts,true,placements)};
      progress?.render();
      return request.kind==="subassembly" ? {members:placed} : this.thumbnail(key,surfaces);
    }
    const part=await this.resolvedDonor(donor);
    if (request.kind==="texture") {
      const override=request.appearanceTexture && await this.appearance(part,request.appearanceTexture);
      const {maps,groups,error}:SurfacePaint=override ? {maps:[override]} : await this.paint(part);
      const alpha=maps.map(image=>{
        if (override && request.opaque && !("cutout" in override && override.cutout)) return "opaque";
        let mode:"opaque"|"cutout"="opaque";
        for (let i=3;i<(image?.data.length??0);i+=4) {
          const a=image.data[i];if (a>0 && a<255) return "blend";if (!a) mode="cutout";
        }
        return mode;
      });
      const urls=await Promise.all(maps.map(async image=>image ?
        "data:image/png;base64,"+await this.meshes.previewCache.resources.png(image,pixelHash(image)) : null));
      return {paint:{maps:urls,alpha,groups},error};
    }
    const key=JSON.stringify([part.origin==="loose" ? part.uri : "",part.folder,part.root,part.mesh,part.scale]);
    const imageKey=JSON.stringify([request.kind,key,kitMaterialKey(part)]);
    if (request.kind!=="geometry" && this.thumbs.has(imageKey)) return this.thumbs.get(imageKey);
    progress?.work(0,1);
    let paint=request.kind==="texturedThumbnail" && !usesAirbaseRadarAtlas(part) ? await this.paint(part) : undefined;
    if (paint && !paint.maps.some(Boolean)) return {error:paint.error};
    const geometry=await this.geometry(part);
    if (!geometry) return {error:"Geometry unavailable in the indexed model sources."};
    const scale=await this.displayScale(part);
    if (request.kind==="geometry") return {geometry,scale,blurHash:this.placeholder(part)};
    if (request.kind==="thumbnail") paint=this.hintPaint(this.placeholder(part));
    progress?.render();
    return this.thumbnail(imageKey,[{positions:floats(geometry.positions),world:scale && new Matrix4().makeScale(...scale),uvs:paint && floats(geometry.uvs),paint}],paint?.dependencies);
  }

  private thumbnail(imageKey:string,surfaces:ThumbnailSurface[],dependencies?:string[],resolution:1|2=2):KitAsset {
    const png=meshLibraryThumbnail(surfaces,resolution);
    if (!png) return {error:"The mesh has no drawable faces."};
    const image="data:image/png;base64,"+PNG.sync.write(png,{deflateLevel:3}).toString("base64");
    if (this.thumbs.size>=384) this.thumbs.delete(this.thumbs.keys().next().value);
    const result={image,dependencies,cardBlur:cardBlur(png)};
    this.thumbs.set(imageKey,result);
    return result;
  }
}

// BlurHash has no alpha. Keep the empty raster black and reserve the
// upper half of the brightness range for the silhouette, even on dark hulls.
// This is a temporary raster. The full PNG was already encoded above.
function cardBlur(png:PNG) {
  const p=png.data;
  for (let i=0;i<p.length;i+=4) if (p[i+3]) {
    const lift=Math.max(0,128-Math.max(p[i],p[i+1],p[i+2]));
    p[i]+=lift;p[i+1]+=lift;p[i+2]+=lift;
  }
  return previewBlur(png);
}
