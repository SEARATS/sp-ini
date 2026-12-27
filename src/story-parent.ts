import {inspiration,type TemplateChoice} from "./event-templates";
import {field,parse} from "./ini";
import {pageElements,raster} from "./event-xml";

export interface StoryLibrary {
  campaigns?:Record<string,string>;
  pages:[string,string][];
  images:Record<string,[string,string][]>;
}

export interface ParentPage {
  source:string;
  name?:string;
  description?:string;
  xml:string;
  dir:string;
  images:[string,string][];
}

// The source is a catalog entry, never a path or XML supplied by the webview.
// Keep the parent's formatting, but do not run its slide links or campaign commands.
export async function parentPage(choice:TemplateChoice,library:StoryLibrary,read:(uri:string)=>Promise<string>):Promise<ParentPage|undefined> {
  const source=inspiration(choice).path;
  const uri=library.pages.find(([file])=>file===source)?.[1];
  if(!uri)return;
  const original=(await read(uri)).replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  const items=pageElements(original);
  if(!items.length)return;
  let xml=original;
  for(const item of items.reverse()) {
    if(!item.fields.has("Command")&&!item.fields.has("CommandParameter"))continue;
    const clean=original.slice(item.start,item.end).replace(/\s+Command(?:Parameter|Target)?\s*=\s*(?:"[^"]*"|'[^']*')/g,"");
    xml=xml.slice(0,item.start)+clean+xml.slice(item.end);
  }
  const keys=new Set<string>();
  for(const match of xml.matchAll(/\{Binding\s+(?:DataContext\.)?Assets\[([^\]]+)\]/g))
    keys.add(match[1].toLowerCase().replace(raster,""));

  // A FreeEvent gets a single AssetsPath. Some Argentine slides use the UK's photo library.
  const own=source.slice(0,source.lastIndexOf("/"));
  const campaign=library.campaigns?.[own];
  const ini=campaign&&await read(campaign).catch(()=>"");
  const entry=parse(ini??"").sections.find(s=>
    field(s,"filepath_en")?.value.replaceAll("\\","/").toLowerCase()===source.toLowerCase());
  const value=(key:string)=>field(entry,key+"_en")?.value;
  const declared=value("assetspath")?.replaceAll("\\","/").replace(/\/$/,"").toLowerCase();
  const dir=[declared,own,...Object.keys(library.images)].find(folder=>{
    if(!folder||!Object.hasOwn(library.images,folder))return false;
    const available=new Set(library.images[folder]?.map(([name])=>name));
    return [...keys].every(key=>available.has(key));
  });
  if(!dir)return;
  const images=(library.images[dir]??[]).filter(([key])=>keys.has(key));
  const credit="<!-- SP.ini template from Sea Power: "+source+" -->\n";
  return {source,dir,images,name:value("name"),description:value("description"),xml:xml.replace(/^(<\?xml[^?]*\?>\s*)?/,prefix=>prefix+credit)};
}
