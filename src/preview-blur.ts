import {decode} from "blurhash";

export const hintSize=16;

// The gallery decodes hundreds of 16px maps. For 9×9, evaluate the two
// cosine axes separately and share the basis table across maps. Other
// sizes, including old journals, go through the reference decoder.
const components=9;
const base83="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~";
const basis=Float64Array.from({length:hintSize*components},(_,i)=>
  Math.cos(Math.PI*Math.floor(i/components)*(i%components)/hintSize));
const linear=Float64Array.from({length:256},(_,i)=>{
  const v=i/255;
  return v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
});

function digit(hash:string,at:number) {
  const n=base83.indexOf(hash[at]);
  if (n<0) throw Error("Invalid BlurHash character");
  return n;
}
function ac(n:number) {
  const v=(n-9)/9;
  return v*Math.abs(v);
}
function srgb(v:number) {
  if (v<=0) return 0;
  if (v>=1) return 255;
  return Math.round(255*(v<=.0031308 ? v*12.92 : 1.055*v**(1/2.4)-.055));
}

export function decodePreview(hash:string) {
  if (hash[0]!==base83[80]) return decode(hash,hintSize,hintSize);
  if (hash.length!==166) throw Error("Invalid 9×9 BlurHash length");
  const amplitude=(digit(hash,1)+1)/166;
  let dc=0;
  for (let i=2;i<6;i++) dc=dc*83+digit(hash,i);
  if (dc>0xffffff) throw Error("Invalid BlurHash DC color");

  const row=new Float64Array(components*3);
  const horizontal=new Float64Array(components*hintSize*3);
  for (let j=0;j<components;j++) {
    for (let i=0;i<components;i++) {
      const index=j*components+i;
      if (index===0) {
        row[0]=linear[dc>>16];row[1]=linear[dc>>8&255];row[2]=linear[dc&255];
      } else {
        const offset=4+2*index;
        const packed=digit(hash,offset)*83+digit(hash,offset+1);
        if (packed>=19**3) throw Error("Invalid BlurHash AC color");
        row[3*i]=ac(Math.floor(packed/361))*amplitude;
        row[3*i+1]=ac(Math.floor(packed/19)%19)*amplitude;
        row[3*i+2]=ac(packed%19)*amplitude;
      }
    }
    for (let x=0;x<hintSize;x++) {
      const p=3*(x*components+j);
      for (let i=0;i<components;i++) {
        const w=basis[x*components+i];
        horizontal[p]+=w*row[3*i];
        horizontal[p+1]+=w*row[3*i+1];
        horizontal[p+2]+=w*row[3*i+2];
      }
    }
  }
  const pixels=new Uint8ClampedArray(hintSize*hintSize*4);
  for (let y=0;y<hintSize;y++) for (let x=0;x<hintSize;x++) {
    let r=0,g=0,b=0;
    for (let j=0;j<components;j++) {
      const w=basis[y*components+j],p=3*(x*components+j);
      r+=w*horizontal[p];g+=w*horizontal[p+1];b+=w*horizontal[p+2];
    }
    const out=(y*hintSize+x)*4;
    pixels[out]=srgb(r);pixels[out+1]=srgb(g);pixels[out+2]=srgb(b);pixels[out+3]=255;
  }
  return pixels;
}

// Recover soft coverage from cardBlur's black backdrop. Fade low-amplitude
// ringing to transparent so the editor theme shows through at the edges.
export function cardPixels(hash:string) {
  const pixels=decodePreview(hash);
  for (let y=0;y<hintSize;y++) for (let x=0;x<hintSize;x++) {
    const i=(y*hintSize+x)*4;
    // The thumbnail renderer leaves roughly a texel of padding on all sides.
    const border=x===0 || y===0 || x===hintSize-1 || y===hintSize-1;
    const peak=Math.max(pixels[i],pixels[i+1],pixels[i+2]);
    pixels[i+3]=border ? 0 : (peak-56)*6;
  }
  return pixels;
}

// LodHash projects a single UV chart. On a multi-island atlas that chart
// can cross unrelated markings. Retain the material's median color and
// soften local variation until the exact UVs replace the approximation.
export function proxyPixels(hash:string) {
  const pixels=decodePreview(hash);
  for (let c=0;c<3;c++) {
    const values=pixels.filter((_,i)=>i%4===c).sort();
    const median=values[values.length>>1];
    for (let i=c;i<pixels.length;i+=4) pixels[i]=median+Math.max(-16,Math.min(16,(pixels[i]-median)*.18));
  }
  return pixels;
}

// BlurHash averages atlas colors. Restore a little contrast around each
// map's own midpoint so black hulls and white aircraft keep their exposure.
// Apply only when displaying a hint, never to a decoded source or its hash.
export function previewPixels(hash:string) {
  const pixels=decodePreview(hash);
  const luma=(i:number)=>.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
  let mean=0;
  for (let i=0;i<pixels.length;i+=4) mean+=luma(i);
  mean/=hintSize*hintSize;
  for (let i=0;i<pixels.length;i+=4) {
    const y=luma(i);
    const low=Math.min(pixels[i],pixels[i+1],pixels[i+2]);
    const high=Math.max(pixels[i],pixels[i+1],pixels[i+2]);
    // Taper at both ends and leave near-neutral grays alone.
    const contrast=.4*(y-mean)*4*y*(255-y)/(255*255);
    const saturation=.65*Math.min(1,(high-low)/18,y/55,(255-y)/55);
    const dark=contrast+saturation*(low-y),bright=contrast+saturation*(high-y);
    const gain=Math.min(1,dark<0 ? low/-dark : 1,bright>0 ? (255-high)/bright : 1);
    for (let c=i;c<i+3;c++) pixels[c]+=gain*(contrast+saturation*(pixels[c]-y));
  }
  return pixels;
}
