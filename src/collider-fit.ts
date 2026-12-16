import {Box3,Euler,Matrix4,Quaternion,Vector3} from "three";
import {ConvexHull} from "three/examples/jsm/math/ConvexHull.js";

export interface PrimitiveFit {
  type:"Box"|"Sphere";
  center:Vector3;
  rotation:Quaternion;
  size:Vector3;
}
export interface ColliderFit {
  volume:number;
  box:PrimitiveFit;
  sphere:PrimitiveFit;
  best:PrimitiveFit;
  delta:number;
  nearPerfect:boolean;
  split:(count:number)=>{parts:PrimitiveFit[];delta:number};
}

function volume(p:PrimitiveFit) {
  return p.size.x*p.size.y*p.size.z*(p.type==="Sphere" ? Math.PI/6 : 1);
}

function box(bounds:Box3,rotation:Quaternion):PrimitiveFit {
  return {type:"Box",center:bounds.getCenter(new Vector3()).applyQuaternion(rotation),
    rotation,size:bounds.getSize(new Vector3())};
}

function spansVolume(points:Vector3[]) {
  if (points.length<4) return false;
  const delta=points.map(v=>v.clone().sub(points[0]));
  const longest=(a:Vector3[])=>a.reduce((l,v)=>l.lengthSq()>v.lengthSq() ? l : v);
  const x=longest(delta),normal=longest(delta.map(v=>v.clone().cross(x))).normalize();
  return delta.some(v=>Math.abs(normal.dot(v))>x.length()*1e-7);
}

// The game cooks a convex mesh, so fit its hull rather than summing the
// signed volumes of the input faces (which may be concave or unwelded).
export function colliderFit(positions:ArrayLike<number>):ColliderFit|undefined {
  if (positions.length%3 || positions.length>300000) return;
  const unique=new Map<string,Vector3>();
  for (let i=0;i<positions.length;i+=3) {
    const x=positions[i],y=positions[i+1],z=positions[i+2];
    if (![x,y,z].every(Number.isFinite)) return;
    unique.set(x+","+y+","+z,new Vector3(x,y,z));
    if (unique.size>4096) return;
  }
  const points=[...unique.values()];
  if (!spansVolume(points)) return;
  const hull=new ConvexHull().setFromPoints(points);
  const edges:[Vector3,Vector3][]=[];
  const center=new Box3().setFromPoints(points).getCenter(new Vector3());
  let actual=0;
  for (const face of hull.faces) {
    for (let i=0;i<3;i++) {
      const e=face.getEdge(i);
      edges.push([e.tail().point,e.head().point]);
    }
    actual+=face.area*face.normal.dot(face.midpoint.clone().sub(center))/3;
  }
  if (!(actual>0 && Number.isFinite(actual))) return;
  const radius=Math.sqrt(points.reduce((r,v)=>Math.max(r,v.distanceToSquared(center)),0));
  const sphere:PrimitiveFit={type:"Sphere",center,rotation:new Quaternion(),size:new Vector3().setScalar(radius*2)};
  let chosen=box(new Box3().setFromPoints(points),new Quaternion());
  // Search a bounded set of face/edge frames, starting with large faces.
  for (const face of hull.faces.sort((a,b)=>b.area-a.area).slice(0,24)) {
    for (let i=0;i<3;i++) {
      const edge=face.getEdge(i);
      const x=edge.head().point.clone().sub(edge.tail().point).normalize();
      const y=face.normal.clone().cross(x).normalize();
      const rotation=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,face.normal)).normalize();
      const inverse=rotation.clone().invert(),v=new Vector3(),bounds=new Box3();
      for (const p of points) bounds.expandByPoint(v.copy(p).applyQuaternion(inverse));
      const candidate=box(bounds,rotation);
      if (volume(candidate)<volume(chosen)*(1-1e-9)) chosen=candidate;
    }
  }
  const best=volume(sphere)<volume(chosen) ? sphere : chosen;
  const excess=(n:number)=>Math.max(0,n/actual-1);
  // Slice the convex hull into disjoint slabs. Include every edge-plane
  // intersection so the union also contains faces between sparse vertices.
  function split(count:number) {
    if (!Number.isInteger(count) || count<1 || count>8) throw Error("Choose between one and eight boxes.");
    let parts=[chosen],total=volume(chosen);
    if (count>1) {
      const inverse=chosen.rotation.clone().invert();
      const local=new Map(points.map(p=>[p,p.clone().applyQuaternion(inverse)]));
      const bounds=new Box3().setFromPoints([...local.values()]);
      for (const axis of ["x","y","z"] as const) {
        const slabs=Array.from({length:count},()=>new Box3());
        const start=bounds.min[axis],step=chosen.size[axis]/count;
        for (const p of local.values()) slabs[Math.min(count-1,Math.floor((p[axis]-start)/step))].expandByPoint(p);
        for (let i=1;i<count;i++) {
          const plane=start+step*i;
          for (const [a,b] of edges) {
            const p=local.get(a),q=local.get(b);
            if (p[axis]===q[axis]) continue;
            const t=(plane-p[axis])/(q[axis]-p[axis]);
            if (t<0 || t>1) continue;
            const cut=p.clone().lerp(q,t);
            slabs[i-1].expandByPoint(cut);
            slabs[i].expandByPoint(cut);
          }
        }
        if (slabs.some(s=>s.isEmpty())) continue;
        const candidate=slabs.map(s=>box(s,chosen.rotation));
        const sum=candidate.reduce((n,p)=>n+volume(p),0);
        if (sum<total*(1-1e-9)) {total=sum;parts=candidate;}
      }
    }
    return {parts,delta:excess(total)};
  }
  const delta=excess(volume(best));
  // Volume alone misses clipped corners. For every outward hull plane,
  // limit the primitive's support to 1% beyond the plane, relative to its
  // radius in that direction. A thin axis matters as much as a long one.
  const inverse=best.rotation.clone().invert();
  const nearPerfect=delta<=.01 && hull.faces.every(face=>{
    const n=face.normal.clone().applyQuaternion(inverse);
    const support=best.type==="Sphere" ? radius :
      (Math.abs(n.x)*best.size.x+Math.abs(n.y)*best.size.y+Math.abs(n.z)*best.size.z)/2;
    const distance=face.normal.dot(face.midpoint.clone().sub(best.center));
    return distance>=.99*support;
  });
  return {volume:actual,box:chosen,sphere,best,delta,nearPerfect,split};
}

// The viewer mirrors the Unity X axis. Keep the outline in preview space
// and convert to Sea Power's local coordinates only for the draft.
export function colliderDraft(name:string,parts:PrimitiveFit[],used:string[]=[]) {
  const format=(v:number[])=>v.map(x=>Number(x.toPrecision(9))).join(",");
  const taken=new Set(used.map(s=>s.toLowerCase()));
  return parts.map((p,i)=>{
    const e=new Euler().setFromQuaternion(p.rotation,"YXZ");
    const base=name.replace(/[\r\n\[\]#;=]/g,"_")+"_fit_"+(i+1);
    let id=base;
    for (let k=2;taken.has(id.toLowerCase());k++) id=base+"_"+k;
    taken.add(id.toLowerCase());
    return ["["+id+"]","Collider="+p.type,"Position="+format([-p.center.x,p.center.y,p.center.z]),
      "Rotation="+format([e.x,-e.y,-e.z].map(n=>n*180/Math.PI)),"Scale="+format(p.size.toArray())].join("\n");
  }).join("\n\n");
}
