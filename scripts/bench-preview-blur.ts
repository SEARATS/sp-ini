// pnpm exec tsx scripts/bench-preview-blur.ts [stock-preview-index.json.gz]
// Decoding only. Index I/O, validation, GPU uploads and the view's memoization
// are deliberately outside the timed region.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {cpus} from "node:os";
import {gunzipSync} from "node:zlib";
import {decode} from "blurhash";
import {decodePreview,hintSize,previewPixels} from "../src/preview-blur";
import type {StockIndex} from "../src/stock-index";

const input=readFileSync(process.argv[2] ?? "dist/stock-preview-index.json.gz");
const index:StockIndex=JSON.parse(gunzipSync(input).toString());
const rows=Object.values(index.textures);
const reference=(hash:string)=>decode(hash,hintSize,hintSize);
const variants=[
  {label:"4x3 reference",slot:4,run:reference},
  {label:"9x9 reference",slot:1,run:reference},
  {label:"9x9 optimized",slot:1,run:decodePreview},
  {label:"9x9 with color adjustment",slot:1,run:previewPixels}
] as const;
assert.ok(rows.length && rows.every(r=>r[1].length===166 && r[4]?.length===28));
console.log(process.version,cpus()[0].model,rows.length,"texture paths,",hintSize+"x"+hintSize,"RGBA");
for (const {run,slot} of variants) for (const row of rows.slice(0,256)) run(row[slot]);
const times=variants.map(()=>[] as number[]);
let checksum=0;
for (let i=0;i<rows.length;i++) {
  // Rotate order to distribute scheduling noise and JIT effects.
  const row=rows[i];
  const outputs:Uint8ClampedArray[]=[];
  for (let j=0;j<variants.length;j++) {
    const k=(i+j)%variants.length,{slot,run}=variants[k];
    const hash=row[slot],start=performance.now();
    const pixels=run(hash);
    times[k].push((performance.now()-start)*1000);
    outputs[k]=pixels;
    checksum+=pixels[(i*4)%pixels.length];
  }
  assert.deepEqual(outputs[2],outputs[1],"Optimized decode differs from reference at path "+i);
}
for (const [i,t] of times.entries()) {
  t.sort((a,b)=>a-b);
  const total=t.reduce((a,b)=>a+b,0);
  console.log(variants[i].label,JSON.stringify({
    medianUs:+t[Math.floor(t.length*.5)].toFixed(2),p95Us:+t[Math.floor(t.length*.95)].toFixed(2),
    meanUs:+(total/t.length).toFixed(2),totalMs:+(total/1000).toFixed(1)
  }));
}
console.log("All decoded pixels matched. Checksum",checksum);
