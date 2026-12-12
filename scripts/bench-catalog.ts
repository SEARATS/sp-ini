import {CatalogCache} from "../src/catalog-cache";
// pnpm exec tsx scripts/bench-catalog.ts [INIs per source] [runs]
// Timings cover the server's catalog and preview work, excluding VS Code IPC and GPU display.
import {mkdir,mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PNG} from "pngjs";
import {buildCatalog} from "../src/catalog";
import {KitAssets} from "../src/kitbash-assets";
import {MeshFiles} from "../src/meshes";
import {Materials} from "../src/materials";
import {StockAssets} from "../src/stock-assets";
import {entityAssets} from "../src/entity-assets";
import {entityResourceSources} from "../src/entity-resources";
import {parse} from "../src/ini";

const count=Number(process.argv[2]??500),runs=Number(process.argv[3]??3);
const elapsed=(start:number)=>Math.round(performance.now()-start);
const ini=(i:number)=>"[General]\nUnitType=Vessel\n[Models]\nResourcesRoot=demo.obj\nResourcesMesh=Hull"+i+"\nResourcesMaterial=paint.ini\n";
async function scenario(modded:boolean) {
  const dir=await mkdtemp(join(tmpdir(),"sp-benchmark-")),stock=new StockAssets();
  try {
    const roots=(modded?["Mod","Vanilla"]:["Vanilla"]).map(source=>({dir:join(dir,source),source}));
    const png=new PNG({width:2,height:2});
    png.data.fill(255);
    for (const root of roots) {
      await mkdir(join(root.dir,"vessels"),{recursive:true});
      await writeFile(join(root.dir,"paint.ini"),"[Textures]\n_MainTex=paint.png");
      await writeFile(join(root.dir,"paint.png"),PNG.sync.write(png));
      await writeFile(join(root.dir,"demo.obj"),"v 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\n"+
        Array.from({length:24},(_,i)=>"o Hull"+i+"\nf 1/1 2/2 3/3\n").join(""));
      for (let i=0;i<count;i++) await writeFile(join(root.dir,"vessels",i+".ini"),ini(i%24));
    }
    let cache=new CatalogCache(dir);
    for (const phase of ["cold","warm","edit"]) {
      if (phase==="edit") await writeFile(join(roots[0].dir,"vessels","0.ini"),ini(0)+"; changed\n");
      if (phase==="warm") cache=new CatalogCache(dir);
      if (phase==="edit") cache.useChanges(new Set([join(roots[0].dir,"vessels","0.ini")]));
      const start=performance.now();
      const catalog=await buildCatalog(roots,undefined,undefined,cache);
      const catalogMs=elapsed(start);
      const saveStart=performance.now();
      await cache.save();
      const saveMs=elapsed(saveStart);
      const meshes=new MeshFiles(), materials=new Materials(()=>undefined);
      const assets=new KitAssets(catalog,meshes,materials,stock);
      const page=[...new Map([...catalog.kitParts.values()].map(p=>[p.mesh,p])).values()];
      if (page.length!==24) throw Error("Expected 24 distinct meshes");
      const begin=performance.now();
      let firstMs:number;
      for (const kind of ["thumbnail","texturedThumbnail"] as const) for (const part of page) {
        const result=await assets.get({kind,id:part.id});
        if (!result.image) throw Error(part.mesh+" "+kind+" "+result.error);
        firstMs??=elapsed(begin);
      }
      const pageMs=elapsed(begin), entityStart=performance.now();
      const doc=parse(ini(0)),uri=page.find(p=>p.mesh==="Hull0").uri;
      const sources=await entityResourceSources(doc,uri,catalog);
      const scene=await entityAssets(doc,uri,catalog,meshes,materials,stock,{},sources,new AbortController().signal);
      if (!scene.geometry.length || !scene.textures.length) throw Error("Incomplete entity fixture");
      console.log(JSON.stringify({modded,phase,hits:cache.hits,misses:cache.misses,files:(count+1)*roots.length,catalogMs,saveMs,firstMs,pageMs,entityMs:elapsed(entityStart)}));
    }
  } finally {stock.close();await rm(dir,{recursive:true,force:true});}
}
async function main() {
  if (!Number.isSafeInteger(count)||count<24||!Number.isSafeInteger(runs)||runs<1) throw Error("Use at least 24 files and one run.");
  for (let i=0;i<runs;i++) for (const modded of [false,true]) await scenario(modded);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
