import {encodePreview} from "@searats/lodhash";
import {previewRanker} from "./preview-score";
import type {MeshHint} from "../src/lodhash";

function floats(text:string) {
  const bytes=Buffer.from(text,"base64");
  return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
}

// Reserve up to 72 extra characters each for extent and triangle count,
// and up to 48 for reuse. The encoder may finish early on simple shapes.
export function previewBudget(span:number,triangles:number,references:number) {
  const size=Math.min(72,12*Math.log2(Math.max(1,span)));
  const complexity=Math.min(72,12*Math.log2(Math.max(1,triangles/16)));
  const reuse=Math.min(48,12*Math.log2(Math.max(1,references)));
  return 64+Math.round(size+complexity+reuse);
}

export function meshHint(data:{positions:string;uvs:string},references=1):MeshHint | undefined {
  const positions=floats(data.positions);
  if (!positions.length || positions.length%9) return;
  const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
  for (let i=0;i<positions.length;i++) {
    const a=i%3;
    low[a]=Math.min(low[a],positions[i]);
    high[a]=Math.max(high[a],positions[i]);
  }
  const span=Math.max(...high.map((v,i)=>v-low[i]));
  if (!Number.isFinite(span) || !span) return;
  const [x,y,z]=high.map((v,i)=>(v+low[i])/2);
  const uvs=floats(data.uvs);
  // Never use encode(), which can embed small meshes verbatim.
  const maxChars=previewBudget(span,positions.length/9,references);
  const rankPreview=previewRanker(positions,[x,y,z],span);
  const lod=encodePreview(positions,{
    maxChars,rankPreview,uvs:uvs.length===positions.length/3*2 ? uvs : undefined
  });
  return [lod,x,y,z,span];
}
