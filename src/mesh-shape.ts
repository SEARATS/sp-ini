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
