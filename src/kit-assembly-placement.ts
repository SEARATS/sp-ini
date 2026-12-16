import {Euler,Group,Matrix4,Quaternion,Vector3} from "three";
import type {KitMember} from "./kitbash-assets";
import type {KitPart} from "./kitbash-library";
import type {Vector} from "./entity-model";
import {memberFrame} from "./kitbash-frame";

export type PlacedMember={part:KitPart;position:Vector;rotation:Vector;scale:Vector};

// The placement preview needs one set of vertices for its bounds and contact
// point. Keep the INI references separate, parented to the first member.
export function assemblyPlacement(members:KitMember[]) {
  if (!members?.length) return;
  const frames=members.map(({chain})=>{
    const node=memberFrame(new Group(),chain);
    node.updateWorldMatrix(true,false);
    return node.matrixWorld;
  });
  if (!frames[0].determinant()) return;
  const inverse=frames[0].clone().invert();
  const root=new Matrix4();
  const positions=new Float32Array(members.reduce((n,m)=>n+Buffer.byteLength(m.geometry.positions,"base64")/4,0));
  const point=new Vector3();
  let offset=0;
  const references:PlacedMember[]=members.map(({part,geometry},i)=>{
    const local=i ? frames[i].premultiply(inverse) : frames[0].setPosition(0,0,0);
    const p=new Vector3(),q=new Quaternion(),s=new Vector3();
    local.decompose(p,q,s);
    q.normalize();
    const r=new Euler().setFromQuaternion(q,"YXZ");
    // Use the same decomposed transform as the INI even for scaled parents.
    local.compose(p,q,s);
    if (!i) root.copy(local);
    else local.premultiply(root);
    const bytes=Buffer.from(geometry.positions,"base64");
    const source=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
    for (let j=0;j<source.length;j+=3) {
      point.fromArray(source,j).applyMatrix4(local).toArray(positions,offset);
      offset+=3;
    }
    return {part,position:[-p.x,p.y,p.z],rotation:[r.x,-r.y,-r.z].map(v=>v*180/Math.PI) as Vector,scale:s.toArray()};
  });
  return {references,geometry:{positions:Buffer.from(positions.buffer).toString("base64"),uvs:""}};
}
