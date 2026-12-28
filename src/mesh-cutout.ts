import {Box3, Euler, MathUtils, Plane, Vector2, Vector3} from "three";
import {field, point, type EntityScene} from "./entity-model";
import type {IniSection} from "./ini";
import {cutoutResource} from "./model-resources";

type Geometry = EntityScene["geometry"][number];

export function meshCutout(section:IniSection, warnings:Set<string>) {
  const root=cutoutResource(section), name=field(section,"cutoutmesh")?.value;
  if (!root && !name) return;
  function invalid(message:string):undefined {
    warnings.add("CutOutMesh skipped in ["+section.name+"]: "+message);
    return undefined;
  }
  if (!root || !name) return invalid("both CutOutRootMesh and CutOutMesh are required");
  const position=point(field(section,"cutoutposition")?.value ?? "0,0,0");
  const rotation=point(field(section,"cutoutrotation")?.value ?? "0,0,0");
  const scale=point(field(section,"cutoutscale")?.value ?? "1,1,1");
  const reverse=field(section,"cutoutmeshreverse")?.value ?? "false";
  if (!position || !rotation || !scale || scale.includes(0))
    return invalid("expected three finite coordinates per transform and nonzero CutOutScale");
  if (!/^(true|false)$/i.test(reverse)) return invalid("CutOutMeshReverse must be true or false");
  return {root,name,position,rotation,scale,reverse:reverse.toLowerCase()==="true"};
}

type Cutout = NonNullable<ReturnType<typeof meshCutout>>;
interface Solid {bounds:Box3; planes:Plane[]; epsilon:number}

function floats(encoded:string) {
  const bytes=Buffer.from(encoded,"base64");
  return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
}

// A cutter is a union of separate closed convex solids. Preview buffers are triangle
// soups, so weld coincident corners before checking edges and finding components.
function solids(mask:Geometry, cut:Cutout):Solid[] {
  const raw=floats(mask.positions);
  if (raw.length<36 || raw.length%9 || raw.length>8192*9) throw Error("expected 4–8192 cutter triangles");
  const [x,y,z]=cut.position, [rx,ry,rz]=cut.rotation.map(MathUtils.degToRad);
  // Both meshes are already in the viewer's X-reflected coordinates.
  const offset=new Vector3(-x,y,z), rotation=new Euler(rx,-ry,-rz,"YXZ"), scale=new Vector3(...cut.scale);
  const points:Vector3[]=[], ids=new Map<string,number>(), parent:number[]=[];
  function root(i:number) {
    while (parent[i]!==i) i=parent[i]=parent[parent[i]];
    return i;
  }
  function vertex(i:number) {
    const p=new Vector3().fromArray(raw,i);
    const key=p.x+","+p.y+","+p.z;
    if (ids.has(key)) return ids.get(key);
    if (points.length>=4096) throw Error("too many cutter vertices");
    const id=points.length;
    p.multiply(scale).applyEuler(rotation).add(offset);
    if (!Number.isFinite(p.lengthSq())) throw Error("invalid cutter vertex");
    ids.set(key,id);
    parent.push(id);
    points.push(p);
    return id;
  }
  const edges=new Map<number,number>(), faces:number[][]=[];
  for (let i=0;i<raw.length;i+=9) {
    const face=[vertex(i),vertex(i+3),vertex(i+6)];
    for (let j=0;j<3;j++) {
      const a=face[j], b=face[(j+1)%3];
      if (a===b) throw Error("degenerate cutter triangle");
      const edge=Math.min(a,b)*4096+Math.max(a,b);
      edges.set(edge,(edges.get(edge) ?? 0)+1);
      parent[root(b)]=root(a);
    }
    faces.push(face);
  }
  for (const count of edges.values()) if (count!==2) throw Error("cutter must be closed and manifold");
  const groups=new Map<number,number[][]>();
  for (const face of faces) {
    const id=root(face[0]);
    if (!groups.has(id)) groups.set(id,[]);
    groups.get(id).push(face);
  }
  if (groups.size>64) throw Error("more than 64 cutter solids");
  return [...groups.values()].map(group=>{
    const vertices=[...new Set(group.flat())].map(i=>points[i]);
    const bounds=new Box3().setFromPoints(vertices);
    const size=bounds.getSize(new Vector3()).length(), epsilon=Math.max(1e-8,size*1e-6);
    const center=vertices.reduce((sum,v)=>sum.add(v),new Vector3()).divideScalar(vertices.length);
    const planes:Plane[]=[];
    for (const [a,b,c] of group) {
      const plane=new Plane().setFromCoplanarPoints(points[a],points[b],points[c]);
      const distance=plane.distanceToPoint(center);
      if (Math.abs(distance)<=epsilon) throw Error("degenerate cutter or zero volume");
      if (distance>0) plane.negate();
      if (planes.some(p=>p.normal.distanceToSquared(plane.normal)<1e-14 && Math.abs(p.distanceToPoint(points[a]))<=epsilon)) continue;
      if (planes.length>=128) throw Error("more than 128 planes in a cutter solid");
      if (vertices.some(p=>plane.distanceToPoint(p)>Math.max(1e-8,size*2e-5))) throw Error("each cutter solid must be convex");
      planes.push(plane);
    }
    if (planes.length<4) throw Error("invalid cutter solid");
    return {bounds,planes,epsilon};
  });
}

interface Corner {p:Vector3; uv:Vector2; n?:Vector3}
type Polygon = Corner[];

// Split against each boundary. Once outside a plane, that piece is outside the
// solid. Only the remainder needs testing against subsequent planes. No caps.
function split(poly:Polygon, solid:Solid, outside:Polygon[]):Polygon {
  let inside=poly;
  const start=outside.length;
  for (const plane of solid.planes) {
    const distances=inside.map(v=>plane.distanceToPoint(v.p));
    if (distances.every(d=>d<=solid.epsilon)) continue;
    if (distances.every(d=>d>=-solid.epsilon)) {
      // This solid missed the polygon. Undo any intermediate splits.
      outside.length=start;
      outside.push(poly);
      return [];
    }
    const left:Polygon=[], right:Polygon=[];
    for (let i=0,j=inside.length-1;i<inside.length;j=i++) {
      const a=inside[j], b=inside[i];
      const da=distances[j], db=distances[i];
      if ((da>solid.epsilon && db< -solid.epsilon) || (da< -solid.epsilon && db>solid.epsilon)) {
        const t=da/(da-db);
        const cut={p:a.p.clone().lerp(b.p,t),uv:a.uv.clone().lerp(b.uv,t),n:a.n?.clone().lerp(b.n,t)};
        left.push(cut);
        right.push(cut);
      }
      if (db<=solid.epsilon) left.push(b);
      if (db>=-solid.epsilon) right.push(b);
    }
    if (right.length>=3) outside.push(right);
    inside=left;
  }
  return inside;
}

// Work in mesh-local coordinates, before part placement, and never mutate a
// shared preview buffer. Intersections from earlier solids aren't counted twice.
export function cutGeometry(source:Geometry, mask:Geometry, cut:Cutout):Geometry | undefined {
  const bodies=solids(mask,cut);
  const points=floats(source.positions), uv=floats(source.uvs), normals=source.normals && floats(source.normals);
  function corner(i:number):Corner {
    return {p:new Vector3().fromArray(points,3*i),uv:uv.length ? new Vector2().fromArray(uv,2*i) : new Vector2(),
      n:normals ? new Vector3().fromArray(normals,3*i) : undefined};
  }

  // Only allocate output after the first hit. Copy runs of untouched triangles
  // verbatim, including their original normals and texture seams.
  let count=0, capacity=0, start=0;
  let positions:Float32Array, uvs:Float32Array, ns:Float32Array;
  function reserve(vertices:number) {
    if (count+vertices<=capacity) return;
    if (count+vertices>3_000_000) throw Error("cut result exceeds one million triangles");
    capacity=Math.min(3_000_000,Math.max(count+vertices,capacity*2,cut.reverse ? 256 : points.length/3));
    function grow(old:Float32Array, stride:number) {
      const next=new Float32Array(capacity*stride);
      if (old) next.set(old);
      return next;
    }
    positions=grow(positions,3);
    uvs=grow(uvs,2);
    if (normals) ns=grow(ns,3);
  }
  function copyTo(end:number) {
    if (end===start) return;
    reserve(end-start);
    positions.set(points.subarray(start*3,end*3),count*3);
    uvs.set(uv.subarray(start*2,end*2),count*2);
    if (normals) ns.set(normals.subarray(start*3,end*3),count*3);
    count+=end-start;
  }
  function emit(poly:Polygon) {
    reserve(3*(poly.length-2));
    for (let j=2;j<poly.length;j++) {
      for (const v of [poly[0],poly[j-1],poly[j]]) {
        v.p.toArray(positions,count*3);
        v.uv.toArray(uvs,count*2);
        if (v.n) v.n.clone().normalize().toArray(ns,count*3);
        count++;
      }
    }
  }
  const box=new Box3(), v=new Vector3();
  for (let i=0;i<points.length/3;i+=3) {
    box.makeEmpty();
    for (let k=i;k<i+3;k++) box.expandByPoint(v.fromArray(points,k*3));
    let fragments:Polygon[], hit=false;
    for (const solid of bodies) {
      if (!box.intersectsBox(solid.bounds)) continue;
      fragments ??= [[corner(i),corner(i+1),corner(i+2)]];
      const remaining:Polygon[]=[];
      for (const fragment of fragments) {
        const inside=split(fragment,solid,remaining);
        if (inside.length) {
          hit=true;
          if (cut.reverse) emit(inside);
        }
        if (remaining.length>16384) throw Error("too many cut fragments in one triangle");
      }
      fragments=remaining;
      if (!fragments.length) break;
    }
    if (hit && !cut.reverse) {
      copyTo(i);
      start=i+3;
      for (const poly of fragments) emit(poly);
    }
  }
  if (!cut.reverse) {
    if (!start) return source;
    copyTo(points.length/3);
  }
  if (!count) return undefined;
  const encode=(values:Float32Array,stride:number)=>Buffer.from(values.buffer,0,count*stride*4).toString("base64");
  return {positions:encode(positions,3),uvs:encode(uvs,2),normals:ns && encode(ns,3)};
}
