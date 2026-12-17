import {decode} from "blurhash";

export const hintSize=16;

// BlurHash averages atlas colors. Restore a little contrast around each
// map's own midpoint so black hulls and white aircraft keep their exposure.
// Apply only when displaying a hint, never to a decoded source or its hash.
export function previewPixels(hash:string) {
  const pixels=decode(hash,hintSize,hintSize);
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
