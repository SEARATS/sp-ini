import {field,parse,type IniSection} from "./ini";
import type {Change,Scenario} from "./scenario";

type RecordData=Record<string,unknown>;
type Item=RecordData & {id:string;geometry:RecordData;style?:RecordData};
type Content={symbols:Item[];zones:Item[];annotations?:unknown[]};
const section=(doc:Scenario,name:string)=>doc.sections.find(s=>s.name.toLowerCase()===name);
const version=(doc:Scenario)=>parseInt(field(section(doc,"file"),"formatversion")?.value||"1",10);
export const usesContent=(doc:Scenario)=>version(doc)>=2||!!section(doc,"mapcontent")||!!section(doc,"mapsave");
const virtual=new WeakSet<IniSection>();
export const mapItem=(s:IniSection)=>virtual.has(s);
const problems=new WeakMap<Scenario,string>();
export const mapError=(doc:Scenario)=>problems.get(doc);
const invalid="Cannot read [MapContent] Data. Map editing is disabled to preserve the original data.";
const object=(v:unknown):v is RecordData=>!!v&&typeof v==="object"&&!Array.isArray(v);

export function decodeContent(data:string):Content {
  if(!data)return {symbols:[],zones:[],annotations:[]};
  if(!/^[A-Za-z0-9_-]+$/.test(data))throw Error(invalid);
  const bytes=Uint8Array.from(atob(data.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
  const content=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  if(!object(content))throw Error(invalid);
  for(const key of ["symbols","zones","annotations"]){
    const list=content[key];
    if(list===undefined)continue;
    if(!Array.isArray(list))throw Error(invalid);
    if(key!=="annotations")for(const item of list){
      if(!object(item)||typeof item.id!=="string"||!item.id.trim()||!object(item.geometry)||
          item.style!=null&&!object(item.style))throw Error(invalid);
    }
  }
  return {symbols:[],zones:[],...content};
}
function encode(content:Content){
  const bytes=new TextEncoder().encode(JSON.stringify(content));
  let binary="";
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}

// Adapt the beta's JSON to the same inspector, drawing tools and map handles as legacy INIs.
// Never insert generated lines into the source or reserialize an unrelated edit.
const geometry={Shape:"shape",GeoPoint:"centre",Bearing:"bearingDeg",WidthNm:"widthNm",HeightNm:"heightNm",
  RadiusNm:"radiusNm",RadiusXNm:"radiusXNm",RadiusZNm:"radiusYNm"};
const style={Color:"color",BorderWidth:"strokeWidth",BorderOpacity:"strokeOpacity",LineStyle:"lineStyle",
  StartArrowHead:"startArrow",EndArrowHead:"endArrow"};
const fill={FillStyle:"kind",FillOpacity:"opacity"};
function fields(zone:boolean):Record<string,string>{
  return {LabelKey:"labelKey",LockPosition:"locked",VisibleIn:"views",...(zone?
    {Type:"type",NameKey:"nameKey",AllowedUnitTypes:"allowedUnits",Side:"side"}:
    {Kind:"kind",Side:"unitSide",Domain:"unitDomain"})};
}
function read(doc:Scenario) {
  if(version(doc)>2)throw Error("Unsupported mission format. Open the INI source to inspect it.");
  const source=section(doc,"mapcontent"),data=field(source,"data");
  if(doc.sections.filter(s=>/^mapcontent$/i.test(s.name)).length>1||source?.keys.filter(k=>/^data$/i.test(k.name)).length>1)throw Error(invalid);
  const content=decodeContent(data?.value);
  const used=new Set(doc.sections.filter(s=>!mapItem(s)).map(s=>s.name.toLowerCase()));
  const items=new Map<string,{item:Item;zone:boolean}>();
  for(const zone of [false,true])for(const item of zone?content.zones:content.symbols){
    let name=item.id;
    if(!/^[\w .-]+$/.test(name)||used.has(name.toLowerCase())||!/^(MapSymbol_|Zone)/i.test(name)){
      let i=items.size+1;
      do name=(zone?"Zone_":"MapSymbol_")+"Content"+i++;while(used.has(name.toLowerCase()));
    }
    used.add(name.toLowerCase());items.set(name,{item,zone});
  }
  return {content,items,line:data?.line??0};
}
export function contentProblem(doc:Scenario){
  if(!usesContent(doc))return;
  try{read(doc);}catch(e){return version(doc)>2?e.message:invalid;}
}
export function scenarioDocument(text:string){
  const doc=parse(text);
  if(!usesContent(doc))return doc;
  // The beta never merges old drawing registries into a v2 map. Keep the
  // source lines intact, but do not render stale symbols a second time.
  const legacy=new Set<string>(["mapsymbols","zones"]);
  for(const name of ["mapsymbols","zones"])for(const k of section(doc,name)?.keys??[])
    if(/^(symbol|zone)\d+$/i.test(k.name))legacy.add(k.value.toLowerCase());
  try {
    const {items,line}=read(doc);
    for(const [name,{item,zone}] of items){
      const s:IniSection={name,start:0,line,keys:[]};
      function add(key:string,value:unknown){
        if(value==null)return;
        s.keys.push({name:key,value:String(value),line,start:0,valueStart:0,section:s,repeated:false});
      }
      function project(keys:Record<string,string>,obj:RecordData){
        for(const [key,path] of Object.entries(keys))if(zone||key!=="Shape")add(key,obj?.[path]);
      }
      project(fields(zone),item);
      project(geometry,item.geometry);
      for(const key of ["points","curvePoints"]){
        const points=item.geometry[key];
        if(Array.isArray(points))points.forEach((p,i)=>add((key==="points"?"GeoPoint":"CurvePoint")+(i+1),p));
      }
      project(style,item.style);project(fill,item.style?.fill as RecordData);
      virtual.add(s);doc.sections.push(s);
    }
  }catch(e){problems.set(doc,version(doc)>2?e.message:invalid);}
  doc.sections=doc.sections.filter(s=>mapItem(s)||!legacy.has(s.name.toLowerCase())||
    !/^(MapSymbols|Zones)$/i.test(s.name)&&!field(s,"geopoint")&&!field(s,"geopoint1"));
  return doc;
}
export function contentZones(doc:Scenario){
  return read(doc).content.zones.map(zone=>zone.id);
}
export function nextMapId(doc:Scenario,kind:string) {
  const {items}=read(doc);
  const names=new Set([...items.keys(),...Array.from(items.values(),v=>v.item.id),...doc.sections.map(s=>s.name)].map(v=>v.toLowerCase()));
  const prefix=kind==="Symbol"?"MapSymbol_Symbol":"Zone";
  let n=1;
  while(names.has((prefix+n).toLowerCase())||field(section(doc,"language_en"),(prefix+n+"Label_en").toLowerCase()))n++;
  return n;
}
function point(value:string){
  const parts=value.split(",");
  if(parts.length!==2||parts.some((v,i)=>!v.trim()||!Number.isFinite(+v)||Math.abs(+v)>(i?180:90)))
    throw Error("Enter a valid latitude and longitude.");
  return parts.map(Number);
}
function setValue(item:Item,zone:boolean,{key,value}:Change){
  const g=item.geometry;
  const vertex=/^(Geo|Curve)Point(\d+)$/.exec(key);
  if(vertex){
    const path=vertex[1]==="Geo"?"points":"curvePoints";
    const list=(g[path]??=[]) as number[][];
    const index=Number(vertex[2])-1;
    if(!Array.isArray(list)||index<0||index>list.length||value===null)throw Error("Invalid vertex edit.");
    list[index]=point(value);return;
  }
  const target=fields(zone);
  let obj:RecordData=item,prop=target[key];
  if(Object.hasOwn(geometry,key)){obj=g;prop=geometry[key];}
  if(Object.hasOwn(style,key)){obj=item.style??={};prop=style[key];}
  if(Object.hasOwn(fill,key)){obj=((item.style??={}).fill??={}) as RecordData;prop=fill[key];}
  if(typeof prop!=="string")throw Error("Unsupported map field "+key+".");
  if(value===null){
    if(["Kind","Type","Shape","GeoPoint"].includes(key))throw Error(key+" is required.");
    delete obj[prop];return;
  }
  if(key==="GeoPoint")obj[prop]=point(value);
  else if(/^(LockPosition|StartArrowHead|EndArrowHead)$/.test(key)){
    if(!/^(true|false)$/i.test(value))throw Error("Choose True or False.");
    obj[prop]=/^true$/i.test(value);
  }else if(/(Nm|Opacity|Width)$|^Bearing$/.test(key)){
    if(!value.trim()||!Number.isFinite(+value)||key!=="Bearing"&&+value<0||/Opacity$/.test(key)&&+value>1)
      throw Error("Invalid "+key+".");
    obj[prop]=+value;
  }else if(key==="VisibleIn"||key==="AllowedUnitTypes")obj[prop]=value.replace(/(Campaign|Briefing)Map/g,"$1")||"None";
  else obj[prop]=value;
  if(key==="Kind")g.shape=value==="Line"?"Polyline":/^(Circle|Oval|Rectangle|Polygon)$/.test(value)?value:"Point";
}

export function contentChanges(doc:Scenario,changes:Change[]) {
  if(!usesContent(doc))return changes;
  if(version(doc)>2)throw Error("Unsupported mission format.");
  if(!changes.some(c=>/^(MapSymbols$|Zones$|MapSymbol_|Zone)/i.test(c.section)))return changes;
  const {items,content}=read(doc);
  const added=new Set<string>(),other:Change[]=[];
  for(const c of changes) {
    if(!/^(MapSymbols|Zones)$/i.test(c.section))continue;
    if(/^NumberOf(Symbols|Zones)$/.test(c.key))continue;
    const zone=c.section==="Zones",id=c.value;
    if(!id||items.has(id)||!(/^(MapSymbol_Symbol|Zone)\d+$/.test(id)))throw Error("Invalid map ID.");
    const item:Item={id,geometry:{},views:"All",locked:false};
    (zone?content.zones:content.symbols).push(item);items.set(id,{item,zone});added.add(id);
  }
  let changed=false;
  for(const c of changes){
    if(/^(MapSymbols|Zones)$/i.test(c.section))continue;
    const entry=items.get(c.section);
    if(!entry){
      if(/^(MapSymbol_|Zone\d+$)/i.test(c.section))throw Error("This legacy map object is ignored in format 2. Use the active map instead.");
      other.push(c);continue;
    }
    changed=true;
    if(added.has(c.section)&&c.key==="NumberOfGeoPoints")continue;
    if(added.has(c.section)&&entry.item.kind==="ThreatArrow"&&c.key==="GeoPoint1")continue;
    setValue(entry.item,entry.zone,c);
  }
  for(const id of added){
    const {item}=items.get(id);
    if(!item.geometry.shape)throw Error("Choose a shape.");
    if(item.geometry.points)delete item.geometry.centre;
  }
  if(changed)other.push({section:"MapContent",key:"Data",value:encode(content)});
  return other;
}
