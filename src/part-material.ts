import type {EntityScene} from "./entity-model";
import {meshHover} from "./mesh-hover";
import {materialFolder} from "./references";
import { posix as path } from "node:path";
import {stockPixels as decode} from "./resource-registry";
import { normalize, type Catalog } from "./catalog";
import { field, parse, type IniEntry } from "./ini";
import { diffusePreview,imageMarkdown,type Materials } from "./materials";
import { materialDoc,resolvedDiffuse, type StockAssets } from "./stock-assets";

/** Resolve a submodel's diffuse override in its material folder before falling back to the material. */
export async function partDiffuse(entry:IniEntry, doc:ReturnType<typeof parse>, uri:string, catalog:Catalog,
    materials:Materials, stock:StockAssets) {
  const folder=materialFolder(entry.section,doc.sections.find(s=>/^models$/i.test(s.name)));
  const texture = field(entry.section,"materialtexturediffuse")?.value;
  let missing:string | undefined;
  const file = materials.materialFile(entry,doc,uri,catalog);
  if (texture) {
    const image=await appearanceTexture(path.join(folder,texture),catalog,materials,stock);
    if (image) {
      const shader=await catalog.withPacked(file,async()=>(await materials.materialData(file,catalog)).doc,async()=>{
        const packed=await stock.read("MaterialDiffuse",entry.value,path.join(folder,entry.value));
        return packed && materialDoc(packed);
      });
      const decal=field(shader?.sections.find(s=>/^shader$/i.test(s.name)),"path")?.value==="Nils/Terrain/Terrain Decal";
      return {image:decal ? image : diffusePreview(image,shader,false,materials.separateTint && /\.ini$/i.test(file?.rel ?? ""))};
    }
    missing = texture;
  }
  const image = await resolvedDiffuse(stock,materials,catalog,file,entry.value,path.join(folder,entry.value));
  return {image,missing};
}

export function appearanceFile(override:string,catalog:Catalog) {
  const paths = /\.(png|jpe?g|tga|dds)$/i.test(override) ? [override] : [".png",".jpg",".jpeg",".tga",".dds"].map(ext=>override+ext);
  return catalog.ordered(paths.flatMap(p=>catalog.assets.get(normalize(p)) || []))[0]?.file;
}
export async function appearanceTexture(override:string, catalog:Catalog, materials:Materials, stock:StockAssets) {
  const loose = appearanceFile(override,catalog);
  return catalog.withPacked(loose,()=>materials.texture(loose),async()=>{
    const packed = await stock.read("Texture2D",path.parse(override).name,override.replace(/\.(png|jpe?g|tga|dds)$/i,""));
    if (packed) return decode(packed);
  });
}


// Hover and the scene use the same immutable triangle buffers. Keep the display
// label on this reference, outside the content-addressed geometry.
function hoverModel(data:EntityScene["geometry"][number],name:string) {
  const vectors=(encoded:string,width:number)=>{
    const bytes=Buffer.from(encoded,"base64");
    const floats=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
    return Array.from({length:floats.length/width},(_,i)=>floats.subarray(i*width,(i+1)*width));
  };
  const vertices=vectors(data.positions,3),uvs=vectors(data.uvs,2);
  const faces=Array.from({length:vertices.length/3},(_,i)=>{
    const indices=[3*i,3*i+1,3*i+2];
    return {indices,texcoords:indices};
  });
  return {vertices,uvs,object:{name,faces}};
}

export async function stockHover(stock: StockAssets, materials: Materials, doc: ReturnType<typeof parse>, uri: string,
    entry: IniEntry, catalog, images: boolean, meshScope?:string) {
  if (!entry?.value || /\.(ini|obj|fbx|png|jpe?g)$/i.test(entry.value)) return;
  const models = doc.sections.find(s => /^models$/i.test(s.name));
  const matKey = /^resourcesmesh$/i.test(entry.name) ? "resourcesmaterial" : "material";
  const matEntry = meshScope ? entry.section?.keys.find(k => k.name.toLowerCase() === matKey) : entry;
  const matName = matEntry?.value;
  const matScope = path.posix.join(materialFolder(entry.section,models), matName || "");
  if (meshScope) {
    const asset=await stock.read("MeshGeometry",entry.value,meshScope);
    if (!asset?.positions) return;
    if (!images) return {contents:{kind:"plaintext" as const,value:entry.value+" · "+Buffer.byteLength(asset.positions,"base64")/36+" faces"}};
    const model=hoverModel(asset,entry.value),obj=model.object;
    const textures = new Map();
    const image = matEntry && (await partDiffuse(matEntry,doc,uri,catalog,materials,stock)).image;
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
