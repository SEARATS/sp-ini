import {BufferAttribute,BufferGeometry,Triangle,Vector3} from "three";
import {MeshBVH} from "three-mesh-bvh";
import {hintSurface} from "../src/lodhash";

// Stratification keeps the offline fit pass cheap. The evaluation gallery uses 4,096.
const count=128;
// Measure the outermost point in each face, edge and corner direction.
// A narrow mast can change an extent without receiving any area samples.
const directions:Vector3[]=[];
for (const x of [-1,0,1]) for (const y of [-1,0,1]) for (const z of [-1,0,1])
  if (x || y || z) directions.push(new Vector3(x,y,z).normalize());

export function inspectSurface(positions:Float32Array) {
  const triangle=new Triangle();
  const areas:number[]=[],indices:number[]=[],normals:Vector3[]=[];
  const extent=directions.map(()=>-Infinity);
  let total=0;
  function load(i:number) {
    triangle.a.fromArray(positions,i);
    triangle.b.fromArray(positions,i+3);
    triangle.c.fromArray(positions,i+6);
  }
  for (let i=0;i<positions.length;i+=9) {
    load(i);
    const area=triangle.getArea();
    if (!area) continue;
    areas.push(total+=area);
    indices.push(i/3,i/3+1,i/3+2);
    normals.push(triangle.getNormal(new Vector3()));
    for (let j=0;j<directions.length;j++) {
      const d=directions[j];
      extent[j]=Math.max(extent[j],triangle.a.dot(d),triangle.b.dot(d),triangle.c.dot(d));
    }
  }
  if (!total) return;
  const geometry=new BufferGeometry();
  geometry.setAttribute("position",new BufferAttribute(positions,3));
  geometry.setIndex(indices);
  // Keep face indices aligned with normals even after BVH construction.
  const bvh=new MeshBVH(geometry,{indirect:true});

  // Stratify by cumulative area, then use a deterministic low-discrepancy
  // sequence for the barycentric coordinates within each selected triangle.
  const samples:{point:Vector3;normal:Vector3}[]=[];
  let face=0;
  for (let i=0;i<count;i++) {
    const target=(i+.5)*total/count;
    while (areas[face]<target) face++;
    load(indices[face*3]*3);
    const u=Math.sqrt(((i+1)*.7548776662466927)%1),v=((i+1)*.5698402909980532)%1;
    const point=triangle.a.clone().multiplyScalar(1-u)
      .addScaledVector(triangle.b,u*(1-v)).addScaledVector(triangle.c,u*v);
    samples.push({point,normal:normals[face]});
  }
  return {samples,normals,extent,bvh};
}

type Surface=NonNullable<ReturnType<typeof inspectSurface>>;

// Both inputs share the original pivot and longest dimension as their unit.
export function surfaceError(source:Surface,preview:Surface) {
  const distances=new Float64Array(2*count);
  let sum=0,normalError=0,i=0;
  const hit={point:new Vector3(),distance:0,faceIndex:0};
  function measure(from:Surface,to:Surface) {
    for (const {point,normal} of from.samples) {
      const nearest=to.bvh.closestPointToPoint(point,hit);
      if (!nearest) throw new Error("Missing surface in preview comparison");
      distances[i++]=nearest.distance;
      sum+=nearest.distance;
      // Stock meshes may be double-sided or use the opposite winding.
      normalError+=1-Math.min(1,Math.abs(normal.dot(to.normals[nearest.faceIndex])));
    }
  }
  measure(source,preview);
  measure(preview,source);
  const tip=Math.max(...source.extent.map((x,j)=>Math.abs(x-preview.extent[j])));
  return {mean:sum/i,p95:distances.sort()[Math.floor(i*.95)],normal:normalError/i,tip};
}

// Offline only. Build the source acceleration structure once per unique mesh.
// Rank the actual detail-12 triangles the extension will display.
export function previewRanker(positions:Float32Array,center:number[],span:number) {
  let source:Surface;
  return ({hash,overlap,score}:{hash:string;overlap:number;score:number})=>{
    source??=inspectSurface(positions.map((x,i)=>(x-center[i%3])/span));
    if (!source) return score;
    const mesh=hintSurface([hash,0,0,0,1]);
    const preview=mesh && inspectSurface(mesh.positions);
    if (!preview) return -Number.MAX_VALUE;
    const error=surfaceError(source,preview);
    // Distances are fractions of span. A 10% silhouette loss is worth
    // 0.4% mean distance. Size breaks close calls (0.08% per 100 chars).
    const loss=error.mean+.2*error.p95+.1*error.tip+.025*error.normal
      +.04*(1-overlap)+.02*(overlap-score)+.000008*hash.length;
    return -loss;
  };
}
