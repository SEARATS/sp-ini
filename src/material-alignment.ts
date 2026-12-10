import {posix} from "node:path";
import {materialColors,presentColor} from "./ini-editor-tools";
import {parse} from "./ini";

export interface MaterialEdit {line:number; start:number; end:number; text:string}
interface Spot {line:number; start:number; end:number}
export interface MaterialDifference {
  message:string;
  mtl:Spot; ini:Spot;
  toMtl:MaterialEdit; toIni:MaterialEdit;
  preferredTarget:"mtl"|"ini";
  field:string;
}

function slot(line:number, raw:string, start:number, end:number) { return {line,start,end,value:raw.slice(start,end)}; }
type Slot = ReturnType<typeof slot>;
function insert(lines:string[], line:number, value:string, eol:string):MaterialEdit {
  return {line,start:lines[line].length,end:lines[line].length,text:eol+value};
}
function replace(s:Spot,text:string):MaterialEdit { return {...s,text}; }
function rgb(value:string) {
  const parts=value.trim().split(/\s+/);
  if (parts.length!==3 || parts.some(p=>!/^\d*\.?\d+(?:e[+-]?\d+)?$/i.test(p))) return;
  const numbers=parts.map(Number);
  if (numbers.every(n=>n>=0 && n<=1)) return numbers.map(n=>Math.round(n*255));
}
// Only consume known Wavefront map options. Leave an unfamiliar expression for the author.
function mapPath(s:Slot) {
  let value=s.value;
  while (value.startsWith("-")) {
    const option=/^-(?:o|s|t)\s+(?:-?\d*\.?\d+\s+){1,3}|^-mm\s+\S+\s+\S+\s+|^-(?:blendu|blendv|cc|clamp|imfchan|texres|type|boost|bm|colorspace)\s+\S+\s+/i.exec(value);
    if (!option) return;
    value=value.slice(option[0].length);
  }
  if (!value) return;
  const quote=value.startsWith('"') && value.endsWith('"');
  if (value.includes('"') && !quote) return;
  return {...s,start:s.end-value.length+Number(quote),end:s.end-Number(quote),value:quote?value.slice(1,-1):value};
}

export function mtlMaterials(text:string) {
  const lines=text.split(/\r?\n/), blocks:{name:string; header:Spot; maps:Slot[]; colors:Slot[]}[]=[];
  for(const [line,raw] of lines.entries()) {
    const m=/^\s*(newmtl|map_Kd|Kd)\s+([^#]*?)(?:\s*#.*|\s*)$/i.exec(raw);
    if (!m || !m[2].trim()) continue;
    const start=raw.search(/\S/)+m[1].length;
    const valueStart=start+raw.slice(start).search(/\S/);
    const s=slot(line,raw,valueStart,valueStart+m[2].trimEnd().length);
    if (m[1].toLowerCase()==="newmtl") blocks.push({name:s.value,header:s,maps:[],colors:[]});
    else if (blocks.length) (m[1].toLowerCase()==="kd"?blocks.at(-1).colors:blocks.at(-1).maps).push(s);
  }
  return {blocks,lines,eol:text.includes("\r\n")?"\r\n":"\n"};
}

/** dir is the MTL directory relative to the mod root (empty for a standalone export). */
export function materialDifferences(mtl:ReturnType<typeof mtlMaterials>,block:typeof mtl.blocks[number],text:string,dir:string):MaterialDifference[] {
  const doc=parse(text),out:MaterialDifference[]=[],eol=text.includes("\r\n")?"\r\n":"\n";
  if (!doc.sections.some(s=>/^(Shader|Textures|Properties)$/i.test(s.name))) return out;
  const textures=doc.sections.filter(s=>/^textures$/i.test(s.name)),properties=doc.sections.filter(s=>/^properties$/i.test(s.name));
  const diffuse=textures.flatMap(s=>s.keys.filter(k=>/^_MainTex$/i.test(k.name)));
  const map=block.maps[0] && mapPath(block.maps[0]), key=diffuse[0];
  const resource=(s:string)=>posix.normalize(s.replace(/\\/g,"/"));
  const simple=(s:string)=>!/[,:;#"]|^[/\\]|\/\//.test(s);
  const fromMtl=map && resource(posix.join(dir,resource(map.value))),fromIni=key?.value && resource(key.value);
  const sameMap=process.platform==="win32" ? fromMtl?.toLowerCase()===fromIni?.toLowerCase() : fromMtl===fromIni;
  if (block.maps.length<=1 && (!block.maps.length || map && simple(map.value)) && textures.length<=1 && diffuse.length<=1 &&
      (!key?.value || simple(key.value)) && (fromMtl || fromIni) && !sameMap && !fromMtl?.startsWith("../") && !fromIni?.startsWith("../")) {
    const header=textures[0]?.line ?? doc.sections[0].line;
    const ini=key?slot(key.line,doc.lines[key.line],key.valueStart,key.valueStart+key.value.length):slot(header,doc.lines[header],0,doc.lines[header].length);
    let toIni:MaterialEdit;
    if (key) toIni=replace(ini,fromMtl??"");
    else if (textures.length) toIni=insert(doc.lines,header,"_MainTex="+fromMtl,eol);
    else toIni=insert(doc.lines,doc.lines.length-1,"[Textures]"+eol+"_MainTex="+fromMtl,eol);
    const path=fromIni && posix.relative("/"+dir,"/"+fromIni);
    const toMtl=map ? path ? replace(map,path) : replace({...map,start:mtl.lines[map.line].search(/\S/),end:block.maps[0].end},"") :
      insert(mtl.lines,block.header.line,"map_Kd "+path,mtl.eol);
    out.push({field:"diffuse texture",message:"Diffuse textures differ for "+block.name+". MTL uses "+(fromMtl||"(none)")+" and INI uses "+(fromIni||"(none)")+".",
      mtl:map??block.header,ini,toIni,toMtl,preferredTarget:fromIni?"mtl":"ini"});
  }
  const colors=properties.flatMap(s=>s.keys.filter(k=>/^_Color$/i.test(k.name)));
  if (properties.length===1 && colors.length===1 && block.colors.length===1) {
    const k=colors[0],m=block.colors[0],a=rgb(m.value);
    const color=materialColors(doc).find(c=>c.range.start.line===k.line);
    const b=color && [color.color.red,color.color.green,color.color.blue].map(v=>Math.round(v*255));
    if (a && b && a.some((v,i)=>v!==b[i])) {
      const ini=slot(k.line,doc.lines[k.line],color.range.start.character,color.range.end.character);
      out.push({field:"diffuse color",message:"Diffuse colors differ for "+block.name+" (Kd and _Color).",mtl:m,ini,preferredTarget:"mtl",
        toIni:replace(ini,presentColor({red:a[0]/255,green:a[1]/255,blue:a[2]/255,alpha:color.color.alpha},color.range,ini.value)[0].label),
        toMtl:replace(m,b.map(n=>Number((n/255).toFixed(6))).join(" "))});
    }
  }
  return out;
}
