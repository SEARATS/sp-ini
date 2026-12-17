import {Vector3} from "three";

// Twelve triangles forming six rectangular faces. Work in the first face's
// coordinate frame so rotating an object in its source file preserves its tags.
export function isBoxMesh(positions:ArrayLike<number>) {
  if (positions.length!==108) return false;
  const points=Array.from({length:36},(_,i)=>new Vector3().fromArray(positions,i*3));
  const origin=points.slice(0,3).find((p,i)=>{
    const a=points[(i+1)%3].clone().sub(p).normalize(),b=points[(i+2)%3].clone().sub(p).normalize();
    return Math.abs(a.dot(b))<0.0001;
  });
  if (!origin) return false;
  const axes=points.slice(0,3).filter(p=>p!==origin).map(p=>p.clone().sub(origin).normalize());
  axes.push(axes[0].clone().cross(axes[1]).normalize());
  const codes=new Array<number>(36).fill(0);
  for (const [axis,vector] of axes.entries()) {
    const values=points.map(p=>p.clone().sub(origin).dot(vector));
    const lo=Math.min(...values),hi=Math.max(...values),span=hi-lo;
    if (!(span>0)) return false;
    for (const [i,v] of values.entries()) {
      if (hi-v<=span*0.0001) codes[i]|=1<<axis;
      else if (v-lo>span*0.0001) return false;
    }
  }
  const faces=new Map<string,number[]>();
  for (let i=0;i<36;i+=3) {
    const [a,b,c]=codes.slice(i,i+3);
    const varying=(a^b)|(b^c);
    if (![3,5,6].includes(varying) || new Set([a,b,c]).size!==3) return false;
    const key=varying+"/"+(a&~varying);
    // The two triangles on a face must share its diagonal.
    const diagonal=[a,b,c].filter(x=>[a,b,c].includes(x^varying));
    const face=faces.get(key) ?? [];
    face.push(Math.min(...diagonal));faces.set(key,face);
  }
  return faces.size===6 && [...faces.values()].every(face=>face.length===2 && face[0]===face[1]) &&
    new Set(Array.from({length:12},(_,i)=>codes.slice(3*i,3*i+3).sort().join(","))).size===12;
}

export const simpleTags=["Simple"],boxTags=["Simple","Box","Rectangular prism"];

// Two right triangles must share a hypotenuse and have opposite corners
// reflected through its midpoint. This rejects folded and overlapping faces.
function rectangleFace(positions:ArrayLike<number>,epsilon:number) {
  const points=Array.from({length:6},(_,i)=>new Vector3().fromArray(positions,i*3));
  const [a,b,c]=points;
  for (const [corner,u,v] of [[a,b,c],[b,c,a],[c,a,b]]) {
    const x=u.clone().sub(corner),y=v.clone().sub(corner);
    if (Math.min(x.length(),y.length())<=epsilon || Math.abs(x.normalize().dot(y.normalize()))>1e-4) continue;
    const opposite=u.clone().add(v).sub(corner);
    return [u,v,opposite].every(p=>points.slice(3).some(q=>p.distanceTo(q)<=epsilon));
  }
  return false;
}

export function simpleShapeTags(positions:ArrayLike<number>,dims=orientedDimensions(positions)) {
  if (!dims?.every(Number.isFinite) || !(dims[1]>0)) return simpleTags;
  const tolerance=dims[0]*1e-4;
  if (positions.length===9) return ["Simple","Triangle"];
  if (positions.length===18 && rectangleFace(positions,dims[1]*1e-4))
    return dims[0]-dims[1]<=tolerance ? ["Simple","Rectangle","Square"] : ["Simple","Rectangle"];
  if (isBoxMesh(positions)) return dims[0]-dims[2]<=tolerance ? [...boxTags,"Cube"] : boxTags;
  return simpleTags;
}

// Choose the tightest frame formed by a face normal and one of its edges.
// For sheets, area breaks ties between frames whose volume is effectively zero.
export function orientedDimensions(positions:ArrayLike<number>) {
  const points:Vector3[]=[];
  for (let i=0;i<positions.length;i+=3) points.push(new Vector3().fromArray(positions,i));
  let best:number[],score=Infinity;
  const frames=new Set<string>();
  for (let i=0;i+2<points.length;i+=3) {
    const tri=points.slice(i,i+3);
    const normal=tri[1].clone().sub(tri[0]).cross(tri[2].clone().sub(tri[0])).normalize();
    if (!normal.lengthSq()) continue;
    for (let j=0;j<3;j++) {
      const axis=tri[(j+1)%3].clone().sub(tri[j]).normalize();
      const axes=[axis,normal,normal.clone().cross(axis)];
      const key=axes.map(v=>v.toArray().map(n=>Math.round(n*1e6)).join(",")).join("/");
      if (frames.has(key)) continue;
      frames.add(key);
      const dims=axes.map(v=>{
        let lo=Infinity,hi=-Infinity;
        for (const p of points) {
          const value=v.dot(p);
          lo=Math.min(lo,value);
          hi=Math.max(hi,value);
        }
        return hi-lo;
      }).sort((a,b)=>b-a);
      const value=dims[0]*dims[1]*Math.max(dims[2],dims[0]*1e-7);
      if (value<score) {score=value;best=dims;}
    }
  }
  return best;
}
