import {parseObj} from "./meshes";
import {meshHover} from "./mesh-hover";
import {materialFolder} from "./references";
import { posix as path } from "node:path";
import { PNG } from "pngjs";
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

export async function appearanceTexture(override:string, catalog:Catalog, materials:Materials, stock:StockAssets) {
  const paths = /\.(png|jpe?g|tga|dds)$/i.test(override) ? [override] : [".png",".jpg",".jpeg",".tga",".dds"].map(ext=>override+ext);
  const loose = catalog.ordered(paths.flatMap(p=>catalog.assets.get(normalize(p)) || []))[0]?.file;
  return catalog.withPacked(loose,()=>materials.texture(loose),async()=>{
    const packed = await stock.read("Texture2D",path.parse(override).name,override.replace(/\.(png|jpe?g|tga|dds)$/i,""));
    if (packed) return PNG.sync.read(Buffer.from(packed.png,"base64"));
  });
}

const decode=(image:{png:string})=>PNG.sync.read(Buffer.from(image.png,"base64"));
export async function stockHover(stock: StockAssets, materials: Materials, doc: ReturnType<typeof parse>, uri: string,
    entry: IniEntry, catalog, images: boolean, meshScope?:string) {
  if (!entry?.value || /\.(ini|obj|fbx|png|jpe?g)$/i.test(entry.value)) return;
  const models = doc.sections.find(s => /^models$/i.test(s.name));
  const matKey = /^resourcesmesh$/i.test(entry.name) ? "resourcesmaterial" : "material";
  const matEntry = meshScope ? entry.section?.keys.find(k => k.name.toLowerCase() === matKey) : entry;
  const matName = matEntry?.value;
  const matScope = path.posix.join(materialFolder(entry.section,models), matName || "");
  if (meshScope) {
    const asset=await stock.read("Mesh",entry.value,meshScope);
    if (!asset) return;
    const model = parseObj(asset.obj), obj = model.objects[0];
    if (!obj) return;
    if (!images) return {contents:{kind:"plaintext" as const,value:obj.name + " · " + obj.faces.length + " faces"}};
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
