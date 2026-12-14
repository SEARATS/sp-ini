// Decode the top mip of legacy 2D BC1/BC2/BC3 files for CPU previews.
export function decodeDDS(bytes:Buffer) {
  if (bytes.length<128 || bytes.toString("ascii",0,4)!=="DDS " || bytes.readUInt32LE(4)!==124 ||
      bytes.readUInt32LE(76)!==32 || bytes.readUInt32LE(112)!==0) return;
  const height=bytes.readUInt32LE(12),width=bytes.readUInt32LE(16);
  const format=bytes.toString("ascii",84,88);
  if (!width || !height || width*height>32*1024*1024 || !["DXT1","DXT3","DXT5"].includes(format)) return;
  const stride=format==="DXT1"?8:16;
  if (128+Math.ceil(width/4)*Math.ceil(height/4)*stride>bytes.length) return;
  const data=Buffer.alloc(width*height*4);
  const colors=new Uint8Array(16),alpha=new Uint8Array(8);
  function rgb565(value:number,offset:number) {
    colors[offset]=Math.round((value>>11)*255/31);
    colors[offset+1]=Math.round(((value>>5)&63)*255/63);
    colors[offset+2]=Math.round((value&31)*255/31);
    colors[offset+3]=255;
  }
  let block=128;
  for (let y=0;y<height;y+=4) for (let x=0;x<width;x+=4,block+=stride) {
    const color=block+stride-8,a=bytes.readUInt16LE(color),b=bytes.readUInt16LE(color+2);
    rgb565(a,0);
    rgb565(b,4);
    const cutout=format==="DXT1" && a<=b;
    for (let c=0;c<4;c++) {
      const left=colors[c],right=colors[c+4];
      colors[c+8]=cutout?(left+right)/2:(2*left+right)/3;
      colors[c+12]=cutout?0:(left+2*right)/3;
    }
    if (format==="DXT5") {
      alpha[0]=bytes[block];alpha[1]=bytes[block+1];
      const steps=alpha[0]>alpha[1]?7:5;
      alpha[6]=0;alpha[7]=255;
      for (let i=1;i<steps;i++) alpha[i+1]=((steps-i)*alpha[0]+i*alpha[1])/steps;
    }
    const indices=bytes.readUInt32LE(color+4);
    for (let i=0;i<16;i++) {
      const px=x+i%4,py=y+(i>>2);
      if (px>=width || py>=height) continue;
      const dst=(py*width+px)*4,src=((indices>>>(2*i))&3)*4;
      data[dst]=colors[src];data[dst+1]=colors[src+1];data[dst+2]=colors[src+2];
      if (format==="DXT3") data[dst+3]=((bytes[block+(i>>1)]>>((i&1)*4))&15)*17;
      else if (format==="DXT5") {
        const bit=i*3;
        data[dst+3]=alpha[(bytes.readUInt16LE(block+2+(bit>>3))>>(bit&7))&7];
      } else data[dst+3]=colors[src+3];
    }
  }
  return {width,height,data};
}
