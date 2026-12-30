import { baseTint, rgbHex } from "./material-color";
import {decodeDDS} from "./dds";
import * as fs from "node:fs/promises";
import { posix as path } from "node:path";
import { TGALoader } from "three/examples/jsm/loaders/TGALoader.js";
import { PNG } from "pngjs";
import * as jpeg from "jpeg-js";
import { parse } from "./ini";
import { normalize } from "./catalog";
import { reference, referenceContext } from "./references";
import { materialProperties, unityPropertyDiagnostics } from "./material-properties";
import { unityMaterial } from "./unity-material";
import { materialSwatch } from "./material-swatch";
import {stockPixels} from "./resource-registry";
import type { PreviewCache } from "./preview-cache";

const escape = text => text.replace(/[^\p{L}\p{N} _-]/gu, ch => "\\" + ch);
function imageUri(image, budget = 42000, preserveAlpha = false) {
  let png = PNG.sync.write(image);
  if (!preserveAlpha && png.length * 4 / 3 > budget) {
    const pixels = Buffer.from(image.data);
    // JPEG has no alpha channel. Composite transparent texels on a checkerboard.
    for (let i = 0; i < pixels.length; i += 4) {
      const x = i / 4 % image.width, y = Math.floor(i / 4 / image.width);
      const background = ((x >> 3) + (y >> 3)) % 2 ? 185 : 203;
      const alpha = pixels[i + 3] / 255;
      for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(pixels[i + c] * alpha + background * (1 - alpha));
    }
    for (const quality of [85, 65, 45]) {
      const encoded = jpeg.encode({ width: image.width, height: image.height, data: pixels }, quality).data;
      if (encoded.length * 4 / 3 <= budget) return "data:image/jpeg;base64," + encoded.toString("base64");
    }
  }
  // VS Code truncates long Markdown blocks, including data URLs inside them.
  while (png.length * 4 / 3 > budget && Math.max(image.width, image.height) > 1) {
    image = resize(image, Math.max(1, Math.floor(Math.max(image.width, image.height) * 0.8)));
    png = PNG.sync.write(image);
  }
  return "data:image/png;base64," + png.toString("base64");
}
function imageMarkdown(name, image, budget = 42000, preserveAlpha = false) {
  return "![" + name + "](" + imageUri(image,budget,preserveAlpha) + ")";
}

function resize(source, limit) {
  const factor = Math.min(1, limit / Math.max(source.width, source.height));
  const image = new PNG({ width: Math.max(1, Math.round(source.width * factor)), height: Math.max(1, Math.round(source.height * factor)) });
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const offset = 4 * (Math.floor(y * source.height / image.height) * source.width + Math.floor(x * source.width / image.width));
    image.data.writeUInt32BE(source.data.readUInt32BE(offset), 4 * (y * image.width + x));
  }
  return image;
}

// Read individual channels before applying tint, alpha compositing or JPEG
// compression. A single grayscale byte per sample also preserves hidden RGB.
function mapChannels(image:ReturnType<typeof resize>) {
  const {width,height,data}=image;
  return ["Red","Green","Blue","Alpha"].map((name,c)=>{
    const pixels=Buffer.alloc(width*height);
    let min=255,max=0;
    for(let i=0;i<pixels.length;i++){
      const value=pixels[i]=data[i*4+c];
      min=Math.min(min,value);
      max=Math.max(max,value);
    }
    const png=PNG.sync.write({width,height,data:pixels} as PNG,{inputColorType:0,colorType:0,deflateLevel:1});
    return {name,min,max,image:"data:image/png;base64,"+png.toString("base64")};
  });
}

// A color-only material samples white. A broken texture reference must still report a missing map.
function diffusePreview(image, doc, allowSolid = false, separateTint = false) {
  const tint = baseTint(doc);
  if (!image && tint && allowSolid) image = { width: 1, height: 1, data: Buffer.alloc(4, 255) };
  if (!image) return;
  const setting = (section, key) => doc?.sections.find(s => s.name.toLowerCase() === section)?.keys
    .find(k => k.name.toLowerCase() === key)?.value;
  const shader = setting("shader", "path") || "";
  const mode = Number(setting("properties", "_mode")?.split(",").at(-1));
  const standard = /^standard(?:$| )/i.test(shader);
  const cutout = /cutout/i.test(shader) || (standard && mode === 1);
  const blend = !cutout && (/transparent|alpha blended|additive/i.test(shader) || (standard && [2, 3].includes(mode)));
  if (blend && !tint) return image;
  const threshold = Number(setting("properties", "_cutoff")?.split(",").at(-1) ?? 0.5);
  const cutoff = (Number.isFinite(threshold) ? Math.min(1, Math.max(0, threshold)) : 0.5) * 255;
  // Never tint cached source pixels in place. Several parts can share one texture.
  const data = Buffer.from(image.data);
  for (let i = 0; i < data.length; i += 4) {
    if (tint && !separateTint) {
      data[i] = Math.round(data[i] * tint.red);
      data[i+1] = Math.round(data[i+1] * tint.green);
      data[i+2] = Math.round(data[i+2] * tint.blue);
    }
    const alpha = data[i+3] * (tint?.alpha ?? 1);
    data[i+3] = blend ? Math.round(alpha) : cutout && alpha < cutoff ? 0 : 255;
  }
  return { width: image.width, height: image.height, data, ...(separateTint && tint ? {tint:rgbHex(tint)} : {}) };
}

class Materials {
  constructor(private readonly openIni: (uri: string) => ReturnType<typeof parse>,
    private readonly stock?:import("./stock-assets").StockAssets,
    private readonly cache=new Map(), private readonly documents=new Map(), private readonly onRead?:(uri:string)=>void,
    private readonly derived?:PreviewCache, readonly separateTint=false) {}

  forPreview(onRead:(uri:string)=>void, derived:PreviewCache, separateTint=false) {
    return new Materials(this.openIni,this.stock,this.cache,this.documents,onRead,derived,separateTint);
  }

  private async readDocument<T>(file,decode:(text:string)=>T) {
    this.onRead?.(file.uri);
    const stat=await fs.stat(file.full).catch(()=>undefined);
    if (!stat) return;
    const stamp=[stat.size,stat.mtimeMs,stat.ctimeMs].join("/");
    const hit=this.documents.get(file.uri);
    if (hit?.stamp===stamp) return hit.value as T;
    const value=await fs.readFile(file.full,"utf8").then(decode,()=>undefined);
    if (value===undefined) return;
    if (this.documents.size>=96) this.documents.delete(this.documents.keys().next().value);
    this.documents.set(file.uri,{stamp,value});
    return value;
  }

  async readIni(file) {
    this.onRead?.(file.uri);
    return this.openIni(file.uri) || await this.readDocument(file,parse);
  }

  async texture(file, maxSize=384) {
    if (!file || !/\.(png|jpe?g|tga|dds)$/i.test(file.rel)) return;
    this.onRead?.(file.uri);
    const stat = await fs.stat(file.full).catch(() => null);
    if (!stat || stat.size > 96 * 1024 * 1024) return;
    const key = file.uri+"#"+maxSize, old = this.cache.get(key);
    const stamp=[stat.size,stat.mtimeMs,stat.ctimeMs].join("/");
    if (old?.stamp === stamp) return old.image;
    const decode = async () => {
      const bytes = await fs.readFile(file.full);
      if (/\.dds$/i.test(file.rel)) {
        const pixels=decodeDDS(bytes);
        return pixels && resize(pixels,maxSize);
      }
      const png = /\.png$/i.test(file.rel);
      if (png && bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 32 * 1024 * 1024) return;
      if (/\.tga$/i.test(file.rel)) {
        if (bytes.length < 18 || bytes.readUInt16LE(12)*bytes.readUInt16LE(14) > 32*1024*1024 || ![8,16,24,32].includes(bytes[16])) return;
        const decoded = new TGALoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) as unknown as {width:number; height:number; data:Uint8Array};
        return resize({...decoded, data:Buffer.from(decoded.data)},maxSize);
      } else {
        const source = png ? await new Promise<PNG>((resolve,reject)=>new PNG().parse(bytes,(err,img)=>err ? reject(err) : resolve(img)))
          : jpeg.decode(bytes, {maxResolutionInMP:32, maxMemoryUsageInMB:256});
        return resize(source,maxSize);
      }
    };
    // Store just the resized RGBA image, without the PNG parser and its event listeners.
    const pixels=async()=>{
      const image=await decode();
      if (image) return {width:image.width,height:image.height,data:image.data};
    };
    const image=await (this.derived ? this.derived.resources.pixels(JSON.stringify(["pixels",file.uri,maxSize]),stamp,pixels,()=>{
      if (this.cache.get(key)?.stamp===stamp) this.cache.delete(key);
    }) : pixels()).catch(()=>undefined);
    if (!image) return;
    if (this.cache.size >= 24) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, {stamp,image});
    return image;
  }

  materialFile(entry, doc, uri, catalog) {
    if (!entry || !/^(resourcesmaterial|material)$/i.test(entry.name)) return;
    const ctx = referenceContext(doc, uri, catalog);
    if (/\.(ini|mat)$/i.test(entry.value)) return reference(entry,entry.value,ctx).refs[0]?.file;
    const refs = [...reference(entry,entry.value+".ini",ctx).refs, ...reference(entry,entry.value+".mat",ctx).refs, ...reference(entry,entry.value,ctx).refs];
    return catalog.ordered(refs.filter(r=>/\.(ini|mat)$/i.test(r.file.rel)))[0]?.file;
  }

  maps(file, catalog, doc) {
    if (!doc) return [];
    const ctx = referenceContext(doc, file.uri, catalog);
    return (doc.sections.find(s => /^textures$/i.test(s.name))?.keys || []).map(key => ({
      key, file: reference(key, key.value, ctx).refs[0]?.file
    }));
  }

  async materialData(file,catalog,check = false,sourceText?:string) {
    if (!/\.mat$/i.test(file.rel)) {
      const doc = sourceText === undefined ? await this.readIni(file) : parse(sourceText);
      return {doc,maps:this.maps(file,catalog,doc),issues:check && doc ? materialProperties(doc) : []};
    }
    const decode = (text:string)=>({text,asset:unityMaterial(text)});
    const {text,asset} = sourceText === undefined ? await this.readDocument(file,decode) ?? decode("") : decode(sourceText);
    const maps = (asset?.maps ?? []).map(({name,guid}) => {
      const texture = catalog.textureByGuid(guid,file.full);
      return {key:{name,value:texture?.rel ?? guid},file:texture};
    });
    return {doc:asset?.doc,maps,issues:check ? unityPropertyDiagnostics(text) : []};
  }

  private async mapImage(map) {
    if (!map || map.file) return this.texture(map?.file);
    const scope=map.key.value;
    if (!scope || !map.key.section || path.extname(scope) || !this.stock) return;
    const packed=await this.stock.read("ResourceTexture",path.basename(scope),scope);
    if (packed) return stockPixels(packed);
  }

  async preview(file, catalog, images = true, check = false, sourceText?:string) {
    const {doc,maps,issues} = await this.materialData(file,catalog,check,sourceText);
    const textures = new Map();
    if (images) for (const map of maps) textures.set(map.key.name.toLowerCase(), await this.mapImage(map));
    const preview = this.tiles(file.rel,doc,maps,textures,images,images&&check);
    if (!doc && /\.mat$/i.test(file.rel)) preview.note = "Preview requires a text-serialized Unity material (.mat).";
    return {...preview,issues:issues.map(d=>"Line "+(d.range.start.line+1)+". "+d.message)};
  }

  tiles(name, doc, maps, textures, images = true, inspect = false) {
    const props = doc?.sections.find(s => /^properties$/i.test(s.name))?.keys || [];
    const swatch = images && materialSwatch(textures, new Map(props.map(k => [k.name.toLowerCase(), k.value])));
    const budget = Math.floor(84000 / (maps.length + 1));
    // Only a dedicated material webview needs the channel data. Keep a
    // fixed total pixel budget for large, user-defined shader slot lists.
    const limit=Math.min(256,Math.floor(Math.sqrt(256*256*4/Math.max(1,maps.length))));
    return {name, properties:props.map(k=>({name:k.name,value:k.value})), lit:swatch ? imageUri(swatch,budget) : undefined, note:"",
      maps:maps.map(({key,file}) => {
        const raw = textures.get(key.name.toLowerCase());
        const image = /^_(maintex|basemap|basecolormap)$/i.test(key.name) ? diffusePreview(raw,doc) : raw;
        const sample=inspect&&raw&&limit>0 ? resize(raw,limit) : undefined;
        const channels=sample ? mapChannels(sample) : undefined;
        const preview=sample&&image ? imageUri(image===raw?sample:resize(image,limit),limit*limit*6,true) : undefined;
        return {slot:key.name, path:key.value, channels, image:preview ?? (image ? imageUri(resize(image,144),budget) : undefined),
          status:!raw && /\.dds$/i.test(file?.rel ?? "") ? "Unreadable or unsupported DDS (expected 2D DXT1, DXT3 or DXT5)" : file || raw ? "Preview unavailable" : "File missing"};
      })};
  }

  async hover(file, catalog, images = true) {
    const preview = await this.preview(file,catalog,images);
    if (!images || preview.note) return {contents:{kind:"plaintext" as const,
      value:[preview.name,preview.note,...preview.maps.map(m => m.slot+"="+m.path)].filter(Boolean).join("\n")}};
    return this.markdown(preview);
  }

  render(name, doc, maps, textures) {
    return this.markdown(this.tiles(name,doc,maps,textures));
  }

  private markdown(preview: ReturnType<Materials["tiles"]>) {
    const parts = ["**" + escape(path.basename(preview.name)) + "**"];
    if (!preview.maps.length && preview.lit) parts.push("![Lit material]("+preview.lit+")");
    for (let i = 0; i < preview.maps.length; i += 3) {
      const group = preview.maps.slice(i,i+3);
      const labels = group.map(m => escape(m.slot));
      const previews = group.map(m => m.image ? "![Texture]("+m.image+")" : m.status);
      if (!i && preview.lit) { labels.unshift("Lit material"); previews.unshift("![Lit material]("+preview.lit+")"); }
      parts.push([labels, labels.map(() => "---"), previews].map(row => "| " + row.join(" | ") + " |").join("\n"));
    }
    if (preview.maps.length) parts.push(preview.maps.map(m => escape(m.slot) + " · " + escape(path.basename(m.path))).join("  \n"));
    return {contents:{kind:"markdown" as const,value:parts.join("\n\n")}};
  }

  async tintAppearance(image, file, catalog) {
    if (!image || !file) return image;
    const {doc} = await this.materialData(file,catalog);
    const path=doc?.sections.find(s=>/^shader$/i.test(s.name))?.keys.find(k=>/^path$/i.test(k.name))?.value;
    // A livery replaces the diffuse pixels, not the material's explicit alpha test.
    if (/cutout/i.test(path ?? "")) return {...diffusePreview(image,doc,false,this.separateTint && /\.ini$/i.test(file.rel)),cutout:true};
    return baseTint(doc) ? diffusePreview(image,doc,false,this.separateTint && /\.ini$/i.test(file.rel)) : image;
  }

  async diffuse(file, catalog) {
    const {doc,maps} = await this.materialData(file,catalog);
    const candidates = ["_basemap","_basecolormap","_maintex"].map(name => maps.find(m => m.key.name.toLowerCase() === name && m.key.value));
    const main = candidates.find(m=>m?.file) ?? candidates.find(Boolean);
    const declared = maps.some(m => /^_(maintex|basemap|basecolormap)$/i.test(m.key.name) && m.key.value);
    return diffusePreview(await this.mapImage(main), doc, !declared, this.separateTint && /\.ini$/i.test(file.rel));
  }

  async objTextures(file, model, object, catalog) {
    const textures = new Map();
    if (!file?.rel) return textures;
    const used = new Set(object.faces.map(f => f.material).filter(Boolean));
    for (const library of model.libraries) {
      const mtl = catalog.assets.get(normalize(path.join(path.dirname(file.rel), library)))?.[0]?.file;
      if (!mtl) continue;
      this.onRead?.(mtl.uri);
      const text = await fs.readFile(mtl.full, "utf8").catch(() => "");
      let name;
      for (const raw of text.split(/\r\n|\r|\n/)) {
        const line = raw.split("#", 1)[0].trim();
        if (/^newmtl\s/.test(line)) name = line.slice(6).trim();
        if (!used.has(name) || !/^map_Kd\s/i.test(line)) continue;
        const rel = path.join(path.dirname(mtl.rel), normalize(line.slice(6).trim()));
        const map = catalog.assets.get(normalize(rel))?.[0]?.file;
        const texture = await this.texture(map);
        if (texture) textures.set(name, texture);
      }
    }
    return textures;
  }
}

export { Materials, diffusePreview, escape, imageMarkdown, resize };
