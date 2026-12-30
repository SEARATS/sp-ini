import {imageKey,pageElements,raster} from "./event-xml";
import type {CampaignProblem} from "./campaign-problems";
import type {Fleet} from "./campaign-units";
import type {VariableFile} from "./campaign-variables";
import type {MissionNode} from "./campaign-graph";
import type {MissionPreview} from "./scenario-details";

export type EventLink=Pick<MissionNode,"id"|"file"|"assets"|"tile">;
export type CampaignRequest={uri:string;files:string[];events:EventLink[];pageFiles?:string[];dirtyInis?:[string,string][]};
export type CampaignResponse={
  missions:Record<string,MissionPreview>;
  problems?:CampaignProblem[];
  trace?:import("./campaign-execution").CampaignTrace;
  variableFiles?:VariableFile[];
  fleet?:Fleet;
  pageUris?:[string,string][];
  library?:import("./story-parent").StoryLibrary;
  stationery?:[string,string][];
  events:{id:number;page?:string;tile?:string;folders:string[]}[];
  images:Record<string,[string,string][]>;
};
export type EventPreview={xml?:string;tile?:string;images:[string,string][];error?:string};

// Resolve image bindings against the page's own art folders. Never turn an
// arbitrary Source attribute into a request, even for a local file.
export async function eventPreviews(result:CampaignResponse,read:(uri:string)=>Promise<string>,
    image:(uri:string)=>string,cancelled:()=>boolean) {
  const previews:Record<number,EventPreview>={};
  const pages=new Map<string,{xml:string;keys:Set<string>}>();
  for(const {id,page,tile,folders} of result.events) {
    if(cancelled())break;
    const preview:EventPreview=previews[id]={images:[],tile:tile&&image(tile)};
    if(!page)continue;
    try {
      if(!pages.has(page)) {
        const xml=await read(page),keys=new Set<string>();
        for(const element of pageElements(xml)) {
          for(const key of ["Source","ImageSource"]) {
            const span=element.fields.get(key);
            if(span) {
              const source=xml.slice(span.start,span.end).replace(/&(amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi,(_,code)=>
                code.startsWith("#") ? String.fromCodePoint(Number(code.slice(1).replace(/^x/i,"0x")))
                  : ({amp:"&",quot:'"',apos:"'",lt:"<",gt:">"})[code]);
              keys.add(imageKey(source).toLowerCase().replace(raster,""));
            }
          }
        }
        pages.set(page,{xml,keys});
      }
      const {xml,keys}=pages.get(page);
      preview.xml=xml;
      const remaining=new Set(keys);
      for(const folder of folders)for(const [key,uri] of Object.hasOwn(result.images,folder)?result.images[folder]:[]) {
        if(remaining.delete(key))preview.images.push([key,image(uri)]);
      }
    } catch {preview.error="Cannot preview this story page";}
  }
  return previews;
}
