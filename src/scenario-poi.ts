import {parse,type IniSection} from "./ini";
import {editIniSections,find,get,position,type Change,type Point,type Scenario} from "./scenario";
import {lastLine} from "./ini-section";
import {replaceSection} from "./scenario-text";

export const poiKinds=["Airport","Port","City","Installation","Scenery","Label"] as const;
export type PoiKind=typeof poiKinds[number];
export type Poi=Point & {name:string;title:string;kinds:PoiKind[];nation?:string;role?:string};
export type PoiLayer={uri:string;file:string;target:string;kind:PoiKind;points:Poi[];enabled:boolean;vanilla:boolean};
export type ScenarioMap={
  sources:{id:string;name:string}[];source:string;terrain:string;layers:PoiLayer[];
  custom:boolean;overview?:string;warning?:string;shipping?:import("./scenario-shipping").Shipping;
};
export const mapPath=(s:string)=>s.trim().replaceAll("\\","/").replace(/^\/+/,"").toLowerCase();
export function fileKind(path:string):PoiKind {
  const name=path.split(/[\\/]/).pop();
  return poiKinds.find(k=>new RegExp(k,"i").test(name))??"City";
}
export function backgroundSettings(text:string):[string,string][] {
  // Mission file lists override the corresponding editor defaults, including zero counts.
  if(!/^\s*\[BackgroundData\]/im.test(text))return [];
  const s=find(parse(text),"BackgroundData");
  return (s?.keys??[]).filter(k=>/^(NumberOfBackground\w+Files|Background\w+File\d+_Path)$/i.test(k.name))
    .map(k=>[k.name.toLowerCase(),mapPath(k.value)]);
}
export function backgroundFiles(config:Map<string,string>) {
  const files=new Map<string,PoiKind>();
  for(const kind of poiKinds) {
    const key="background"+kind.toLowerCase()+"file";
    const count=Math.min(1024,Number(config.get("numberof"+key+"s")));
    for(let i=1;i<=count;i++) {
      const name=config.get(key+i+"_path");
      if(name)files.set(name,kind);
    }
  }
  return files;
}
const namedLayer=/(?:^|[\\/])(?:[\w-]+_)?(?:cities|airports|ports|installations|scenery|map_labels)(?:_[^\\/]*)?\.ini$/i;
export function isPoiFile(path:string,text:string) {
  if(!/\.ini$/i.test(path)||/^\s*\[(?:Mission|Campaign)\]/im.test(text))return false;
  const target=/^\s*#!(?:extend|prepend)\s+([^\r\n,]+\.ini)\s*$/im.exec(text)?.[1];
  if(namedLayer.test(path)||namedLayer.test(target)||/^# Points of interest\s*$/im.test(text))return true;
  return /^\s*Location\s*=\s*[-+.\d]+\s*,\s*[-+.\d]+/im.test(text)&&
    (/[\\/]campaigns[\\/]/i.test(path)||/^\s*(ShowAs|Nation|EgressPointLocation|Movements)\s*=/im.test(text));
}

export function poiKindsFor(s:IniSection,fallback:PoiKind) {
  const flags=get(s,"ShowAs")?.toLowerCase().split(",").map(v=>v.trim());
  const kinds=poiKinds.filter(k=>flags?.includes(k.toLowerCase()));
  return kinds.length?kinds:[fallback];
}
export function pointOfInterest(s:IniSection,kind:PoiKind,lines?:string[]):Poi|undefined {
  const p=position(get(s,"Location"));
  if(!p)return;
  const caption=kind==="Airport"&&/^;\s*(.+)$/.exec(lines?.[s.line+1]?.trim())?.[1];
  return {lat:p.lat,lon:p.lon,name:s.name,title:get(s,"Name")||s.comment||caption||s.name,
    kinds:poiKindsFor(s,kind),nation:get(s,"Nation"),role:get(s,"Role")};
}

// Only edit literal sections of this file. An extend target is never a write destination.
export function editableLayer(doc:Scenario) {
  const [m]=doc.modifiers;
  return !m||doc.modifiers.length===1&&/^(extend|prepend)$/.test(m.name)&&
    m.line<(doc.sections[0]?.line??Infinity)&&/^[^,\r\n]+\.ini$/i.test(m.args.trim());
}
export function editPois(text:string,changes:Change[]|{section:string;source:string},remove?:string,rename?:string) {
  const doc=parse(text);
  if(!editableLayer(doc))throw Error("Edit this layer's directives in source.");
  if(remove) {
    const s=find(doc,remove);
    if(!s||doc.sections.some(t=>t!==s&&t.name.toLowerCase()===remove.toLowerCase()))
      throw Error("Choose a unique location in source.");
    const lines=text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g);
    if(rename!==undefined) {
      if(!rename.trim()||rename.trim()!==rename||/^[=*-]|[\[\];#\r\n]|\/\//.test(rename)||
        doc.sections.some(t=>t!==s&&t.name.toLowerCase()===rename.toLowerCase()))
        throw Error("Choose a valid, unique location name.");
      const line=lines[s.line];
      lines[s.line]=line.slice(0,s.start)+rename+line.slice(s.start+s.name.length);
    } else lines.splice(s.line,lastLine(s)-s.line+1);
    return lines.join("");
  }
  const next=Array.isArray(changes)?editIniSections(text,{...doc,modifiers:[]},changes):
    replaceSection(text,changes.section,changes.source,true);
  const check=parse(next);
  const touched=Array.isArray(changes)?changes.filter(c=>/^location$/i.test(c.key)).map(c=>c.section):[changes.section];
  for(const name of touched)if(!position(get(find(check,name),"Location")))
    throw Error("Location needs a valid latitude, longitude and optional height.");
  return next;
}
