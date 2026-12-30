import {siteIssues,checkSiteLinks} from "./scenario-site-review";
import {shipping} from "./scenario-shipping";
import {parse} from "./ini";
import * as path from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {realpath,stat} from "node:fs/promises";
import {within,type ContentRoot} from "./roots";
import {find,get,type Scenario} from "./scenario";
import {TerrainReader,terrainOverview} from "./scenario-dem";
import {backgroundFiles,editableLayer,fileKind,mapPath,pointOfInterest,type ScenarioMap} from "./scenario-poi";

type File={full:string;uri:string;rel:string;source:string};
type Source={dir:string;id:string;name:string;files:File[];terrain?:string;vanilla:boolean};
type Read=(file:File)=>Promise<Scenario>;

async function terrainDirectory(dir:string,relative:string) {
  // Config paths are mod input. Only read terrain inside the same indexed root.
  const folder=path.resolve(dir,relative.replaceAll("\\","/"));
  if(!within(dir,folder))return;
  const actual=await realpath(folder);
  if(within(await realpath(dir),actual)&&(await stat(actual)).isDirectory())return actual;
}

async function discover(roots:ContentRoot[],files:File[],read:Read) {
  const sources=new Map<string,Source>();
  function source(dir:string,name:string) {
    const id=pathToFileURL(dir).href;
    if(!sources.has(id))sources.set(id,{dir,id,name,files:[],vanilla:name==="Vanilla"});
    return sources.get(id);
  }
  for(const r of roots)if(r.source==="Vanilla")source(r.dir,r.source);
  for(const file of files) {
    // Catalog paths are relative to the mod, including nested workspace mods.
    const dir=path.resolve(file.full,...file.rel.split("/").map(()=>".."));
    source(dir,file.source).files.push(file);
  }
  return (await Promise.all([...sources.values()].map(async s=>{
    const meta=s.files.find(f=>/^_info\.ini$/i.test(f.rel));
    const info=meta&&await read(meta).catch(()=>undefined);
    const relative=info&&get(find(info,"Replaces"),"TerrainData");
    s.terrain=await terrainDirectory(s.dir,relative||"terrain/data").catch(()=>undefined);
    if(s.vanilla)return s;
    if(!s.terrain&&!s.files.some(f=>!/^(_info|config)\.ini$/i.test(f.rel)))return;
    s.name=(info&&get(find(info,"Language_en"),"Name"))||path.basename(s.dir);
    return s;
  }))).filter(Boolean).sort((a,b)=>Number(b.vanilla)-Number(a.vanilla)||a.name.localeCompare(b.name));
}

export class ScenarioMaps {
  private sources:Promise<Source[]>;
  private readers=new Map<string,TerrainReader>();
  private overview:{id:string;value:Promise<string>};
  constructor(private roots:ContentRoot[],private files:File[],private read:Read) {}
  private list() {return this.sources??=discover(this.roots,this.files,this.read);}
  async reader(id?:string) {
    const source=(await this.list()).find(s=>id?s.id===id:s.vanilla);
    if(!source?.terrain)return;
    if(!this.readers.has(source.id)) {
      if(this.readers.size>=2)this.readers.delete(this.readers.keys().next().value);
      this.readers.set(source.id,new TerrainReader(source.terrain));
    }
    return this.readers.get(source.id);
  }
  async map(uri:string,preferred?:string,previousTerrain?:string,background?:[string,string][],buffers=new Map<string,string>(),extra:string[]=[]):Promise<ScenarioMap> {
    const all=await this.list(),vanilla=all.find(s=>s.vanilla);
    const full=fileURLToPath(uri);
    const owner=all.filter(s=>within(s.dir,full)).sort((a,b)=>b.dir.length-a.dir.length)[0];
    // Standalone mission copies can identify their terrain by their unique POI paths.
    const referenced=backgroundFiles(new Map(background));
    const matches=all.filter(s=>s.terrain&&!s.vanilla&&s.files.some(f=>referenced.has(mapPath(f.rel))));
    const selected=all.find(s=>s.id===preferred)??owner??(matches.length===1?matches[0]:vanilla);
    const custom=!!selected?.terrain&&!selected.vanilla;
    const terrain=custom?selected:vanilla;
    const result:ScenarioMap={sources:all.map(({id,name})=>({id,name})),source:selected?.id,terrain:terrain?.id,custom,layers:[]};
    if(custom&&previousTerrain!==terrain.id) {
      if(this.overview?.id!==terrain.id)this.overview={id:terrain.id,value:terrainOverview(terrain.terrain)};
      result.overview=await this.overview.value.catch(()=>undefined);
      if(!result.overview)result.warning="Terrain overview unavailable. Check terrain/data/lowres.raw.";
    }
    const config=new Map<string,string>();
    const sources=custom||!vanilla||selected===vanilla?[selected]:[vanilla,selected];
    const files=sources.filter(Boolean).flatMap(s=>s.files.filter(f=>!/^_info\.ini$/i.test(f.rel)));
    // The background source can change independently of the POI file being
    // edited. Keep just that layer on top, never its mod's unrelated files.
    let current:File;
    if(!background) {
      current=owner?.files.find(f=>path.relative(f.full,full)==="");
      if(!current&&buffers.has(uri)) {
        const rel=path.basename(path.dirname(full)).toLowerCase()==="campaigns"?"campaigns/"+path.basename(full):path.basename(full);
        current={full,uri,rel,source:"Editor"};
      }
      if(current&&!files.includes(current))files.push(current);
    }
    // A new override belongs to the open scenario until discovery catches up.
    // Only its supplied text is eligible, never a filesystem read.
    for(const uri of extra)if(background&&buffers.has(uri)) {
      const full=fileURLToPath(uri);
      if(!files.some(f=>path.relative(f.full,full)===""))files.push({uri,full,rel:"campaigns/"+path.basename(full),source:"Local override"});
    }
    // Only read catalogued files from disk. A new layer can arrive as an
    // editor buffer before the catalog knows about its path.
    const docs=await Promise.all(files.map(f=>{
      const text=buffers.get(f===current?uri:f.uri);
      return text!==undefined?parse(text):this.read(f).catch(()=>undefined);
    }));
    const candidates=files.flatMap((file,i)=>{
      const doc=docs[i];
      if(!doc)return [];
      const directive=doc.modifiers.find(m=>/^(extend|prepend)$/.test(m.name));
      const target=mapPath(directive?.args??file.rel);
      if(target==="config.ini") {
        for(const k of find(doc,"MissionEditor")?.keys??[])config.set(k.name.toLowerCase(),mapPath(k.value));
        return [];
      }
      return [{file,doc,target,replacement:!doc.modifiers.length&&file.source!=="Vanilla",
        extendsTarget:directive?.name==="extend"&&editableLayer(doc)}];
    });
    const replacements=new Set(candidates.filter(c=>c.replacement).map(c=>c.target));
    const editing=candidates.find(c=>c.file===current);
    const trafficFiles=candidates.filter(c=>c.file===current||
      !(editing?.replacement&&editing.target===c.target)&&(c.file.source!=="Vanilla"||!replacements.has(c.target)));
    result.shipping=shipping(trafficFiles.map(c=>({uri:c.file.uri,target:c.target,doc:c.doc})));
    const defaults=backgroundFiles(config);
    // Only standalone POI editors use editor defaults. An empty mission list means no files.
    const active=background?referenced:defaults;
    const documents=new Map<string,Scenario>();
    const bases=new Map<string,Map<string,ReturnType<typeof pointOfInterest>>>();
    const extended=new Set(candidates.filter(c=>c.extendsTarget).map(c=>c.target));
    const ordered=candidates.slice().sort((a,b)=>Number(a.extendsTarget)-Number(b.extendsTarget));
    for(const {file,doc,target,extendsTarget} of ordered) {
      const vanilla=file.source==="Vanilla";
      const compare=(editing?.extendsTarget||editing?.replacement)&&file!==current&&target===editing.target;
      if(vanilla&&replacements.has(target)&&!compare)continue;
      if(/(?:^|[/_])(?:sea|air)_(?:links|points)\.ini$|patrol_areas\.ini$/i.test(target))continue;
      const kind=active.get(target)??defaults.get(target)??fileKind(target);
      const lower=extendsTarget?bases.get(target):undefined;
      const points=doc.sections.map(s=>pointOfInterest(s,kind,doc.lines,lower?.get(s.name.toLowerCase()))).filter(Boolean);
      const issues=siteIssues(doc);
      if(file!==current&&!points.length&&!issues.length&&!active.has(target)&&!/^campaigns\/(airports|cities|ports|installations|scenery)\.ini$/.test(target))continue;
      const enabled=active.has(target)||!background&&(
        !custom&&target==="campaigns/ports.ini"||!vanilla&&(!custom||!config.size));
      const source=(file===current?owner:sources.find(s=>s?.files.includes(file)))?.name||file.source;
      const layer={uri:file.uri,file:file.rel,target,kind,points,enabled,vanilla,source,extendsTarget,issues};
      if(compare&&!extendsTarget)result.original=layer;
      if(compare&&(editing.replacement||vanilla&&replacements.has(target)))continue;
      if(!extendsTarget&&extended.has(target))bases.set(target,new Map(points.map(point=>[point.name.toLowerCase(),point])));
      result.layers.push(layer);
      documents.set(file.uri,doc);
    }
    const missing=[...active.keys()].filter(t=>!result.layers.some(l=>l.target===t));
    if(!missing.length&&docs.every(Boolean))checkSiteLinks(result.layers,documents);
    if(missing.length)result.warning??="Missing layer: "+missing.join(", ");
    return result;
  }
}
