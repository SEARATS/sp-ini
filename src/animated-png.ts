import { deflateSync } from "node:zlib";
import { crc32 } from "pngjs/lib/crc";
import type { PNG } from "pngjs";

export function chunk(type:string,data:Buffer) {
  const result=Buffer.alloc(12+data.length);
  result.writeUInt32BE(data.length);
  result.write(type,4,4,"ascii");
  data.copy(result,8);
  result.writeUInt32BE(crc32(result.subarray(4,-4))>>>0,result.length-4);
  return result;
}

// Full RGBA frames use the source blend operation so transparent pixels clear the previous sector.
export function animatedPng(count:number,delayMs:number,render:(i:number)=>PNG) {
  const chunks=[Buffer.from([137,80,78,71,13,10,26,10])];
  let sequence=0;
  for (let i=0;i<count;i++) {
    const frame=render(i), stride=frame.width*4;
    if (i===0) {
      const header=Buffer.alloc(13);
      header.writeUInt32BE(frame.width); header.writeUInt32BE(frame.height,4);
      header[8]=8; header[9]=6;
      const animation=Buffer.alloc(8);
      animation.writeUInt32BE(count);
      chunks.push(chunk("IHDR",header),chunk("acTL",animation));
    }
    const control=Buffer.alloc(26);
    control.writeUInt32BE(sequence++); control.writeUInt32BE(frame.width,4); control.writeUInt32BE(frame.height,8);
    // Use seconds for unusually slow sweeps which exceed the millisecond numerator.
    const denominator=delayMs>65535 ? 1 : 1000;
    control.writeUInt16BE(Math.max(1,Math.min(65535,Math.round(delayMs*denominator/1000))),20);
    control.writeUInt16BE(denominator,22);
    chunks.push(chunk("fcTL",control));
    const rows=Buffer.alloc((stride+1)*frame.height);
    for(let y=0;y<frame.height;y++) frame.data.copy(rows,y*(stride+1)+1,y*stride,(y+1)*stride);
    const compressed=deflateSync(rows);
    if (i===0) chunks.push(chunk("IDAT",compressed));
    else {
      const prefix=Buffer.alloc(4);
      prefix.writeUInt32BE(sequence++);
      chunks.push(chunk("fdAT",Buffer.concat([prefix,compressed])));
    }
  }
  return Buffer.concat([...chunks,chunk("IEND",Buffer.alloc(0))]);
}
