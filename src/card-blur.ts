import {encode} from "blurhash";
import {hintSize,type CardBlur} from "./preview-blur";

type Raster={data:Uint8Array;width:number;height:number};

// Orient the crop along the principal axis of the visible silhouette.
// The transparent background and painted highlights must not steer the fit.
export function cardBlur({data,width,height}:Raster):CardBlur | undefined {
  let n=0,sx=0,sy=0,xx=0,yy=0,xy=0;
  for (let y=0,i=0;y<height;y++) for (let x=0;x<width;x++,i+=4) {
    if (!data[i+3]) continue;
    n++;sx+=x;sy+=y;xx+=x*x;yy+=y*y;xy+=x*y;
  }
  if (!n) return;
  xx-=sx*sx/n;yy-=sy*sy/n;xy-=sx*sy/n;
  // Nearly round subjects have no stable long axis. Keep those upright.
  const angle=Math.hypot(xx-yy,2*xy)>.5*(xx+yy) ? Math.round(Math.atan2(2*xy,xx-yy)*90/Math.PI) : 0;
  const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180);
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for (let y=0,i=0;y<height;y++) for (let x=0;x<width;x++,i+=4) {
    if (!data[i+3]) continue;
    const u=x*c+y*s,v=y*c-x*s;
    left=Math.min(left,u);right=Math.max(right,u);
    top=Math.min(top,v);bottom=Math.max(bottom,v);
  }

  // Project directly into the encoder's sample grid. Leave a black texel
  // around the crop for the decoder's soft alpha mask, even at the tips.
  const span=hintSize-2;
  const dx=Math.max(1,(right-left+1)/span),dy=Math.max(1,(bottom-top+1)/span);
  const sums=new Float64Array(hintSize*hintSize*4);
  for (let y=0,i=0;y<height;y++) for (let x=0;x<width;x++,i+=4) {
    if (!data[i+3]) continue;
    const u=1+Math.floor((x*c+y*s-left+.5)/dx),v=1+Math.floor((y*c-x*s-top+.5)/dy);
    const at=4*(v*hintSize+u);
    // BlurHash lacks alpha. Lift dark paint away from the black backdrop.
    const lift=Math.max(0,128-Math.max(data[i],data[i+1],data[i+2]));
    for (let k=0;k<3;k++) sums[at+k]+=data[i+k]+lift;
    sums[at+3]++;
  }
  const pixels=new Uint8ClampedArray(sums.length);
  for (let i=0;i<sums.length;i+=4) {
    const area=Math.max(dx*dy,sums[i+3]);
    for (let k=0;k<3;k++) pixels[i+k]=sums[i+k]/area;
    pixels[i+3]=255;
  }
  const hash=encode(pixels,hintSize,hintSize,9,9);
  const u=left+span*dx/2-.5,v=top+span*dy/2-.5;
  // Center and extents in thousandths of the original image dimensions.
  return [hash,angle,Math.round(1000*(u*c-v*s+.5)/width),Math.round(1000*(u*s+v*c+.5)/height),
    Math.round(1000*hintSize*dx/width),Math.round(1000*hintSize*dy/height)];
}
