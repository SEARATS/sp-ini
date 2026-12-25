// Second bake stage. Build portable, display-only lists using the same INI
// transforms as the browser. Nothing from a user's workspace is included.
import {join} from "node:path";
import {readFile,rename,writeFile} from "node:fs/promises";
import {gzipSync,gunzipSync} from "node:zlib";
import {buildCatalog} from "../src/catalog";
import {KitTemplates} from "../src/kit-templates";
import {Materials} from "../src/materials";
import {MeshFiles} from "../src/meshes";
import {StockAssets} from "../src/stock-assets";
import {KitAssets} from "../src/kitbash-assets";
import {trackedAssemblies} from "../src/kitbash-assemblies";
import {baseMesh,meshDetail,meshRole,meshRoles,title,stockCardKey} from "../src/kitbash-results";
import {type StockIndex,type StarterLists} from "../src/stock-index";

async function bake(data:string,stock:StockAssets) {
  stock.directory=data;
  const file=process.argv[3] || "dist/stock-preview-index.json.gz";
  await stock.prepare(true,file);
  const catalog=await buildCatalog([{dir:join(data,"StreamingAssets/original"),source:"Vanilla"}]);
  const materials=new Materials(()=>undefined);
  await new KitTemplates(catalog,materials).expand(true,()=>false);
  const assets=new KitAssets(catalog,new MeshFiles(),materials,stock);
  const parts=[...catalog.kitParts.values()];
  // Bake 2D placeholders from the same stock geometry as the browser.
  const card=async (id:string,assembly=false)=>
    (await assets.get({id,kind:assembly?"subassemblyGeometryThumbnail":"thumbnail"})).cardBlur ?? null;
  const lists:StarterLists={hulls:[],aircraft:[],ground:[],statics:[],munitions:[],parts:[],assemblies:[]};
  const dictionaries={Vessels:"vessel_names",Aircraft:"aircraft_names",Ammunition:"ammunition_names","Land units":"land_units_names"};
  const seen=new Set<string>();
  let processed=0;
  for (const part of parts) {
    if (++processed%2000===0) console.log(processed,"of",parts.length,"catalog entries");
    if (part.role==="Body") {
      const tab=part.family==="Vessels" ? "hulls" : part.family==="Aircraft" ? "aircraft" :
        part.family==="Ammunition" ? "munitions" : part.family==="Land units" ? (part.groundVehicle?"ground":"statics") : undefined;
      if (!tab) continue;
      const names=catalog.cardDictionaries.get("language_en/"+dictionaries[part.family])?.get(part.donor.toLowerCase());
      const label=names?.get("default")?.split(",")[0] || part.donor;
      const caption=names?.get("type")?.split(",").at(-1)?.trim() || part.donor;
      lists[tab].push([label,caption,await card(part.id),stockCardKey(part)]);
    } else if (meshDetail(part.mesh)===baseMesh && meshRole(part)===meshRoles[0]) {
      const key=stockCardKey(part);
      if (seen.has(key)) continue;
      seen.add(key);
      lists.parts.push([title(part),part.donor,await card(part.id),key]);
    }
  }
  for (const group of trackedAssemblies(parts)) {
    const first=group.members[0].part;
    lists.assemblies.push([group.name,first.donor,await card(first.id,true),stockCardKey(first,true)]);
  }
  const compare=new Intl.Collator("en",{numeric:true}).compare;
  for (const [tab,rows] of Object.entries(lists)) {
    rows.sort((a,b)=>compare(a[0],b[0]) || compare(a[1],b[1]));
    console.log(tab,rows.filter(row=>row[2]).length,"previews for",rows.length,"cards");
  }
  const index:StockIndex=JSON.parse(gunzipSync(await readFile(file)).toString());
  index.gallery=lists;
  await writeFile(file+".tmp",gzipSync(JSON.stringify(index)));
  await rename(file+".tmp",file);
}
const stock=new StockAssets();
void bake(process.argv[2],stock).finally(()=>stock.close());
