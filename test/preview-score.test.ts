import test from "node:test";
import assert from "node:assert/strict";
import {BoxGeometry} from "three";
import {comparePreview,decodePreview} from "@searats/lodhash";
import {inspectSurface,previewRanker,surfaceError} from "../scripts/preview-score";
import {meshHint,previewBudget} from "../scripts/mesh-hint";

function box(w=1,h=1,d=1,x=0,y=0,z=0) {
  const geometry=new BoxGeometry(w,h,d).translate(x,y,z).toNonIndexed();
  return geometry.getAttribute("position").array as Float32Array;
}

test("surface comparison ignores winding, rejects zero area and measures both directions",()=>{
  const original=box(),flipped=original.slice();
  for (let i=0;i<flipped.length;i+=9) {
    flipped.copyWithin(i,i+3,i+6);
    flipped.set(original.subarray(i,i+3),i+3);
  }
  assert.equal(inspectSurface(new Float32Array(9)),undefined);
  const source=inspectSurface(original);
  const exact=surfaceError(source,inspectSurface(flipped));
  assert.ok(exact.mean<1e-7 && exact.p95<1e-7 && exact.normal<1e-7 && exact.tip===0);
  const extra=inspectSurface(Float32Array.of(...original,...box(.4,.4,.4)));
  const a=surfaceError(source,extra),b=surfaceError(extra,source);
  assert.ok(a.mean>.01 && a.p95>.29 && a.tip===0);
  assert.ok(Math.abs(a.mean-b.mean)<1e-8);
});

test("surface normals penalize a perpendicular face regardless of winding",()=>{
  const horizontal=inspectSurface(Float32Array.of(0,0,0, 1,0,0, 0,0,1));
  const vertical=inspectSurface(Float32Array.of(0,0,0, 1,0,0, 0,1,0));
  assert.equal(surfaceError(horizontal,vertical).normal,1);
});

test("a small protrusion still counts when it falls outside the 95th percentile",()=>{
  const body=box(1,.2,.2);
  const mast=box(.001,.4,.001,0,.3);
  const error=surfaceError(inspectSurface(body),inspectSurface(Float32Array.of(...body,...mast)));
  assert.ok(error.p95<1e-6 && error.tip>.39);
});

test("the stock baker selects the highest composite rank and restores its pivot",()=>{
  const positions=Float32Array.of(...box(1,.25,.5),...box(.2,.5,.25,0,.125));
  const rank=previewRanker(positions,[0,.125,0],1);
  const values=new Map<string,number>();
  const options={maxChars:previewBudget(1,positions.length/9,1),rankPreview:fit=>{
    const value=rank(fit);
    values.set(fit.hash,value);
    return value;
  }};
  const comparison=comparePreview(positions,options);
  const hint=meshHint({positions:Buffer.from(positions.buffer).toString("base64"),uvs:""});
  assert.ok(values.size>=3);
  assert.equal(hint[0],comparison[comparison.winner].hash);
  assert.equal(values.get(hint[0]),Math.max(...values.values()));
  assert.deepEqual(hint.slice(1),[0,.125,0,1]);
  assert.ok(decodePreview(hint[0]).indices.length);
});
