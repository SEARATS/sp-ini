import {PNG} from "pngjs";
import {parse,field} from "./ini";
import {type Catalog,normalize,uriKey} from "./catalog";
import {posix as path} from "node:path";
import * as jpeg from "jpeg-js";
import {readFile} from "node:fs/promises";
import {readFbx} from "./fbx-reader";
import {type MeshFiles,parseObj,triangles} from "./meshes";
import {modelResources,resourceFiles} from "./model-resources";
import {siblingModels} from "./entity-resources";
import {meshLibraryThumbnail} from "./section-preview";
import {partDiffuse} from "./part-material";
import {resize,type Materials} from "./materials";
import type {StockAssets} from "./stock-assets";
import {rawMesh,resourceMeshKey,type KitPart} from "./kitbash-library";
import {kitMaterialKey} from "./kitbash-material-key";

export type KitGeometry=NonNullable<ReturnType<typeof triangles>>;
export interface KitAssetRequest {id:string;kind:"thumbnail"|"texturedThumbnail"|"geometry"|"texture"}
export interface KitGroup {start:number;count:number;slot:number}
export interface KitPaint {maps:(string|null)[];alpha:("opaque"|"cutout"|"blend")[];groups?:KitGroup[]}
interface SurfacePaint {maps:Pick<PNG,"width"|"height"|"data">[];groups?:KitGroup[];error?:string}
export interface KitAsset {image?:string;geometry?:KitGeometry;paint?:KitPaint;error?:string}
const floats=(encoded:string)=>{
  const bytes=Buffer.from(encoded,"base64");
  return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
};

export class KitAssets {
  private thumbs=new Map<string,string>();
  private recent=new Map<string,Promise<KitGeometry>>();
  private paints=new Map<string,Promise<SurfacePaint>>();
  private inventory?:Promise<KitPart[]>;
  constructor(private catalog:Catalog,private meshes:MeshFiles,private materials:Materials,private stock:StockAssets) {}

  modelInventory() {
    return this.inventory??=this.scanInventory().catch(error=>{this.inventory=undefined;throw error;});
  }
  private async scanInventory() {
    const known=new Set([...this.catalog.kitParts.values()].map(resourceMeshKey)),parts:KitPart[]=[];
    const add=(part:KitPart)=>{
      if (known.has(resourceMeshKey(part)) || this.catalog.kitParts.has(part.id)) return;
      parts.push(part);
    };
    if (this.stock.directory) {
      const packed=await this.stock.read("MeshInventory","*", "");
      if (!packed) throw Error("The stock reader could not list packed model meshes.");
      for (const [scope,names] of Object.entries(packed)) for (const name of names) add(rawMesh(scope,name));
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
        let names:string[];
        if (/\.obj$/i.test(file.rel)) {
          const text=await readFile(file.full,"utf8");
          const objects=new Set<string>();
          let name="";
          for (const line of text.split(/\r?\n/)) {
            const header=/^\s*o\s+([^#]+)/.exec(line);
            if (header) name=header[1].trim();
            else if (name && /^\s*f\s+/.test(line)) objects.add(name);
          }
          names=[...objects];
        } else {
          const scene=readFbx(await readFile(file.full),"hierarchy");
          names=[...new Set(scene.nodes.filter(n=>n.mesh>=0).map(n=>n.name))];
        }
        for (const name of names) add(rawMesh(scope,name,file));
      } catch { /* Other donors remain browsable if an individual asset is unreadable. */ }
    }
    for (const part of parts) this.catalog.kitParts.set(part.id,part);
    return parts;
  }

  private async load(part:KitPart):Promise<KitGeometry> {
    if (part.origin==="loose") {
      const file=this.catalog.filesByUri.get(uriKey(part.uri));
      const lookup=file && await this.meshes.previewSource(file);
      return lookup?.(part.mesh,/\.obj$/i.test(file.rel));
    }
    const doc=parse("[Models]\nResourcesFolder="+part.folder+"\nResourcesRoot="+part.root);
    const resource=modelResources(doc.sections[0],doc.sections[0])[0];
    for (const {file} of resourceFiles(this.catalog,resource)) {
      const files=/\.(obj|fbx)$/i.test(file.rel) ? [file] : await siblingModels(file);
      for (const source of files) {
        if (!/\.(obj|fbx)$/i.test(source.rel)) continue;
        const lookup=await this.meshes.previewSource(source);
        const data=await lookup?.(part.mesh,resource.mirrorObjX && /\.obj$/i.test(source.rel));
        if (data) return data;
      }
    }
    const packed=await this.stock.read("Mesh",part.mesh,resource.stem);
    if (packed) {
      const model=parseObj(packed.obj),object=model.objects.find(o=>o.faces.length);
      if (object) return triangles(model,object);
    }
  }

  private async surface(part:KitPart):Promise<SurfacePaint> {
    if (part.material || part.diffuse) {
      const doc=parse("[Models]\nResourcesFolder="+part.folder+"\n[Part]\nResourcesMaterialFolder="+part.materialFolder+
        "\nMaterial="+part.material+"\nMaterialTextureDiffuse="+part.diffuse);
      const {image,missing}=await partDiffuse(field(doc.sections[1],"material"),doc,part.uri,this.catalog,this.materials,this.stock);
      if (image) return {maps:[image],error:missing && "Missing override: "+missing};
    }
    const resource=modelResources(undefined,parse("[Models]\nResourcesFolder="+part.folder+"\nResourcesRoot="+part.root).sections[0])[0];
    const file=part.origin==="loose" ? this.catalog.filesByUri.get(uriKey(part.uri)) : resourceFiles(this.catalog,resource)[0]?.file;
    if (file && /\.obj$/i.test(file.rel)) {
      const model=await this.meshes.model(file),object=model?.objects.find(o=>o.name===part.mesh && o.faces.length);
      if (object) {
        const images=await this.materials.objTextures(file,model,object,this.catalog);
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
          return {maps:slots.map(name=>images.get(name)),groups};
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
          const image=tex && await this.materials.texture(tex);
          if (image) return {maps:[image]};
        }
      }
    } else {
      const surface=await this.stock.read("MeshSurface",part.mesh,resource.stem);
      if (surface?.images.some(Boolean)) {
        let start=0;
        const groups=surface.counts.map((count,slot)=>{const group={start,count,slot};start+=count;return group;});
        return {maps:surface.images.map(image=>image && PNG.sync.read(Buffer.from(image.png,"base64"))),groups};
      }
    }
    return {maps:[],error:"Diffuse texture unavailable."};
  }
  private paint(part:KitPart) {
    const key=kitMaterialKey(part);
    if (!this.paints.has(key)) {
      if (this.paints.size>=24) this.paints.delete(this.paints.keys().next().value);
      this.paints.set(key,this.surface(part).catch(()=>({maps:[],error:"Could not load the donor material."})));
    }
    return this.paints.get(key);
  }

  async get(request:KitAssetRequest):Promise<KitAsset> {
    const part=this.catalog.kitParts.get(request.id);
    if (!part) return {error:"This part is no longer in the library."};
    if (request.kind==="texture") {
      const {maps,groups,error}=await this.paint(part);
      const alpha=maps.map(image=>{
        let mode:"opaque"|"cutout"="opaque";
        for (let i=3;i<(image?.data.length??0);i+=4) {
          const a=image.data[i];if (a>0 && a<255) return "blend";if (!a) mode="cutout";
        }
        return mode;
      });
      return {paint:{maps:maps.map(image=>image ? "data:image/png;base64,"+PNG.sync.write(image as PNG).toString("base64") : null),alpha,groups},error};
    }
    const key=JSON.stringify([part.origin==="loose" ? part.uri : "",part.folder,part.root,part.mesh]);
    const imageKey=request.kind==="texturedThumbnail" ? key+kitMaterialKey(part) : key;
    if (request.kind!=="geometry" && this.thumbs.has(imageKey)) return {image:this.thumbs.get(imageKey)};
    const paint=request.kind==="texturedThumbnail" ? await this.paint(part) : undefined;
    if (paint && !paint.maps.some(Boolean)) return {error:paint.error};
    if (!this.recent.has(key)) {
      if (this.recent.size>=4) this.recent.delete(this.recent.keys().next().value);
      const loading=this.load(part).catch(error=>{this.recent.delete(key);throw error;});
      this.recent.set(key,loading);
    }
    const geometry=await this.recent.get(key);
    if (!geometry) return {error:"Geometry unavailable in the indexed model sources."};
    if (request.kind==="geometry") return {geometry};
    const png=meshLibraryThumbnail(floats(geometry.positions),paint && floats(geometry.uvs),paint);
    if (!png) return {error:"The mesh has no drawable faces."};
    const image="data:image/png;base64,"+PNG.sync.write(png).toString("base64");
    if (this.thumbs.size>=384) this.thumbs.delete(this.thumbs.keys().next().value);
    this.thumbs.set(imageKey,image);
    return {image};
  }
}
