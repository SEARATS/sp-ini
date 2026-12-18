import {decodePreview} from "@searats/lodhash";

// The codec normalizes to a unit box. Keep the pivot and scale for INI assemblies.
export type MeshHint = [lod:string,x:number,y:number,z:number,span:number];

export function hintSurface(hint:MeshHint) {
  if (!Array.isArray(hint) || hint.length!==5 || !hint.slice(1).every(Number.isFinite) || hint[4]<=0) return;
  const [hash,x,y,z,span]=hint;
  if (typeof hash!=="string" || hash.length>256 || /^L2(?:-[\w-]{5})?[M-Q_]/.test(hash)) return;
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
