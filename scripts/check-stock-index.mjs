import {decodePreview} from "@searats/lodhash";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {isBlurhashValid} from "blurhash";
import assert from "node:assert/strict";

const data=JSON.parse(gunzipSync(readFileSync("dist/stock-preview-index.json.gz"),{maxOutputLength:64*1024*1024}));
const hash=value=>typeof value==="string" && /^[0-9a-f]{64}$/.test(value);
// The first base83 digit carries both component counts (4×3 and 9×9).
const blur=(value,header)=>typeof value==="string" && value[0]===header && isBlurhashValid(value).result;
assert.deepEqual(Object.keys(data).sort(),["gallery","materials","meshes","previews","scales","sizes","textures"]);
assert.ok(data.sizes.length===3 && data.sizes.every(n=>Number.isSafeInteger(n) && n>0));
for (const tab of ["hulls","aircraft","ground","statics","munitions","parts","assemblies"]) {
  const rows=data.gallery[tab];
  assert.ok(rows.length && rows.some(row=>row[2]) && rows.every(row=>row.length===3 &&
    typeof row[0]==="string" && typeof row[1]==="string" && (row[2]===null || blur(row[2],"|"))),tab);
}
const meshes=Object.values(data.meshes).flatMap(model=>Object.values(model));
const textures=Object.values(data.textures);
const materials=Object.values(data.materials);
assert.ok(meshes.length && meshes.every(hash),"Invalid mesh fingerprints");
const unique=new Set(meshes);
const hints=Object.entries(data.previews);
assert.ok(hints.length,"Missing LodHash previews");
for (const [key,entry] of hints) {
  assert.ok(unique.has(key) && Array.isArray(entry) && entry.length===5 && entry.slice(1).every(Number.isFinite) && entry[4]>0);
  const [lod]=entry;
  assert.ok(lod.length<=36 && !/^L2(?:-[\w-]{5})?[M-Q_]/.test(lod));
  assert.ok(decodePreview(lod,{detail:8}).indices.length);
}
for (const model of Object.values(data.scales)) for (const scale of Object.values(model))
  assert.ok(Array.isArray(scale) && scale.length===3 && scale.every(Number.isFinite));
console.log(hints.length,"LodHash previews");
assert.ok(textures.length && textures.every(row=>Array.isArray(row) && row.length===5 &&
  typeof row[0]==="string" && blur(row[1],"|") && hash(row[2]) && hash(row[3]) && blur(row[4],"L")),"Invalid texture fingerprints");
assert.ok(materials.length && materials.every(row=>Array.isArray(row) && row.length===3 &&
  blur(row[0],"|") && blur(row[1],"L") && hash(row[2])),"Invalid material placeholders");
console.log(meshes.length,"mesh paths,",new Set(meshes).size,"unique geometries,",textures.length,
  "texture paths,",new Set(textures.map(row=>row[2])).size,"unique large previews,",materials.length,"material placeholders");
