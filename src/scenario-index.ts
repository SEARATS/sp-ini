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
    const {name,kinds,file,flightDeck}=catalog.preferred(refs)[0],id=name.toLowerCase();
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
    return {name,kinds,title,classification,variants,blur,flightDeck};
  });
}

// Match Go to Definition's campaign-relative path and content-root precedence.
// Reads go through the same open-buffer and stamped file cache as the unit editor.
export async function campaignPreviews(catalog:Catalog,uri:string,files:string[],
    read:(file:CatalogFile)=>Promise<Scenario|undefined>,cancelled=()=>false) {
  const folder=campaignFolder(uri,catalog);
  const result:Record<string,MissionPreview>={};
  for(const file of new Set(files)) {
    if(cancelled())break;
    if(!/\.ini$/i.test(file))continue;
    const path=campaignPath(normalize(file),folder);
    const ref=catalog.preferred(catalog.paths.get(path)??[])[0];
    if(!ref)continue;
    const doc=await read(ref.file).catch(()=>undefined);
    const preview=doc&&missionPreview(doc);
    if(preview)result[file]=preview;
  }
  return result;
}
