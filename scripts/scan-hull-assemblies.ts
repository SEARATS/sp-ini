/** Run with tsx scripts/scan-hull-assemblies.ts GAME_DATA after rebuilding the stock reader. */
import {writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {buildCatalog} from "../src/catalog";
import {entityDocument} from "../src/entity-selection";
import {assemblyGeometryGroups,assemblyResourceKey,trackedAssemblies} from "../src/kitbash-assemblies";
import {assemblyBoundsKey,KitAssets} from "../src/kitbash-assets";
import {donorMeshes} from "../src/kitbash-library";
import {Materials} from "../src/materials";
import {MeshFiles} from "../src/meshes";
import {StockAssets} from "../src/stock-assets";

async function scan() {
  if (!process.argv[2]) throw Error("Provide the Sea Power_Data directory");
  const stock=new StockAssets(),materials=new Materials(()=>undefined);
  stock.directory=resolve(process.argv[2]);
  try {
    const catalog=await buildCatalog([{dir:join(stock.directory,"StreamingAssets/original"),source:"Vanilla"}]);
    for (const file of catalog.kitTemplates) {
      if (!/^vessels\//i.test(file.rel)) continue;
      const source=await materials.readIni(file);
      const doc=await entityDocument(source.lines.join("\n"),file.uri,catalog,materials);
      for (const part of donorMeshes(file,doc)) catalog.kitParts.set(part.id,part);
    }
    const assets=new KitAssets(catalog,new MeshFiles(),materials,stock);
    const {metrics}=await assets.modelInventory(false);
    for (const [id,data] of Object.entries(metrics)) Object.assign(catalog.kitParts.get(id),data);
    const parts=[...catalog.kitParts.values()];
    const hulls=parts.filter(p=>p.family==="Vessels" && p.role==="Body");
    const groups=assemblyGeometryGroups(parts);
    const stacks=new Map<string,Set<string>>();
    const bounds=new Map<string,[string,number[]]>();
    for (const {members,stack} of groups) {
      if (members.some(({part})=>!part.profile)) throw Error("Missing geometry for "+members[0].part.mesh);
      if (!stacks.has(stack)) stacks.set(stack,new Set());
      stacks.get(stack).add(assemblyResourceKey(members));
      const parts=members.map(m=>m.part);
      const key=assemblyBoundsKey(parts,false);
      if (!bounds.has(key)) {
        const {dimensions,error}=await assets.get({kind:"assemblyBounds",id:members[0].part.id});
        if (!dimensions) console.warn(members[0].part.mesh+": "+error);
        else bounds.set(key,[assemblyBoundsKey(parts),dimensions.map(d=>Number(d.toPrecision(8)))]);
      }
    }
    const rows=[...stacks.values()].filter(keys=>keys.size>1).map(keys=>[...keys].sort()).sort((a,b)=>a[0].localeCompare(b[0],"en"));
    if (!rows.length) throw Error("No stock assembly matches found");
    await writeFile("src/kitbash-assembly-stacks.json",JSON.stringify(rows)+"\n");
    await writeFile("src/kitbash-assembly-bounds.json",JSON.stringify(Object.fromEntries([...bounds].sort()))+"\n");
    const covered=new Set(groups.filter(g=>g.members[0].part.assembly).map(g=>g.members[0].part.uri));
    console.log({hulls:hulls.length,covered:covered.size,instances:groups.length,geometryGroups:stacks.size,
      cards:new Set(trackedAssemblies(parts).map(g=>g.stack)).size});
  } finally {stock.close();}
}
scan().catch(error=>{console.error(error);process.exitCode=1;});
