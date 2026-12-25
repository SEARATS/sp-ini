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

// Each frame defines a cutting direction (local Z). Within a slab we can
// rotate about that axis independently without introducing overlap.
function partition(points:Vector3[],edges:[Vector3,Vector3][],frame:Quaternion,count:number) {
  const inverse=frame.clone().invert();
  const local=new Map(points.map(p=>[p,p.clone().applyQuaternion(inverse)]));
  const sorted=[...local.values()].sort((a,b)=>a.z-b.z);
  const low=sorted[0].z,high=sorted.at(-1).z,span=high-low;
  const dense=points.length>256;
  const steps=dense ? count*2 : Math.max(12,count*2);
  const cuts=Array.from({length:steps+1},(_,i)=>low+span*i/steps);
  // Include the old equal spacing and real breakpoints, such as a shoulder
  // where a tapered end joins a constant-width middle.
  for (let i=1;i<count;i++) cuts.push(low+span*i/count);
  if (!dense) for (let i=0;i<sorted.length;i+=Math.ceil(sorted.length/12)) cuts.push(sorted[i].z);
  cuts.sort((a,b)=>a-b);
  const planes=[low];
  for (const z of cuts) if (z-planes.at(-1)>span*1e-7 && high-z>span*1e-7) planes.push(z);
  planes.push(high);
  const n=planes.length-1;
  const slices=Array.from({length:n},()=>[] as Vector3[]);
  let index=0;
  for (const p of sorted) {
    while (index<n-1 && p.z>planes[index+1]) index++;
    slices[index].push(p);
  }
  // Vertices alone miss faces between cuts. Include every intersection on
  // both sides of the cut so each box encloses its complete clipped hull.
  for (const [a,b] of edges) {
    const p=local.get(a),q=local.get(b);
    if (p.z===q.z) continue;
    for (let i=1;i<n;i++) {
      const t=(planes[i]-p.z)/(q.z-p.z);
      if (t<0 || t>1) continue;
      const cut=p.clone().lerp(q,t);
      slices[i-1].push(cut);
      slices[i].push(cut);
    }
  }
  const choices=Array.from({length:n},()=>[] as PrimitiveFit[]);
  const angles=dense ? 4 : 12;
  for (let angle=0;angle<angles;angle++) {
    const twist=new Quaternion().setFromAxisAngle(new Vector3(0,0,1),Math.PI*angle/(2*angles));
    const rotation=frame.clone().multiply(twist);
    twist.invert();
    const v=new Vector3();
    const cells=slices.map(slice=>{
      const bounds=new Box3();
      for (const p of slice) bounds.expandByPoint(v.copy(p).applyQuaternion(twist));
      return bounds;
    });
    for (let start=0;start<n;start++) {
      const bounds=new Box3();
      for (let end=start+1;end<=n;end++) {
        bounds.union(cells[end-1]);
        const old=choices[start][end];
        const size=bounds.getSize(v);
        if (!old || size.x*size.y*size.z<volume(old)*(1-1e-9)) choices[start][end]=box(bounds,rotation);
      }
    }
  }
  // Cheapest chain of up to count adjacent intervals, allowing unequal widths.
  let costs=[{total:0,parts:[] as PrimitiveFit[]}];
  for (let k=1;k<=count;k++) {
    const next=costs.slice();
    for (let end=1;end<=n;end++) for (let start=0;start<end;start++) {
      if (!costs[start]) continue;
      const part=choices[start][end],total=costs[start].total+volume(part);
      if (!next[end] || total<next[end].total*(1-1e-9))
        next[end]={total,parts:[...costs[start].parts,part]};
    }
    costs=next;
  }
  return costs[n];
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
  const splits=new Map<number,ReturnType<ColliderFit["split"]>>();
  function split(count:number) {
    if (!Number.isInteger(count) || count<1 || count>8) throw Error("Choose between one and eight boxes.");
    if (splits.has(count)) return splits.get(count);
    let result={parts:[chosen],total:volume(chosen)};
    if (count>1 && result.total>actual*(1+1e-7)) {
      const axes=[new Vector3(1,0,0),new Vector3(0,1,0),new Vector3(0,0,1)].map(v=>v.applyQuaternion(chosen.rotation));
      const directions=axes.slice();
      for (const face of hull.faces) {
        if (directions.length>=6) break;
        if (!directions.some(v=>Math.abs(v.dot(face.normal))>.995)) directions.push(face.normal);
      }
      if (points.length<=256) for (let i=0;i<3;i++) for (const sign of [-1,1])
        directions.push(axes[i].clone().addScaledVector(axes[(i+1)%3],sign).normalize());
      for (const z of directions) {
        const ref=axes.find(v=>Math.abs(v.dot(z))<.8);
        const y=z.clone().cross(ref).normalize(),x=y.clone().cross(z);
        const frame=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z)).normalize();
        const candidate=partition(points,edges,frame,count);
        if (candidate.total<result.total*(1-1e-9)) result=candidate;
      }
    }
    const splitResult={parts:result.parts,delta:excess(result.total)};
    splits.set(count,splitResult);
    return splitResult;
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

// Both the draft and the editor action must undo the viewer's X reflection.
export function primitiveFields(p:PrimitiveFit) {
  const format=(v:number[])=>v.map(x=>Number(x.toPrecision(9))).join(",");
  // Three switches to a singular solution early, dropping roll on long,
  // nearly vertical boxes. Use both axes until the roll is truly ambiguous.
  const matrix=new Matrix4().makeRotationFromQuaternion(p.rotation),m=matrix.elements;
  const cosPitch=Math.hypot(m[1],m[5]);
  const e=cosPitch<1e-10 ? new Euler().setFromRotationMatrix(matrix,"YXZ")
    : new Euler(Math.atan2(-m[9],cosPitch),Math.atan2(m[8],m[10]),Math.atan2(m[1],m[5]),"YXZ");
  return {Collider:p.type,Position:format([-p.center.x,p.center.y,p.center.z]),
    Rotation:format([e.x,-e.y,-e.z].map(n=>n*180/Math.PI)),Scale:format(p.size.toArray())};
}

export function suggestedPrimitive(type:PrimitiveFit["type"],scale:number[]) {
  return type!=="Sphere" || new Set(scale).size===1;
}

export function colliderDraft(name:string,parts:PrimitiveFit[],used:string[]=[]) {
  const taken=new Set(used.map(s=>s.toLowerCase()));
  return parts.map((p,i)=>{
    const base=name.replace(/[\r\n\[\]#;=]/g,"_")+"_fit_"+(i+1);
    let id=base;
    for (let k=2;taken.has(id.toLowerCase());k++) id=base+"_"+k;
    taken.add(id.toLowerCase());
    return ["["+id+"]",...Object.entries(primitiveFields(p)).map(([key,value])=>key+"="+value)].join("\n");
  }).join("\n\n");
}
