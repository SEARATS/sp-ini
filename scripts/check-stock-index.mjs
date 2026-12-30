import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {isBlurhashValid} from "blurhash";
import assert from "node:assert/strict";

const read=file=>JSON.parse(gunzipSync(readFileSync(file),{maxOutputLength:64*1024*1024}));
const data=read(process.argv[2] || "dist/stock-preview-index.json.gz");
let previous;
if (process.argv[3]) {
  try { previous=read(process.argv[3]); }
  catch { console.warn("Ignoring unreadable comparison index. Validating staged output in full."); }
}
const hash=value=>typeof value==="string" && /^[0-9a-f]{64}$/.test(value);
const blur=value=>typeof value==="string" && value[0]==="|" && isBlurhashValid(value).result;
const card=value=>Array.isArray(value) && value.length===6 && blur(value[0]) && value.slice(1).every(Number.isFinite) &&
  Math.abs(value[1])<=90 && value[4]>0 && value[5]>0;
assert.deepEqual(Object.keys(data).sort(),["gallery","materials","meshes","sizes","textures"]);
assert.ok(data.sizes.length===3 && data.sizes.every(n=>Number.isSafeInteger(n) && n>0));
for (const tab of ["hulls","aircraft","ground","statics","munitions","parts","assemblies"]) {
  const rows=data.gallery[tab];
  const count=rows.filter(row=>row[2]).length;
  console.log(tab,count,"previews for",rows.length,"cards");
  assert.equal(new Set(rows.map(row=>row[3])).size,rows.length,"Duplicate card identity in "+tab);
  const prior=previous?.gallery?.[tab];
  if (prior && JSON.stringify(previous.sizes)===JSON.stringify(data.sizes)) {
    const before=prior.filter(row=>row[2]).length;
    if (count<before || rows.length<prior.length)
      console.warn("Preview coverage decreased in "+tab+" (previously "+before+" of "+prior.length+").");
  }
  assert.ok(rows.length && rows.some(row=>row[2]) && rows.every(row=>row.length===4 && typeof row[3]==="string" && row[3].length>0 &&
    typeof row[0]==="string" && typeof row[1]==="string" && (row[2]===null || card(row[2]))),tab);
}
const meshes=Object.values(data.meshes).flatMap(model=>Object.values(model));
const textures=Object.values(data.textures);
const materials=Object.values(data.materials);
assert.ok(meshes.length && meshes.every(hash),"Invalid mesh fingerprints");
const unique=new Set(meshes);
assert.ok(textures.length && textures.every(row=>Array.isArray(row) && row.length===4 &&
  typeof row[0]==="string" && blur(row[1]) && hash(row[2]) && hash(row[3])),"Invalid texture fingerprints");
assert.ok(materials.length && materials.every(row=>Array.isArray(row) && row.length===2 &&
  blur(row[0]) && hash(row[1])),"Invalid material placeholders");
console.log(meshes.length,"mesh paths,",unique.size,"unique geometries,",textures.length,
  "texture paths,",new Set(textures.map(row=>row[2])).size,"unique large previews,",materials.length,"material placeholders");
