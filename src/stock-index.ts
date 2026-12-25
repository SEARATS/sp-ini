import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";
import {gunzip} from "node:zlib";
import type {CardBlur} from "./preview-blur";

export type StarterLists=Record<"hulls"|"aircraft"|"ground"|"statics"|"munitions"|"parts"|"assemblies",
  [label:string,caption:string,blur:CardBlur|null,key:string][]>;
export type StockIndex = {
  gallery?:StarterLists;
  sizes:number[];
  meshes:Record<string,Record<string,string>>;
  textures:Record<string,[name:string,preview:string,largeHash:string,smallHash:string]>;
  materials:Record<string,[preview:string,largeHash:string]>;
};

let index:Promise<StockIndex>;
export async function stockIndex(sizes:number[],source?:string) {
  // Only a prediction. Archive stamps and deferred validation remain authoritative.
  const load=(file:string)=>readFile(file)
    .then(bytes=>promisify(gunzip)(bytes))
    .then(bytes=>JSON.parse(bytes.toString("utf8")) as StockIndex)
    .catch(()=>undefined);
  if (!source) index ??= load(join(__dirname,"../dist/stock-preview-index.json.gz"));
  const value=await (source ? load(source) : index);
  if (value?.sizes?.length===3 && value.sizes.every((size,i)=>size===sizes[i])) return value;
}

export function stockScope(scope:string) {
  return scope.replace(/^\/+|\/+$/g,"").toLowerCase();
}
