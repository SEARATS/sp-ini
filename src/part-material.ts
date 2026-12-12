import { posix as path } from "node:path";
import { PNG } from "pngjs";
import { normalize, type Catalog } from "./catalog";
import { field, parse, type IniEntry } from "./ini";
import { diffusePreview,type Materials } from "./materials";
import { materialDoc,resolvedDiffuse, type StockAssets } from "./stock-assets";

/** Resolve a submodel's diffuse override in its material folder before falling back to the material. */
export async function partDiffuse(entry:IniEntry, doc:ReturnType<typeof parse>, uri:string, catalog:Catalog,
    materials:Materials, stock:StockAssets) {
  const models = doc.sections.find(s=>/^models$/i.test(s.name));
  const folder = field(entry.section,"resourcesmaterialfolder")?.value ?? field(models,"resourcesmaterialfolder")?.value
    ?? field(models,"resourcesfolder")?.value ?? "";
  const texture = field(entry.section,"materialtexturediffuse")?.value;
  let missing:string | undefined;
  const file = materials.materialFile(entry,doc,uri,catalog);
  if (texture) {
    const stem = normalize(path.join(folder,texture));
    const candidates = path.extname(stem) ? [stem] : [".png",".jpg",".jpeg",".tga"].map(ext=>stem+ext);
    const loose = catalog.ordered(candidates.flatMap(p=>catalog.assets.get(p) ?? []))[0]?.file;
    const image = await catalog.withPacked(loose,()=>materials.texture(loose),async()=>{
      const packed = await stock.read("Texture2D",path.parse(texture).name,stem.replace(/\.(png|jpe?g|tga)$/i,""),materials.fullTextures);
      if (packed) return PNG.sync.read(Buffer.from(packed.png,"base64"));
    });
    if (image) {
      const shader=await catalog.withPacked(file,async()=>(await materials.materialData(file,catalog)).doc,async()=>{
        const packed=await stock.read("MaterialDiffuse",entry.value,path.join(folder,entry.value));
        return packed && materialDoc(packed);
      });
      const decal=field(shader?.sections.find(s=>/^shader$/i.test(s.name)),"path")?.value==="Nils/Terrain/Terrain Decal";
      return {image:decal ? image : diffusePreview(image,shader)};
    }
    missing = texture;
  }
  const image = await resolvedDiffuse(stock,materials,catalog,file,entry.value,path.join(folder,entry.value));
  return {image,missing};
}

export async function appearanceTexture(override:string, catalog:Catalog, materials:Materials, stock:StockAssets) {
  const paths = /\.(png|jpe?g)$/i.test(override) ? [override] : [override+".png",override+".jpg",override+".jpeg"];
  const loose = catalog.ordered(paths.flatMap(p=>catalog.assets.get(normalize(p)) || []))[0]?.file;
  return catalog.withPacked(loose,()=>materials.texture(loose),async()=>{
    const packed = await stock.read("Texture2D",path.parse(override).name,override.replace(/\.(png|jpe?g)$/i,""),materials.fullTextures);
    if (packed) return PNG.sync.read(Buffer.from(packed.png,"base64"));
  });
}
