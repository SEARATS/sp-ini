import {raster} from "./event-xml";
import type {StoryLibrary} from "./story-parent";
import {stationeryPaths,templates} from "./event-templates";
import {posix} from "node:path";
import type {CampaignResponse,EventLink} from "./campaign-events";
import {campaignFolder,campaignPath} from "./campaign";
import {normalize,type Catalog,type CatalogFile} from "./catalog";
import {missionPreview,type MissionPreview,type UnitInfo} from "./scenario-details";
import type {Scenario} from "./scenario";
import type {StarterLists} from "./stock-index";

export function unitInfo(catalog:Catalog,locale="en",gallery?:StarterLists):UnitInfo[] {
  const pictures=new Map<string,UnitInfo["blur"]>();
  for(const tab of ["hulls","aircraft","ground","statics"] as const) {
    for(const [,,blur,key] of gallery?.[tab]??[]) {
      if(!blur||!key)continue;
      try {
        const [kind,rel]=JSON.parse(key);
        if(kind==="unit")pictures.set(normalize(rel),blur);
      } catch { /* Optional prediction from a different release. */ }
    }
  }
  const code=locale.toLowerCase().split("-")[0],language=({zh:"cn",vi:"vn"})[code]||code;
  return Array.from(catalog.units.values(),refs=>{
    const {name,kinds,file,flightDeck,length,beam,speeds,steering}=catalog.preferred(refs)[0],id=name.toLowerCase();
    const dictionary=kinds.some(k=>["aircraft","helicopter"].includes(k))?"aircraft_names":
      kinds.includes("landunit")?"land_units_names":kinds.includes("biologic")?"biologic_names":"vessel_names";
    const english=catalog.cardDictionaries.get("language_en/"+dictionary)?.get(id);
    const local=catalog.cardDictionaries.get("language_"+language+"/"+dictionary)?.get(id);
    const labels=local&&local!==english?new Map([...(english??[]),...local]):english;
    const title=labels?.get("default")?.split(",")[0]?.trim();
    const classification=labels?.get("type")?.split(",").at(-1)?.trim();
    const variants:Record<string,string>={};
    for(const [key,text] of labels??[]) {
      if(!/^(variant|squadron)\d+$/.test(key)) continue;
      const label=text.split(",")[0].trim();
      if(label&&label!==title)variants[key]=label;
    }
    const blur=file.source==="Vanilla"&&file.rel?pictures.get(normalize(file.rel)):undefined;
    const loadouts=catalog.loadouts.choices(id);
    const source=file.source+" / "+file.rel;
    const alternatives=refs.slice().filter(r=>r.file!==file).map(r=>r.file.source+" / "+r.file.rel);
    const hull=kinds.includes("vessel")?{length,beam,category:english?.get("type")?.split(",").at(-1)?.trim()}:undefined;
    return {name,kinds,title,classification,...hull,variants,blur,flightDeck,speeds,steering,source,alternatives,
      english:language==="en"?undefined:Object.fromEntries([...english??[]].filter(([key])=>/^(variant|squadron)\d+$/.test(key))),...loadouts.length?{loadouts}:{}};
  });
}

// Match Go to Definition's campaign-relative path and content-root precedence.
// Reads go through the same open-buffer and stamped file cache as the unit editor.
export async function campaignPreviews(catalog:Catalog,uri:string,files:string[],
    read:(file:CatalogFile)=>Promise<Scenario|undefined>,cancelled=()=>false,
    onIni?:(file:string,uri:string,doc:Scenario)=>void) {
  const folder=campaignFolder(uri,catalog);
  const result:Record<string,MissionPreview>={};
  for(const file of new Set(files)) {
    if(cancelled())break;
    if(!/\.ini$/i.test(file))continue;
    const path=campaignPath(normalize(file),folder);
    const ref=catalog.preferred(catalog.paths.get(path)??[])[0];
    if(!ref)continue;
    const doc=await read(ref.file).catch(()=>undefined);
    if(doc)onIni?.(file,ref.file.uri,doc);
    const preview=doc&&missionPreview(doc);
    if(preview)result[file]=preview;
  }
  return result;
}

// Resolve only indexed assets, in the same source order as Go to Definition.
// A whole campaign often shares one art folder. Send its directory once.
export function campaignEventFiles(catalog:Catalog,uri:string,links:EventLink[],pageFiles:string[]=[]) {
  const folder=campaignFolder(uri,catalog),wanted=new Set<string>();
  const images:CampaignResponse["images"]=Object.create(null);
  const relative=(raw:string)=>{
    if(!raw||/^(?:[\\/]|[a-z]+:)|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(raw))return;
    return campaignPath(normalize(raw),folder);
  };
  const lookup=(key:string)=>catalog.preferred(catalog.assets.get(key)??[])[0]?.file.uri;
  const events=links.map(({id,file,assets,tile})=>{
    const path=relative(file),art=relative(tile);
    const page=path&&/\.x(?:a)?ml$/i.test(path)?lookup(path):undefined;
    const folders=page?[...new Set([relative(assets)?.replace(/\/+$/,""),posix.dirname(path)].filter(Boolean))]:[];
    for(const dir of folders)wanted.add(dir);
    return {id,page,folders,tile:art&&raster.test(art)?lookup(art):undefined};
  });
  // Only installed game files can supply a template. Mod overrides still win on the graph.
  const library:StoryLibrary={pages:[],images:Object.create(null),campaigns:{}};
  const vanilla=(key:string)=>catalog.assets.get(key)?.find(ref=>ref.file.source==="Vanilla")?.file.uri;
  for(const {sources} of templates)for(const {path} of sources) {
    const page=vanilla(normalize(path));
    if(page)library.pages.push([path,page]);
    const folder=posix.dirname(path);
    if(!library.images[folder]) {
      library.images[folder]=[];
      const ini=catalog.paths.get(posix.join(folder,"../campaign.ini"))?.find(ref=>ref.file.source==="Vanilla");
      if(ini)library.campaigns[folder]=ini.file.uri;
    }
  }
  for(const key of catalog.assets.keys()) {
    if(!raster.test(key))continue;
    const dir=posix.dirname(key);
    if(library.images[dir]) {
      const uri=vanilla(key);
      if(uri)library.images[dir].push([posix.basename(key).replace(raster,""),uri]);
    }
    if(wanted.has(dir))(images[dir]??=[]).push([posix.basename(key).replace(raster,""),lookup(key)]);
  }
  const stationery:[string,string][]=[];
  for(const path of stationeryPaths) {
    const image=lookup(relative(path))??lookup(normalize(path));
    if(image)stationery.push([path,image]);
  }
  const pageUris:[string,string][]=[];
  for(const file of new Set(pageFiles)) {
    const path=relative(file),url=path&&/\.x(?:a)?ml$/i.test(path)&&lookup(path);
    if(url)pageUris.push([file,url]);
  }
  return {events,images,stationery,pageUris,library};
}
