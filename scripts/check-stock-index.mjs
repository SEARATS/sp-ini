import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {isBlurhashValid} from "blurhash";
import assert from "node:assert/strict";

const data=JSON.parse(gunzipSync(readFileSync("dist/stock-preview-index.json.gz"),{maxOutputLength:64*1024*1024}));
const hash=value=>typeof value==="string" && /^[0-9a-f]{64}$/.test(value);
// The first base83 digit carries both component counts (4×3 and 9×9).
const blur=(value,header)=>typeof value==="string" && value[0]===header && isBlurhashValid(value).result;
assert.deepEqual(Object.keys(data).sort(),["materials","meshes","sizes","textures"]);
assert.ok(data.sizes.length===3 && data.sizes.every(n=>Number.isSafeInteger(n) && n>0));
const meshes=Object.values(data.meshes).flatMap(model=>Object.values(model));
const textures=Object.values(data.textures);
const materials=Object.values(data.materials);
assert.ok(meshes.length && meshes.every(hash),"Invalid mesh fingerprints");
assert.ok(textures.length && textures.every(row=>Array.isArray(row) && row.length===5 &&
  typeof row[0]==="string" && blur(row[1],"|") && hash(row[2]) && hash(row[3]) && blur(row[4],"L")),"Invalid texture fingerprints");
assert.ok(materials.length && materials.every(row=>Array.isArray(row) && row.length===3 &&
  blur(row[0],"|") && blur(row[1],"L") && hash(row[2])),"Invalid material placeholders");
console.log(meshes.length,"mesh paths,",new Set(meshes).size,"unique geometries,",textures.length,
  "texture paths,",new Set(textures.map(row=>row[2])).size,"unique large previews,",materials.length,"material placeholders");
