import {encodePreview,decodePreview} from "@searats/lodhash";

// The codec normalizes to a unit box. Keep the pivot and scale for INI assemblies.
export type MeshHint = [lod:string,x:number,y:number,z:number,span:number];

function floats(text:string) {
  const bytes=Buffer.from(text,"base64");
  return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
}

export function meshHint(data:{positions:string;uvs:string}):MeshHint | undefined {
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
  const lod=encodePreview(positions,{uvs:uvs.length===positions.length/3*2 ? uvs : undefined});
  return [lod,x,y,z,span];
}

export function hintSurface(hint:MeshHint) {
  if (!Array.isArray(hint) || hint.length!==5 || !hint.slice(1).every(Number.isFinite) || hint[4]<=0) return;
  const [hash,x,y,z,span]=hint;
  if (typeof hash!=="string" || hash.length>36 || /^L2(?:-[\w-]{5})?[M-Q_]/.test(hash)) return;
  try {
    const mesh=decodePreview(hash,{detail:12});
    const positions=new Float32Array(mesh.indices.length*3);
    const uvs=new Float32Array(mesh.indices.length*2);
    for (let i=0;i<mesh.indices.length;i++) {
      const j=mesh.indices[i];
      positions[3*i]=x+mesh.positions[3*j]*span;
      positions[3*i+1]=y+mesh.positions[3*j+1]*span;
      positions[3*i+2]=z+mesh.positions[3*j+2]*span;
      if (mesh.uvs) {
        uvs[2*i]=mesh.uvs[2*j];
        uvs[2*i+1]=mesh.uvs[2*j+1];
      }
    }
    return {positions,uvs};
  } catch { /* Damaged hints never prevent the exact pass. */ }
}
