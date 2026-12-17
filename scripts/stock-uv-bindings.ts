// Resolve vanilla INI overrides with the same inheritance and resource rules as the gallery.
// The baker consumes this in memory. No names or UVs enter texture identity.
import {join, posix} from "node:path";
import {buildCatalog} from "../src/catalog";
import {KitTemplates} from "../src/kit-templates";
import {Materials} from "../src/materials";
import {modelResourcePath} from "../src/model-resource-path";
import {usesAirbaseRadarAtlas} from "../src/kitbash-material-key";
import {paintTexture} from "../src/entity-selection";

const stem=(part:{folder:string;root:string})=>posix.normalize((part.folder+modelResourcePath(part.root).file)
  .replaceAll("\\","/")).toLowerCase().replace(/\.[^/.]+$/,"");
async function bindings(data:string) {
  const catalog=await buildCatalog([{dir:join(data,"StreamingAssets/original"),source:"Vanilla"}]);
  const materials=new Materials(()=>undefined);
  await new KitTemplates(catalog,materials).expand(true,()=>false);
  const bodies=new Map([...catalog.kitParts.values()].filter(p=>p.role==="Body").map(p=>[p.uri,p.material.toLowerCase()]));
  const variants=new Map<string,ReturnType<typeof materials.readIni>>();
  const rows=new Set<string>();
  for (const p of catalog.kitParts.values()) {
    if (usesAirbaseRadarAtlas(p)) continue;
    const roots=p.primary?[stem(p.primary),stem(p)]:[stem(p)];
    const add=(kind:string,path:string)=>rows.add(JSON.stringify([roots,p.mesh,kind,
      path.replaceAll("\\","/").toLowerCase().replace(/\.(png|jpe?g|tga|dds)$/,"")]));
    if (p.diffuse) add("texture",posix.join(p.materialFolder,p.diffuse));
    else if (p.material) add("material",posix.join(p.materialFolder,p.material));
    const rel=p.rel.replace(/\.ini$/i,p.family==="Aircraft"?"_squadrons.ini":"_variants.ini").toLowerCase();
    const file=catalog.paths.get(rel)?.[0]?.file;
    if (!file) continue;
    if (!variants.has(rel)) variants.set(rel,materials.readIni(file));
    const doc=await variants.get(rel);
    if (!doc) continue;
    const general=doc.sections.find(s=>/^general$/i.test(s.name));
    const defaults=doc.sections.find(s=>/^default$/i.test(s.name));
    const hull=!!p.material && p.material.toLowerCase()===bodies.get(p.uri);
    for (const selected of doc.sections) {
      if (!/^(default|variant\d+|squadron\d+)$/i.test(selected.name)) continue;
      const texture=paintTexture({general,defaults,selected},p.section.toLowerCase(),hull);
      if (texture) add("texture",texture);
    }
  }
  process.stdout.write("["+[...rows].join(",")+"]");
}
void bindings(process.argv[2]);
