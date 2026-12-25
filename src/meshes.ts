import { readBlendPreview } from "./blend-export";
import { fbxGeometry } from "./fbx-geometry";
import * as fs from "node:fs/promises";
import {createReadStream} from "node:fs";
import type {CatalogFile} from "./catalog";
import {modelResources,resourceFiles} from "./model-resources";
import { PreviewCache } from "./preview-cache";
import { referenceContext, isMesh } from "./references";

const objectHeader = /^\s*o\s+([^#]+?)(?:\s*#.*)?$/;

// Sea Power's OBJ loader starts a part at either o or g, and only builds parts with faces.
async function readObjNames(file:string, text?:string) {
  const names=new Set<string>();
  let part="", tail="";
  function scan(lines:string) {
    for (const m of lines.matchAll(/^[ \t]*(?:([og])(?=[ \t]|$)([^#\r\n]*)|f(?:[ \t]+[^\s#]+){3})/gm)) {
      if (m[1]) part=m[2].trim();
      else if (part) { names.add(part); part=""; }
    }
  }
  if (text!==undefined) scan(text);
  else {
    for await (const chunk of createReadStream(file,{encoding:"utf8", highWaterMark:256*1024})) {
      const data=tail+chunk, end=Math.max(data.lastIndexOf("\n"),data.lastIndexOf("\r"))+1;
      scan(data.slice(0,end));
      tail=data.slice(end);
    }
    scan(tail);
  }
  return names;
}

function parseObj(text: string, mode: "objects" | "groups" | "game" = "objects") {
  const vertices = [], normals = [], uvs = [], objects = [], libraries = [];
  let object, material;
  const groups = new Map<string, typeof object>();
  let activeGroups = [];
  for (const [line, raw] of text.split(/\r\n|\n|\r/).entries()) {
    const data = raw.split("#", 1)[0].trim();
    if ((mode === "objects" && /^o(?:\s|$)/.test(data)) || (mode === "game" && /^[og](?:\s|$)/.test(data))) {
      // Sea Power resumes the same face list across repeated o/g headers in this file.
      const name = data.slice(1).trim();
      object = mode === "game" ? groups.get(name) : undefined;
      if (name && !object) {
        object = {name, line, start:raw.indexOf(name, raw.indexOf(data[0])+1),
          faces:[], firstVertex:vertices.length, vertexCount:0};
        if (mode === "game") groups.set(name, object);
        objects.push(object);
      }
    } else if (mode === "groups" && /^g(?:\s|$)/.test(data)) {
      activeGroups = [...new Set(data.slice(1).trim().split(/\s+/).filter(Boolean))].map(name => {
        if (!groups.has(name)) {
          const group = {name, line, start:raw.indexOf(name), faces:[], firstVertex:0, vertexCount:0};
          groups.set(name, group);
          objects.push(group);
        }
        return groups.get(name);
      });
    } else if (/^mtllib\s/.test(data)) {
      libraries.push(data.slice(6).trim());
    } else if (/^usemtl\s/.test(data)) {
      material = data.slice(6).trim();
    } else if (/^vt\s/.test(data)) {
      const uv = data.slice(2).trim().split(/\s+/, 2).map(Number);
      uvs.push(uv.length === 2 && uv.every(Number.isFinite) ? uv : null);
    } else if (/^vn?\s/.test(data)) {
      const normal = data.startsWith("vn");
      const point = data.slice(normal ? 2 : 1).trim().split(/\s+/, 3).map(Number);
      (normal ? normals : vertices).push(point.length === 3 && point.every(Number.isFinite) ? point : null);
      if (!normal && object) object.vertexCount++;
    } else if ((object || activeGroups.length) && /^f\s/.test(data)) {
      const indices = [], texcoords = [], normalIndices = [];
      for (const token of data.slice(1).trim().split(/\s+/)) {
        const [v, t, n] = token.split("/").map(Number);
        indices.push(v < 0 ? vertices.length + v : v - 1);
        texcoords.push(t < 0 ? uvs.length + t : t - 1);
        normalIndices.push(n < 0 ? normals.length+n : n-1);
      }
      if (indices.length >= 3) {
        const face = { indices, texcoords, normalIndices, material };
        if (object) object.faces.push(face);
        else activeGroups.forEach(group => group.faces.push(face));
      }
    }
  }
  return { vertices, normals, uvs, objects, libraries };
}

export function triangles(model: ReturnType<typeof parseObj>, object: ReturnType<typeof parseObj>["objects"][number], mirrorX = false) {
  const positions: number[] = [], uvs: number[] = [], normals:number[] = [];
  for (const face of object.faces) for (let j=1; j+1<face.indices.length; j++) {
    const corners = mirrorX ? [0,j+1,j] : [0,j,j+1];
    if (corners.some(i=>!model.vertices[face.indices[i]])) continue;
    for (const i of corners) {
      const [x,y,z] = model.vertices[face.indices[i]];
      positions.push(mirrorX ? -x : x,y,z);
      const normal = model.normals?.[face.normalIndices?.[i]];
      if (normal) normals.push(mirrorX ? -normal[0] : normal[0],normal[1],normal[2]);
      uvs.push(...(model.uvs[face.texcoords[i]] || [0,0]));
    }
  }
  const encode = (values: number[]) => Buffer.from(new Float32Array(values).buffer).toString("base64");
  return positions.length ? {positions:encode(positions),uvs:encode(uvs),normals:normals.length===positions.length ? encode(normals) : undefined} : undefined;
}

class MeshFiles {
  constructor(private readonly openDocument: (uri: string) => Pick<import('vscode-languageserver-textdocument').TextDocument, 'getText' | 'version'> = () => undefined) {}
  cache = new Map();
  private readonly objHeaders=new WeakMap<CatalogFile,{version:string;document:object;names:Promise<Set<string>>}>();
  async objNames(file:CatalogFile) {
    const document=this.openDocument(file.uri);
    const stat=!document && await fs.stat(file.full).catch(()=>undefined);
    if (!document && !stat) return;
    const version=document ? String(document.version) : [stat.mtimeMs,stat.ctimeMs,stat.size].join(":");
    const cached=this.objHeaders.get(file);
    if (cached?.version===version && cached.document===document) return cached.names;
    const names=readObjNames(file.full,document?.getText()).catch(()=>{
      // A transient read error should not suppress diagnostics until the next file change.
      if (this.objHeaders.get(file)?.names===names) this.objHeaders.delete(file);
      return undefined;
    });
    this.objHeaders.set(file,{version,document,names});
    return names;
  }
  previewCache = new PreviewCache();
  private buffers = new WeakMap<object,Map<boolean,ReturnType<typeof triangles>>>();

  previewTriangles(model:ReturnType<typeof parseObj>, object:ReturnType<typeof parseObj>["objects"][number], mirror:boolean) {
    let sides = this.buffers.get(object);
    if (!sides) this.buffers.set(object,sides=new Map());
    if (!sides.has(mirror)) sides.set(mirror,triangles(model,object,mirror));
    return sides.get(mirror);
  }

  private async previewKey(file) {
    if (!this.previewCache.directory || this.openDocument(file.uri)) return;
    const stat=await fs.stat(file.full).catch(()=>undefined);
    if (!stat) return;
    const key=[file.uri,stat.size,stat.mtimeMs,stat.ctimeMs];
    if (/\.obj$/i.test(file.full)) key.push("merged-obj-v2");
    else key.push("disk-v2");
    return key;
  }

  async previewDigest(file,name:string,mirror:boolean) {
    const key=await this.previewKey(file);
    if (key) return this.previewCache.resources.meshDigest(JSON.stringify(["triangles",file.uri,name,!!mirror]),
      JSON.stringify(key.slice(1)));
  }

  async previewSource(file, blend?: {blender:string;signal:AbortSignal}) {
    // A Blender file can link external assets. Open documents can contain unsaved geometry.
    const key = !blend && await this.previewKey(file);
    let loading:Promise<ReturnType<typeof parseObj>>;
    // A warm object list may be used long after this document was opened
    // for editing. Persistent cache fills must keep reading the disk version.
    const model = () => loading ??= this.model(file,blend,!!key);
    const names = async () => (await model())?.objects.filter(o=>o.faces.length).map(o=>o.name);
    const drawable = key ? await this.previewCache.meshes.get(["objects",...key],names) : await names();
    if (!drawable?.length) return;
    const objects = new Set(drawable);
    return async (name:string, mirror:boolean) => {
      if (!objects.has(name)) return;
      const build = async () => {
        const source = await model(), object = source?.objects.find(o=>o.name===name && o.faces.length);
        if (!object) return;
        // Persistent previews are already interned by content. Do not retain a
        // second triangle array in the per-object cache for a colliding path.
        return key ? triangles(source,object,mirror) : this.previewTriangles(source,object,mirror);
      };
      return key ? this.previewCache.resources.geometry(
        JSON.stringify(["triangles",file.uri,name,!!mirror]),JSON.stringify(key.slice(1)),build) : build();
    };
  }

  async model(file, blend?: {blender:string;signal:AbortSignal},diskOnly=false) {
    const doc = diskOnly ? undefined : this.openDocument(file.uri);
    const stamp = doc ? undefined : await fs.stat(file.full).catch(() => null);
    if (!stamp && !doc) return;
    const version = doc ? "open:" + doc.version : [stamp.mtimeMs,stamp.ctimeMs,stamp.size,blend?.blender].join(":");
    const cached = this.cache.get(file.uri);
    if (cached?.version === version && cached.doc === doc) return cached.model;
    let model;
    try {
      const text = doc?.getText();
      if (/\.blend$/i.test(file.full)) {
        if (!blend?.blender) return;
        model = fbxGeometry(await readBlendPreview(file.full,blend.blender,blend.signal));
      } else if (/\.fbx$/i.test(file.full)) {
        const bytes = text !== undefined && !text.startsWith("Kaydara FBX Binary") ? Buffer.from(text) : await fs.readFile(file.full);
        model = fbxGeometry(bytes);
      } else model = parseObj(text ?? await fs.readFile(file.full, "utf8"), "game");
    } catch { return; }
    if (this.cache.size >= 3) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(file.uri, { version, doc, model });
    return model;
  }

  candidates(doc,entry,ctx) {
    const catalog=ctx.catalog;
    if (!entry) return [];
    if (!isMesh(entry, ctx.meshColliders)) return [];
    const models = doc.sections.find(s => /^models$/i.test(s.name));
    return modelResources(entry.section,models).flatMap(r=>resourceFiles(catalog,r));
  }
  async resolve(doc, uri, entry, catalog, ctx = referenceContext(doc, uri, catalog), modelsByUri?: Map<string, Promise<ReturnType<typeof parseObj>>>, all = false) {
    const refs=this.candidates(doc,entry,ctx);
    const result = [];
    for (const { file } of refs) {
      let loading = modelsByUri?.get(file.uri);
      if (!loading) {
        loading = this.model(file);
        modelsByUri?.set(file.uri, loading);
      }
      const model = await loading;
      for (const object of model?.objects || []) {
        if (all || object.name === entry.value) result.push({ file, model, object, name: object.name, line: object.line, start: object.start });
      }
      if (!all && result.length) break;
    }
    return result;
  }
}

export { MeshFiles, objectHeader, parseObj };
