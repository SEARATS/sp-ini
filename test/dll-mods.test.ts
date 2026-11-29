import assert from "node:assert/strict";
import {test} from "node:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {buildCatalog,type Catalog} from "../src/catalog";
import {completions,diagnostics,inspect} from "../src/features";
import {parse} from "../src/ini";
import {propertyDetails} from "../src/ini-hover";
import {dllProfiles} from "../src/dll-mods";
import {roots} from "../src/roots";

const vessel="file:///sample/vessels/test.ini";
function labels(catalog:Catalog,uri:string,text:string) {
  const doc=parse(text),line=doc.lines.length-1,pos={line,character:doc.lines[line].length};
  const result=completions(inspect(doc,uri,pos,catalog),pos);
  return (Array.isArray(result) ? result : result.items).map(i=>i.label);
}

test("local and Workshop DLL detection, manual settings, and removal apply to completions and diagnostics",async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"sp-dll-mods-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const workshop=path.join(dir,"workshop"),pack=path.join(workshop,"3784474738"),local=path.join(dir,"local");
  await Promise.all([fs.mkdir(pack,{recursive:true}),fs.mkdir(local)]);
  await fs.writeFile(path.join(local,"aMPHibS.DLL"),"");
  await fs.writeFile(path.join(pack,"ACPackSettings.dll"),"");
  const search={game:false,userMods:false,installedMods:false};
  const content=(await roots({search,localModDirectories:[local],workshopDirectories:[workshop]})).filter(r=>r.dir.startsWith(dir+path.sep));
  const uri="file:///sample/land_units/vehicle.ini",doc=parse("[Amphibs]\nWeaponsAfloat=maybe");
  const auto=await buildCatalog(content);
  assert.ok(labels(auto,uri,"[Amphibs]\nWea").includes("WeaponsAfloat"));
  assert.ok(labels(auto,vessel,"[WellDeck]\nFlood").includes("FloodAnimation"));
  assert.deepEqual(labels(auto,vessel,"[Radar]\nMesh=r\nIsStabilized="),["FlightOps","SystemActive"]);
  assert.ok(diagnostics(doc,auto,uri).some(d=>d.code==="invalid-value"));
  assert.match((await propertyDetails(doc,uri,doc.entries[0],auto)).contents.value,/Provided by Amphibs/);
  assert.ok(!labels(auto,vessel,"[AI]\nIsStab").includes("IsStabilized"));
  const forced=await buildCatalog(content,{amphibs:"off",unrep:"on"});
  assert.ok(!labels(forced,uri,"[Amphibs]\nWea").includes("WeaponsAfloat"));
  assert.ok(!diagnostics(doc,forced,uri).some(d=>d.code==="invalid-value"));
  assert.ok(labels(forced,vessel,"[UNREP]\nAviation").includes("AviationFuelKg"));
  await fs.rename(path.join(pack,"ACPackSettings.dll"),path.join(pack,"ACPackSettings.dll.disabled"));
  assert.ok(!labels(await buildCatalog(content),vessel,"[WellDeck]\nFlood").includes("FloodAnimation"));
});

test("mod-only config formats and repeatable metadata use their own readers",async()=>{
  const catalog=await buildCatalog([],{keel:"on",deckpark:"on",boatOps:"on"});
  const deck="file:///test/deckpark.ini";
  assert.ok(labels(catalog,deck,"[my_ship]\n1=1,2,3,4\n").includes("2"));
  assert.ok(diagnostics(parse("[my_ship]\n1=1,2,3"),catalog,deck).some(d=>d.code==="invalid-value"));
  assert.ok(labels(catalog,"file:///test/boat-ops.ini","[my_ship]\nCre").includes("Crews"));
  const metadata=parse("[Keel]\nRequires=123,Foo\nRequires=456,Bar");
  assert.ok(!diagnostics(metadata,catalog,"file:///test/_info.ini").some(d=>d.code==="conflicting-duplicate-key"));
  const settings=JSON.parse(await fs.readFile(path.resolve("package.json"),"utf8")).contributes.configuration.properties;
  for (const key of Object.keys(dllProfiles)) assert.equal(settings["seapowerIni.dllMods."+key].default,"auto");
});
