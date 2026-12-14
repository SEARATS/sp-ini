import {PNG} from "pngjs";
import {deflateSync} from "node:zlib";
import {chunk} from "./animated-png";
import {sideDelays} from "./game-settings";

// Prefer a full-speed side whenever several pairs produce the same interval.
function timingPresets() {
  const presets=new Map<number,{global:number;side:number;scale:number}>();
  for (const side of Object.values(sideDelays).filter(Boolean).sort((a,b)=>b-a)) {
    for (const global of [1,1.5,2,0.5]) {
      const scale=global*side;
      if (!presets.has(scale)) presets.set(scale,{global,side,scale});
    }
  }
  return [...presets.values()].sort((a,b)=>Number(a.scale<1)-Number(b.scale<1) || a.scale-b.scale);
}

export const sensorTimingCycle=timingPresets();

// These diagrams use a small fixed set of tints. Palette indices keep the
// complete loop within the editor's Markdown image budget.
function indexedSheet(sheet:PNG) {
  const palette=new Map<number,number>();
  const rows=Buffer.alloc((sheet.width+1)*sheet.height);
  for (let y=0;y<sheet.height;y++) for (let x=0;x<sheet.width;x++) {
    const color=sheet.data.readUInt32BE(4*(y*sheet.width+x));
    if (!palette.has(color)) palette.set(color,palette.size);
    rows[y*(sheet.width+1)+1+x]=palette.get(color);
  }
  const header=Buffer.alloc(13),rgb=Buffer.alloc(palette.size*3),alpha=Buffer.alloc(palette.size);
  header.writeUInt32BE(sheet.width);header.writeUInt32BE(sheet.height,4);
  header[8]=8;header[9]=3;
  for (const [color,i] of palette) {
    rgb.writeUIntBE(color>>>8,i*3,3);alpha[i]=color&255;
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),
    chunk("PLTE",rgb),chunk("tRNS",alpha),chunk("IDAT",deflateSync(rows,{level:9})),chunk("IEND",Buffer.alloc(0))]);
}

export function timingSweep(rpm:number,playback:number,render:(phase:number,gold:boolean)=>PNG) {
  const steps=16, size=108;
  // Reuse the same sector images across all presets; only pulse timing changes.
  const sheet=new PNG({width:steps*size,height:2*size});
  for (let i=0;i<steps;i++) for (const gold of [false,true]) {
    const tile=render(i*360/steps*Math.sign(rpm),gold);
    PNG.bitblt(tile,sheet,0,0,size,size,i*size,Number(gold)*size);
  }
  const rotation=60/Math.abs(rpm)/playback;
  const pulseRows:number[]=[],labels:string[]=[];
  const starts:number[]=[];
  for (const {global,side,scale} of sensorTimingCycle) {
    starts.push(pulseRows.length);
    labels.push(global+"× / "+side+"×");
    const interval=steps*scale;
    // End on a full revolution and allow at least two scan checks in each run.
    let turns=2;
    while (turns*steps%interval || turns*steps<2*interval) turns++;
    for (let i=0;i<turns*steps;i++) pulseRows.push(i%interval===0 ? -size : 0);
  }
  const duration=pulseRows.length*rotation/steps;
  const animate=(attr:string,values:number[],seconds:number,times?:number[])=>
    '<animate attributeName="'+attr+'" calcMode="discrete" values="'+values.join(";")+'" dur="'+seconds+'s" repeatCount="indefinite"'+
    (times ? ' keyTimes="'+times.join(";")+'"' : '')+'/>';
  const x=animate("x",Array.from({length:steps},(_,i)=>-i*size),rotation);
  const y=animate("y",pulseRows,duration);
  const captions=labels.map((label,i)=>'<text x="54" y="120" text-anchor="middle">'+label+
    animate("opacity",labels.map((_,j)=>Number(i===j)),duration,starts.map(start=>start/pulseRows.length))+'</text>').join("");
  const svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="108" height="124">'+
    '<svg width="108" height="108" overflow="hidden"><image width="'+sheet.width+'" height="'+sheet.height+
    '" xlink:href="data:image/png;base64,'+indexedSheet(sheet).toString("base64")+'">'+x+y+'</image></svg>'+
    '<g fill="#8799a9" font-family="sans-serif" font-size="12">'+captions+'</g></svg>';
  return "data:image/svg+xml;base64,"+Buffer.from(svg).toString("base64");
}
