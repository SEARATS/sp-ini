import {Matrix3,Raycaster,Sphere,Vector3,type BufferGeometry,type Mesh} from "three";

export type SnapKind="vertex"|"edge"|"face"|"hole"|"coplanar";
type Anchor={point:Vector3;normal:Vector3;kind?:SnapKind};
type Topology={holes:Anchor[];neighbors:Int32Array;centers:Map<number,Vector3|null>};
const cache=new WeakMap<BufferGeometry,Topology>();

// Imported triangle soups split shared vertices at UV and normal seams. Weld by
// position before counting edges, then only accept closed, unbranched outlines.
function topology(geometry:BufferGeometry) {
  const cached=cache.get(geometry);
  if (cached) return cached;
  const pos=geometry.getAttribute("position"),index=geometry.index;
  const ids=new Map<string,number>(),points:Vector3[]=[],edges=new Map<number,number>();
  const stride=pos.count+1;
  function vertex(i:number) {
    const j=index?index.getX(i):i;
    const x=pos.getX(j),y=pos.getY(j),z=pos.getZ(j);
    const key=x+","+y+","+z;
    let id=ids.get(key);
    if (id===undefined) {id=points.length;ids.set(key,id);points.push(new Vector3(x,y,z));}
    return id;
  }
  const adjacent=new Int32Array(index?.count??pos.count).fill(-1);
  function edge(a:number,b:number,slot:number) {
    const key=Math.min(a,b)*stride+Math.max(a,b);
    const first=edges.get(key);
    if (first===undefined) {edges.set(key,slot);return;}
    if (first<0) return;
    if (adjacent[first]!==-1) {
      // More than two faces on this edge. Don't traverse the ambiguous seam.
      adjacent[adjacent[first]]=adjacent[first]=-1;
      edges.set(key,-1);
      return;
    }
    adjacent[first]=slot;adjacent[slot]=first;
  }
  for (let i=0;i+2<(index?.count??pos.count);i+=3) {
    const a=vertex(i),b=vertex(i+1),c=vertex(i+2);
    if (a===b || b===c || c===a) continue;
    edge(a,b,i);edge(b,c,i+1);edge(c,a,i+2);
  }
  const neighbors=new Map<number,number[]>();
  function link(a:number,b:number) {
    if (!neighbors.has(a)) neighbors.set(a,[]);
    neighbors.get(a).push(b);
  }
  for (const [key,first] of edges) if (first>=0 && adjacent[first]===-1) {
    const a=Math.floor(key/stride),b=key%stride;
    link(a,b);link(b,a);
  }
  const seen=new Set<number>(),anchors:Anchor[]=[];
  for (const start of neighbors.keys()) {
    if (seen.has(start)) continue;
    const ring:Vector3[]=[];
    let prev=-1,id=start;
    while (!seen.has(id)) {
      seen.add(id);
      const next=neighbors.get(id);
      if (next.length!==2) break;
      ring.push(points[id]);
      [prev,id]=[id,next[0]===prev?next[1]:next[0]];
    }
    if (id!==start || ring.length<3) continue;
    const normal=new Vector3(),point=new Vector3(),cross=new Vector3();
    let perimeter=0;
    for (let i=0;i<ring.length;i++) {
      const a=ring[i],b=ring[(i+1)%ring.length],length=a.distanceTo(b);
      normal.add(cross.crossVectors(a,b));
      point.addScaledVector(a,length).addScaledVector(b,length);
      perimeter+=length;
    }
    if (!normal.lengthSq() || !perimeter) continue;
    normal.normalize();point.divideScalar(2*perimeter);
    if (ring.some(p=>Math.abs(normal.dot(p)-normal.dot(point))>perimeter*0.005)) continue;
    anchors.push({point,normal});
  }
  const result:Topology={holes:anchors,neighbors:adjacent,centers:new Map()};
  cache.set(geometry,result);
  return result;
}

export function boundaryCenters(geometry:BufferGeometry) {
  return topology(geometry).holes;
}

// Keep local panels selectable even when they belong to a much larger plane.
// Weight by triangle area so uneven triangulation doesn't shift the center.
function coplanarCenters(geometry:BufferGeometry,seed:number) {
  const {neighbors,centers}=topology(geometry);
  const pos=geometry.getAttribute("position"),index=geometry.index;
  const vertex=(i:number)=>new Vector3().fromBufferAttribute(pos,index?index.getX(i):i);
  const origin=vertex(seed*3);
  const normal=vertex(seed*3+1).sub(origin).cross(vertex(seed*3+2).sub(origin)).normalize();
  const epsilon=Math.max(1e-8,(geometry.boundingSphere?.radius??1)*1e-6);
  const choices:Vector3[]=[],sum=new Vector3();
  const queue=[seed],seen=new Set(queue);
  const cached=centers.has(seed);
  const members:number[]=[];
  let direct=0,area=0,firstArea=0;
  const firstMoment=new Vector3();
  for (let i=0;i<queue.length;i++) {
    const face=queue[i],offset=face*3;
    const a=vertex(offset),b=vertex(offset+1),c=vertex(offset+2);
    const cross=b.clone().sub(a).cross(c.clone().sub(a)),weight=cross.length();
    if (!weight || Math.abs(cross.dot(normal))<weight*0.999999 ||
      [a,b,c].some(p=>Math.abs(normal.dot(p)-normal.dot(origin))>epsilon)) continue;
    const moment=a.add(b).add(c).multiplyScalar(weight/3);
    if (i===0) {firstMoment.copy(moment);firstArea=weight;}
    else if (i<=direct) choices.push(moment.clone().add(firstMoment).divideScalar(weight+firstArea));
    sum.add(moment);area+=weight;
    if (cached && i>0) continue;
    for (let j=offset;j<offset+3;j++) {
      const next=Math.floor(neighbors[j]/3);
      if (next>=0 && !seen.has(next)) {seen.add(next);queue.push(next);}
    }
    if (!i) direct=queue.length-1;
    if (!cached) members.push(face);
  }
  if (!cached) {
    const center=members.length>1?sum.divideScalar(area):null;
    for (const face of members) centers.set(face,center);
  }
  const center=centers.get(seed);
  if (center) choices.push(center);
  return choices;
}

export type SnapHint={point:Vector3;kind:SnapKind};
export function snapTarget(ray:Raycaster,surfaces:Mesh[],enabled:ReadonlySet<SnapKind>,tolerance:number,hints?:SnapHint[]) {
  const hit=ray.intersectObjects<Mesh>(surfaces,false)[0];
  const radius=hints ? tolerance*4 : tolerance;
  const facing=(normal:Vector3)=>normal.dot(ray.ray.direction)>0?normal.negate():normal;
  let best:Anchor,nearest=Infinity;
  if (hit?.face) {
    const {normal}=hit.face,world=hit.object.matrixWorld,geometry=hit.object.geometry;
    const direction=facing(normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(world)));
    best={point:hit.point,normal:direction};
    if (!enabled.size) return best;
    const consider=(kind:SnapKind,point:Vector3)=>{
      const depth=ray.ray.direction.dot(point.clone().sub(ray.ray.origin));
      if (depth<=0) return;
      const distance=ray.ray.distanceToPoint(point)/depth;
      if (distance<=radius) hints?.push({point,kind});
      if (distance<=tolerance && distance<nearest) {
        best={point,normal:direction,kind};nearest=distance;
      }
    };
    const attribute=geometry.getAttribute("position"),index=geometry.index;
    const vertex=(i:number)=>new Vector3().fromBufferAttribute(attribute,index?index.getX(i):i).applyMatrix4(world);
    const faces=[hit.faceIndex];
    // Include flat neighbors across triangulation seams, without jumping to the back of a fold.
    if (enabled.has("coplanar") || (hints && (enabled.has("face") || enabled.has("edge") || enabled.has("vertex")))) {
      const {neighbors}=topology(geometry);
      const plane=vertex(hit.faceIndex*3);
      const epsilon=Math.max(1e-8,(geometry.boundingSphere?.radius??1)*world.getMaxScaleOnAxis()*1e-6);
      for (let i=0;i<3;i++) {
        const slot=neighbors[hit.faceIndex*3+i];
        if (slot<0) continue;
        const face=Math.floor(slot/3),opposite=vertex(face*3+(slot+2)%3);
        if (Math.abs(direction.dot(opposite.sub(plane)))<=epsilon) faces.push(face);
      }
      if (enabled.has("coplanar")) for (const face of faces) for (const center of coplanarCenters(geometry,face))
        consider("coplanar",center.clone().applyMatrix4(world));
    }
    for (const face of faces) {
      const vertices=[0,1,2].map(i=>vertex(face*3+i));
      if (enabled.has("vertex")) for (const v of vertices) consider("vertex",v);
      if (enabled.has("edge")) vertices.forEach((v,i)=>consider("edge",v.clone().lerp(vertices[(i+1)%3],0.5)));
      if (enabled.has("face")) consider("face",vertices[0].clone().add(vertices[1]).add(vertices[2]).divideScalar(3));
    }
  }
  if (enabled.has("hole")) {
    const probe=new Raycaster(),bounds=new Sphere();
    probe.layers.mask=ray.layers.mask;
    for (const mesh of surfaces) {
      if (!mesh.layers.test(ray.layers)) continue;
      // Skip topology construction on distant parts, even with every target enabled.
      if (mesh.geometry.boundingSphere) {
        bounds.copy(mesh.geometry.boundingSphere).applyMatrix4(mesh.matrixWorld);
        const reach=ray.ray.origin.distanceTo(bounds.center)+bounds.radius;
        if (ray.ray.distanceToPoint(bounds.center)>bounds.radius+radius*reach) continue;
      }
      for (const loop of boundaryCenters(mesh.geometry)) {
        const point=loop.point.clone().applyMatrix4(mesh.matrixWorld);
        const depth=ray.ray.direction.dot(point.clone().sub(ray.ray.origin));
        if (depth<=0) continue;
        const distance=ray.ray.distanceToPoint(point)/depth;
        if (distance>radius || (!hints && distance>=nearest)) continue;
        // A solid sheet also has an outer boundary. Reject covered centers,
        // but allow a hull surface farther behind the opening.
        probe.set(ray.ray.origin,point.clone().sub(ray.ray.origin).normalize());
        probe.far=ray.ray.origin.distanceTo(point)+1e-6;
        if (probe.intersectObjects(surfaces,false).length) continue;
        hints?.push({point,kind:"hole"});
        if (distance>tolerance || distance>=nearest) continue;
        nearest=distance;
        best={point,kind:"hole",normal:facing(loop.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(mesh.matrixWorld)))};
      }
    }
  }
  return best;
}
