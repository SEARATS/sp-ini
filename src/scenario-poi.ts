import type {SiteIssue} from "./scenario-site-review";
import {parse,type IniSection} from "./ini";
import {editIniSections,find,get,geo,valid,position,type Change,type Point,type Scenario} from "./scenario";
import {lastLine} from "./ini-section";
import {replaceSection} from "./scenario-text";
import {scenarioBounds,type Bounds} from "./scenario-bounds";

const backgroundKinds=["Airport","Port","City","Installation","Scenery"] as const;
export const poiKinds=[...backgroundKinds,"Label"] as const;
export type PoiKind=typeof poiKinds[number];
export type Poi=Point & {name:string;title:string;kinds:PoiKind[];nation?:string;role?:string;line?:number};
export type PoiLayer={uri:string;file:string;target:string;kind:PoiKind;points:Poi[];enabled:boolean;vanilla:boolean;source?:string;extendsTarget?:boolean;issues?:SiteIssue[]};
export type ScenarioMap={
  sources:{id:string;name:string}[];source:string;terrain:string;layers:PoiLayer[];original?:PoiLayer;
  custom:boolean;overview?:string;warning?:string;shipping?:import("./scenario-shipping").Shipping;
};
export const mapPath=(s:string)=>s.trim().replaceAll("\\","/").replace(/^\/+/,"").toLowerCase();
export function fileKind(path:string):PoiKind {
  const name=path.split(/[\\/]/).pop();
  return poiKinds.find(k=>new RegExp(k,"i").test(name))??"City";
}
export function backgroundSettings(source:string|Scenario):[string,string][] {
  if(typeof source==="string"&&!/^\s*\[BackgroundData\]/im.test(source))return [];
  const s=find(typeof source==="string"?parse(source):source,"BackgroundData");
  return (s?.keys??[]).filter(k=>/^(NumberOfBackground\w+Files|Background\w+File\d+_Path)$/i.test(k.name))
    .map(k=>[k.name.toLowerCase(),mapPath(k.value)]);
}
export function backgroundFiles(config:Map<string,string>) {
  const files=new Map<string,PoiKind>();
  for(const kind of backgroundKinds) {
    const key="background"+kind.toLowerCase()+"file";
    const count=Math.min(1024,Number(config.get("numberof"+key+"s")));
    for(let i=1;i<=count;i++) {
      const name=config.get(key+i+"_path");
      if(name)files.set(name,kind);
    }
  }
  return files;
}

export const backgroundEnabled=(doc:Scenario)=>/^true$/i.test(get(find(doc,"Environment"),"LoadBackgroundData"));
export const loadBackground=(enabled:boolean):Change=>({
  section:"Environment",key:"LoadBackgroundData",value:enabled?"True":"False"
});

// The game addresses a whole file (including #!extend contributors) by its target.
// Keep the numbered path and any companion fields together in one undoable edit.
type LayerFile=Pick<PoiLayer,"target"|"kind"|"file">;
export function backgroundChanges(doc:Scenario,layer:LayerFile,add:boolean):Change[] {
  if(layer.kind==="Label")throw Error("Map labels are only available in the editor.");
  const files=backgroundFiles(new Map(backgroundSettings(doc)));
  if(add===files.has(layer.target))return [];
  const changes=add?appendLayers(doc,[layer]):removeLayers(doc,new Set([layer.target]));
  if((add||files.size===1)&&backgroundEnabled(doc)!==add)changes.push(loadBackground(add));
  return changes;
}

const section="BackgroundData";
function fileCount(s:IniSection,key:string) {
  const count=Number(get(s,key)??0);
  if(!Number.isInteger(count)||count<0||count>1024)throw Error("Check "+key+" in source.");
  return count;
}
function appendLayers(doc:Scenario,layers:LayerFile[]) {
  const s=find(doc,section);
  const changes:Change[]=[];
  for(const type of backgroundKinds) {
    const added=layers.filter(l=>l.kind===type);
    if(!added.length)continue;
    const prefix="Background"+type+"File",key="NumberOf"+prefix+"s";
    let count=fileCount(s,key);
    changes.push({section,key,value:String(count+added.length)});
    for(const {target,file} of added) {
      const path=prefix+(++count)+"_Path",existing=get(s,path);
      if(count>1024||existing&&mapPath(existing)!==target)
        throw Error("Check "+key+" before adding a file. The next slot is unavailable.");
      const value="\\"+(mapPath(file)===target?file:target).replaceAll("/","\\");
      changes.push({section,key:path,value});
    }
  }
  return changes;
}
function removeLayers(doc:Scenario,targets:Set<string>) {
  const s=find(doc,section);
  const changes:Change[]=[];
  for(const type of backgroundKinds) {
    const prefix="Background"+type+"File",key="NumberOf"+prefix+"s";
    const count=fileCount(s,key);
    // A path can appear more than once. Zero marks the slots to remove.
    const slots:number[]=[];
    let kept=0;
    for(let i=1;i<=count;i++)slots[i]=targets.has(mapPath(get(s,prefix+i+"_Path")??""))?0:++kept;
    if(kept===count)continue;
    changes.push({section,key,value:String(kept)});
    const pattern=new RegExp("^"+prefix+"(\\d+)(_.+)$","i");
    for(const entry of s.keys) {
      const match=pattern.exec(entry.name);
      if(!match)continue;
      const i=+match[1],slot=slots[i];
      if(slot===0)changes.push({section,key:entry.name,value:null});
      else if(slot<i)changes.push({section,key:entry.name,rename:prefix+slot+match[2],value:entry.value});
    }
  }
  return changes;
}

export const autoMarker="; @sp-ini:auto-layers";
export const autoLayers=(doc:Scenario)=>doc.lines.some(line=>line.trim()===autoMarker);

// An extension can add points to the same target, or move an existing ID out of bounds.
// Resolve overrides before testing the playable square, independently of camera position.
export function autoLayerPlan(doc:Scenario,layers:PoiLayer[],bounds:Bounds) {
  const matches=new Map<string,PoiLayer>(),seen=new Set<string>();
  for(const layer of layersByPriority(layers)) {
    if(layer.kind==="Label"||matches.has(layer.target))continue;
    for(const p of layer.points) {
      const id=layer.target+"\n"+p.name.toLowerCase();
      if(seen.has(id))continue;
      seen.add(id);
      if(bounds.contains(p)){matches.set(layer.target,layer);break;}
    }
  }
  const selected=backgroundFiles(new Map(backgroundSettings(doc)));
  // Leave unresolved references intact. An unloaded mod is not an empty layer.
  const removed=new Set(layers.filter(l=>l.kind!=="Label"&&selected.has(l.target)&&!matches.has(l.target)).map(l=>l.target));
  const added=[...matches.values()].filter(l=>!selected.has(l.target));
  const loading=matches.size>0||selected.size>removed.size&&backgroundEnabled(doc);
  return {removed,added,loading,count:matches.size,stale:!!(added.length||removed.size||loading!==backgroundEnabled(doc))};
}
export const layersByPriority=(layers:PoiLayer[])=>[...layers].sort((a,b)=>
  Number(a.vanilla)-Number(b.vanilla)||a.file.localeCompare(b.file));

// Generate ordinary game keys. Only the preference is editor metadata.
export function syncAutoLayers(text:string,layers:PoiLayer[],enable?:boolean) {
  if(enable===undefined&&!text.includes(autoMarker))return text;
  let doc=parse(text);
  const on=autoLayers(doc);
  if(enable===false)return on?text.replace(/^[ \t]*; @sp-ini:auto-layers[ \t]*(?:\r\n|\n|\r|$)/m,""):text;
  if(!on&&!enable)return text;
  if(doc.modifiers.length||!find(doc,"Mission"))throw Error("Choose an editable mission.");
  if(!on) {
    const eol=text.match(/\r\n|\n|\r/)?.[0]??"\n";
    const lines=text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g);
    lines.splice(find(doc,"Mission").line,0,autoMarker+eol);
    text=lines.join("");doc=parse(text);
  }
  const bounds=scenarioBounds(doc);
  if(!bounds)return text;
  const {removed,added,loading}=autoLayerPlan(doc,layers,bounds);
  // Compact first so a new file can reuse a vacated slot of the same kind.
  if(removed.size) {
    text=editIniSections(text,doc,removeLayers(doc,removed));
    doc=parse(text);
  }
  const changes=appendLayers(doc,added);
  if(loading!==backgroundEnabled(doc))changes.push(loadBackground(loading));
  return changes.length?editIniSections(text,doc,changes):text;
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
export function pointOfInterest(s:IniSection,kind:PoiKind,lines?:string[],base?:Poi):Poi|undefined {
  // A simple #!extend replaces only the keys it supplies, even for a site
  // whose coordinates and display roles all come from the lower layer.
  const location=get(s,"Location");
  const p=location===undefined?base:position(location);
  if(!p)return;
  const caption=kind==="Airport"&&/^;\s*(.+)$/.exec(lines?.[s.line+1]?.trim())?.[1];
  return {lat:p.lat,lon:p.lon,name:s.name,line:s.keys.find(k=>/^location$/i.test(k.name))?.line??s.line,title:get(s,"Name")||s.comment||caption||base?.title||s.name,
    kinds:base&&get(s,"ShowAs")===undefined?base.kinds:poiKindsFor(s,kind),
    nation:get(s,"Nation")??base?.nation,role:get(s,"Role")??base?.role};
}

// Only edit literal sections of this file. An extend target is never a write destination.
export function editableLayer(doc:Scenario) {
  const [m]=doc.modifiers;
  return !m||doc.modifiers.length===1&&/^(extend|prepend)$/.test(m.name)&&
    m.line<(doc.sections[0]?.line??Infinity)&&/^[^,\r\n]+\.ini$/i.test(m.args.trim());
}
export function sitePosition(text:string,target:string,name:string,p:Point,extension:boolean) {
  const doc=parse(text),directive=doc.modifiers[0];
  if(!Number.isFinite(p?.lat)||!Number.isFinite(p?.lon)||!valid(p))throw Error("Enter a valid latitude and longitude.");
  if(!editableLayer(doc)||!name||/^[=*-]|[\[\];#\r\n]|\/\//.test(name)||
     (extension?directive?.name!=="extend"||mapPath(directive.args)!==target:!!directive))
    throw Error("Open the layer to check its section ID or directives.");
  const matches=doc.sections.filter(s=>s.name.toLowerCase()===name.toLowerCase());
  if(matches.length>1||!extension&&!matches.length)throw Error("Check the site ID in the destination layer.");
  const section=matches[0],locations=section?.keys.filter(k=>/^location$/i.test(k.name))??[];
  if(locations.length>1)throw Error("This site has multiple Location fields.");
  const parts=locations[0]?.value.split(",");
  const value=geo(p)+(parts?.length===3?","+parts[2]:"");
  return editPois(text,[{section:section?.name??name,key:locations[0]?.name??"Location",value}]);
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
  const touched=Array.isArray(changes)?changes:[{section:changes.section,key:"Location"},{section:changes.section,key:"EgressPointLocation"}];
  for(const {section,key} of touched) {
    if(!/^(EgressPoint)?Location$/i.test(key))continue;
    const raw=get(find(check,section),key);
    if(raw===undefined&&/^egress/i.test(key))continue;
    if(!position(raw))throw Error(key+" needs a valid latitude, longitude and optional height.");
  }
  return next;
}
