import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";
import {gunzip} from "node:zlib";

export type StarterLists=Record<"hulls"|"aircraft"|"ground"|"statics"|"munitions"|"parts"|"assemblies",
  [label:string,caption:string,blur:string|null][]>;
export type StockIndex = {
  gallery?:StarterLists;
  sizes:number[];
  previews?:Record<string,import("./lodhash").MeshHint>;
  scales?:Record<string,Record<string,[number,number,number]>>;
  meshes:Record<string,Record<string,string>>;
  textures:Record<string,[name:string,preview:string,largeHash:string,smallHash:string,collision:string]>;
  materials:Record<string,[preview:string,collision:string,largeHash:string]>;
};

let index:Promise<StockIndex>;
export async function stockIndex(sizes:number[]) {
  // Only a prediction. Archive stamps and deferred validation remain authoritative.
  index ??= readFile(join(__dirname,"../dist/stock-preview-index.json.gz"))
    .then(bytes=>promisify(gunzip)(bytes))
    .then(bytes=>JSON.parse(bytes.toString("utf8")) as StockIndex)
    .catch(()=>undefined);
  const value=await index;
  if (value?.sizes?.length===3 && value.sizes.every((size,i)=>size===sizes[i])) return value;
}

export function stockScope(scope:string) {
  return scope.replace(/^\/+|\/+$/g,"").toLowerCase();
}
