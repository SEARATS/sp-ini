import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { buildCatalog } from "../src/catalog";
import { containingGame, orderedSources, roots, type SearchOptions } from "../src/roots";
import { parse } from "../src/ini";
import { Materials } from "../src/materials";
import { MeshFiles } from "../src/meshes";
import { reference, referenceContext } from "../src/references";
import {documentLinks} from "../src/features";

test("Workshop source labels use the mod title and preserve distinct item IDs",async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"sp-workshop-names-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  for (const id of ["10","11","12"]) await fs.mkdir(path.join(dir,id));
  await fs.writeFile(path.join(dir,"10","_info.ini"),"\uFEFF[Language_de]\nName=Deutscher Titel\n[Language_en]\nName=Fleet #1");
  await fs.writeFile(path.join(dir,"11","_info.ini"),"[Workshop]\nName=Wrong section\n[Language_fr]\nName=Fleet #1");
  const found=await roots({workshopDirectories:[dir],search:{game:false,installedMods:false,userMods:false}});
  assert.deepEqual(found.filter(root=>path.dirname(root.dir)===dir).map(root=>root.source).sort(),
    ["Workshop 12","Workshop Fleet #1 (10)","Workshop Fleet #1 (11)"]);
});

test("section headers accept vanilla's unmarked trailing notes",()=>{
  const doc=parse("[MK-23_TAS] NOTE: stock definition\nKind=Radar\n[Other] # note about [MK-23_TAS]\n[Unclosed");
  assert.deepEqual(doc.sections.map(s=>[s.name,s.comment,s.keys.length]),[
    ["MK-23_TAS","NOTE: stock definition",1],["Other","note about [MK-23_TAS]",0]]);
  assert.deepEqual(doc.issues.map(i=>i.line),[3]);
});

test("variant textures use their slot folder and DefaultView links to the same file as Views",async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"sp-variant-links-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const number="ships/materials/hullnumbers/usn_cg-52.png",view="optical_views/binocular_7x50.ini";
  for (const file of [number,view]) {
    await fs.mkdir(path.dirname(path.join(dir,file)),{recursive:true});
    await fs.writeFile(path.join(dir,file),"");
  }
  const catalog=await buildCatalog([{dir,source:"Workspace"}]),uri=pathToFileURL(path.join(dir,"vessels/test.ini")).href;
  const doc=parse("[Default]\nResourcesHullnumberFolder=ships/materials/hullnumbers/\n[Variant1]\nHullnumberTexture=usn_cg-52.png\n[Variant2]\nHullnumberTexture=usn_cg-52\n[OpticalView]\nViews=binocular_7x50,\nDefaultView=binocular_7x50");
  const links=documentLinks(doc,uri,catalog);
  assert.deepEqual(links.map(l=>l.target),[number,number,view,view].map(file=>pathToFileURL(path.join(dir,file)).href));
});

test("loose mod INIs and workspace folders discover their enclosing game install", async t => {
  const game = await fs.mkdtemp(path.join(os.tmpdir(),"sp-install-"));
  t.after(()=>fs.rm(game,{recursive:true,force:true}));
  const assets = path.join(game,"Sea Power_Data","StreamingAssets"), mod = path.join(assets,"Example");
  await fs.mkdir(path.join(assets,"original"),{recursive:true});
  await fs.mkdir(mod);
  const uri = pathToFileURL(path.join(mod,"vessels","ship.ini")).href;
  assert.equal(containingGame(uri),game);
  assert.equal(containingGame(pathToFileURL(path.join(game,"Assets","StreamingAssets","ship.ini")).href),undefined);
  assert.equal(containingGame("untitled:ship.ini"),undefined);
  const inGame = (items: Awaited<ReturnType<typeof roots>>) => items.filter(r=>r.dir.startsWith(assets+path.sep));
  for (const items of [await roots({},[],[game]),await roots({},[{uri:pathToFileURL(mod).href}])])
    assert.deepEqual(inGame(items).filter(r=>r.origin==="game" || r.origin==="installedMods").map(r=>r.source),["Installed mod Example","Vanilla"]);
  const alias=process.platform==="win32" ? game.toUpperCase() : path.join(game,".")+path.sep;
  const same=(await roots({search:{workshop:false,userMods:false}},[],[game,alias]))
    .filter(r=>path.relative(r.dir,path.join(assets,"original"))==="");
  assert.equal(same.length,1);
  const units=path.join(same[0].dir,"vessels");
  await fs.mkdir(units);
  await fs.writeFile(path.join(units,"demo.ini"),"[General]\nUnitType=Vessel");
  const catalog=await buildCatalog([...same,{dir:path.join(alias,"Sea Power_Data","StreamingAssets","original"),source:"Workspace"}]);
  const sample=parse("[Mission]\n[Taskforce1Vessel1]\nType=demo");
  assert.equal(catalog.units.get("demo")?.length,1);
  assert.equal(documentLinks(sample,"untitled:example",catalog).length,1);
  assert.deepEqual(inGame(await roots({gameDirectory:path.join(game,"different")},[],[game])),[]);
  assert.deepEqual(inGame(await roots({search:{game:false,installedMods:false}},[],[game])),[]);
});

test("Data and Resources use independent paths and switches, including in multi-root workspaces", async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),"sp-search-"));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  async function write(rel: string, text = "") {
    const full = path.join(temp,rel);
    await fs.mkdir(path.dirname(full),{recursive:true});
    await fs.writeFile(full,text);
  }
  const folders = ["one","two"].map(name=>({uri:pathToFileURL(path.join(temp,name)).href}));
  const index = async (opts: SearchOptions = {}) => buildCatalog(await roots({...opts,search:{
    game:false,workshop:false,installedMods:false,userMods:false,localMods:false,...opts.search
  }},folders));
  const unit = "[General]\nUnitType=Vessel";
  await write("one/Assets/StreamingAssets/original/vessels/base.ini",unit);
  await write("one/Assets/StreamingAssets/patch/vessels/base.ini",unit);
  await write("two/Assets/StreamingAssets/vessels/second.ini",unit);
  await write("one/vessels/work.ini",unit);
  await write("one/Assets/Resources/ships/test/test.obj","o part\nv 1 2 3");
  await write("two/Assets/Resources/ships/materials/grey.mat");
  await write("two/Assets/Resources/ships/paint.png");
  await write("two/Assets/Resources/ships/paint.png.meta","guid: aabbcc");
  await write("custom/assets/ships/materials/grey.mat");
  await write("custom/data/vessels/custom.ini",unit);
  const doc = parse("[Models]\nResourcesFolder=ships/test/\nResourcesRoot=test\n[Part]\nMesh=part\nResourcesMaterialFolder=ships/materials/\nMaterial=grey");
  const uri = folders[0].uri+"/vessels/work.ini";
  const materials = new Materials(()=>undefined);
  const material = catalog=>materials.materialFile(doc.entries.at(-1),doc,uri,catalog);
  const catalog = await index();
  assert.deepEqual(catalog.paths.get("vessels/base.ini").map(r=>path.basename(path.dirname(path.dirname(r.file.full)))),["patch","original"]);
  assert.equal(catalog.units.get("second")[0].file.source,"Data");
  assert.equal(catalog.units.get("work")[0].file.source,"Workspace");
  assert.equal(material(catalog).rel,"ships/materials/grey.mat");
  assert.equal(catalog.textureByGuid("aabbcc").rel,"ships/paint.png");
  assert.equal((await new MeshFiles().resolve(doc,uri,doc.entries[2],catalog))[0].file.source,"Resources");
  assert.equal(reference(doc.entries[1],"test",referenceContext(doc,uri,catalog)).refs[0].file.rel,"ships/test/test.obj");
  const noData = await index({search:{data:false}});
  assert.equal(noData.units.has("base"),false);
  assert.equal(material(noData).source,"Resources");
  const noResources = await index({search:{resources:false}});
  assert.equal(noResources.units.has("base"),true);
  assert.equal(material(noResources),undefined);
  assert.equal(noResources.assets.has("assets/resources/ships/test/test.obj"),false);
  const custom = await index({searchPaths:{directory:path.join(temp,"custom"),dataSubdirectory:"data",resourcesSubdirectory:"assets"},search:{projectRoot:false,mirror:false}});
  assert.deepEqual([...custom.units.keys()],["custom"]);
  assert.equal(material(custom).full,path.join(temp,"custom/assets/ships/materials/grey.mat"));
});

test("source order preserves unchecked positions and uses the first matching packed or loose asset", async () => {
  assert.deepEqual(orderedSources(["game","workshop","game","obsolete"]),[
    "game","workshop","projectRoot","data","resources","mirror","localMods","installedMods","userMods"
  ]);
  const catalog = await buildCatalog([]);
  const loose = {source:"Resources"};
  catalog.sourceRanks.set("Resources",2);
  catalog.sourceRanks.set("Vanilla",1);
  assert.equal(await catalog.withPacked(loose,async()=>"loose",async()=>"stock"),"stock");
  assert.equal(await catalog.withPacked(loose,async()=>"loose",async()=>undefined),"loose");
  catalog.sourceRanks.set("Resources",0);
  assert.equal(await catalog.withPacked(loose,async()=>"loose",async()=>"stock"),"loose");
});

test("material folder completion uses existing Resources directories or content-relative mod paths", async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),"sp-material-folders-"));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const resources = {dir:path.join(temp,"CustomResources"),source:"Resources"};
  const workspace = {dir:path.join(temp,"workspace"),source:"Workspace"};
  const mod = path.join(workspace.dir,"nested-mod");
  await fs.mkdir(path.join(mod,"ships","Loose Paint"),{recursive:true});
  await fs.writeFile(path.join(mod,"_info.ini"),"[General]");
  await fs.writeFile(path.join(mod,"ship.ini"),"[Part]\nResourcesMaterialFolder=ships/packed/");
  const complete = (catalog, text: string, at=text.length) => catalog.materialFolders.complete(parse(text).entries[0],at);
  const key = "ResourcesMaterialFolder=";
  const missing = await buildCatalog([resources,workspace]);
  assert.deepEqual(complete(missing,key+"ships/").map(i=>i.label).sort(),["ships/Loose Paint/","ships/packed/"]);
  await fs.mkdir(resources.dir);
  assert.deepEqual(complete(await buildCatalog([resources,workspace]),key),[]);
  await fs.mkdir(path.join(resources.dir,"Ships","Materials","Grey"),{recursive:true});
  const catalog = await buildCatalog([workspace,resources]);
  assert.deepEqual(complete(catalog,key).map(i=>i.label),["Ships/"]);
  const text = key+"  ships\\maTT/Grey/  // keep";
  const [item] = complete(catalog,text,text.indexOf("TT"));
  assert.equal(item.label,"Ships/Materials/");
  assert.deepEqual(item.textEdit,{range:{start:{line:0,character:key.length+2},end:{line:0,character:text.indexOf("Grey")}},newText:"Ships/Materials/"});
  assert.deepEqual(complete(catalog,text),[]);
  assert.deepEqual(complete(catalog,key+"ships/Loose"),[]);
  assert.deepEqual(complete(await buildCatalog([workspace]),key+"ships/lo").map(i=>i.label),["ships/Loose Paint/"]);
});
