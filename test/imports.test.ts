import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
import {analysisIndexes,analyze,checkIni} from "../src/analysis";
import {roots,analysisScope,type SearchOptions} from "../src/roots";
import {documentLinks} from "../src/features";
import {parse} from "../src/ini";
import {MeshFiles} from "../src/meshes";
import {defaultMissingEntries} from "../src/missing-entries";
import {importData,importUsage} from "../src/import-usage";
import {Materials} from "../src/materials";
import {referenceGlob,referenceOrigin,isReferenceLocked} from "../src/previews";

test("a donor can be searched in the workspace without satisfying mesh, unit or material diagnostics",async t=>{
  const dir=await fs.mkdtemp(path.join(tmpdir(),"sp-imports-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const project=path.join(dir,"Project"), donor=path.join(dir,"Shared ships");
  async function write(root:string,rel:string,body:string) {
    const file=path.join(root,rel);
    await fs.mkdir(path.dirname(file),{recursive:true});
    await fs.writeFile(file,body);
    return pathToFileURL(file).href;
  }
  const text="[Models]\nResourcesRoot=shared.obj\nResourcesMesh=Mast\nMaterial=donor_mat.ini\n[Taskforce1Vessel1]\nType=donor";
  const uri=await write(project,"ship.ini",text), doc=parse(text);
  await write(donor,"Assets/Resources/shared.obj","o Mast\nv 0 0 0\nv 0 1 0\nv 1 0 0\nf 1 2 3");
  const mat=await write(donor,"Assets/StreamingAssets/donor_mat.ini","[Textures]");
  await write(donor,"Assets/StreamingAssets/vessels/donor.ini","[General]\nUnitType=Vessel\nLength=2\nLength=3");
  for (const [off,added] of [[false,false],[true,false],[true,true],[false,true]]) {
    const opts:SearchOptions={imports:{projects:[donor],excludeFromAnalysis:off?[donor]:[]},
      search:{userMods:false,installedMods:false,workshop:false,game:false}};
    const dirs=added?[project,donor]:[project];
    const content=await roots(opts,dirs.map(d=>({uri:pathToFileURL(d).href})));
    const index=await analysisIndexes(content,opts,project);
    const meshes=new MeshFiles();
    assert.equal((await meshes.resolve(doc,uri,doc.entries[1],index.full))[0]?.name,"Mast");
    assert.ok(documentLinks(doc,uri,index.full).some(link=>link.target===mat));
    const issues=await checkIni(doc,uri,index,defaultMissingEntries,meshes);
    const used=await importUsage(project,[donor],index.checked,new Materials(()=>undefined),meshes,[],()=>false);
    assert.equal(used[donor]?.direct ?? 0,off?0:4);
    assert.deepEqual(issues.filter(d=>["missing-reference","unknown-unit"].includes(d.code)).map(d=>d.range.start.line).sort(),off?[1,2,3,5]:[]);
    const reports=new Map();
    await analyze(dirs,opts,(file,issues)=>reports.set(pathToFileURL(file).href,issues),()=>false,index);
    assert.deepEqual(reports.get(uri) ?? [],issues);
    assert.equal([...reports.keys()].some(key=>key.endsWith("/vessels/donor.ini")),added && !off);
  }
});

test("usage distinguishes indirect and ambiguous donors and follows unsaved references",async t=>{
  const tmp=await fs.mkdtemp(path.join(tmpdir(),"sp-import-usage-"));
  t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
  const [main,a,b,c]=["Main","A","B","C"].map(d=>path.join(tmp,d));
  for (const dir of [main,a,b,c]) await fs.mkdir(dir);
  await fs.writeFile(path.join(main,"ship.ini"),"[Models]");
  await fs.writeFile(path.join(a,"paint.ini"),"[Textures]\n_MainTex=surface.png\n[Other]\nMaterial=secondary.ini");
  await fs.writeFile(path.join(a,"secondary.ini"),"[Other]\nMaterial=paint.ini");
  for (const dir of [b,c]) await fs.writeFile(path.join(dir,"duplicate.png"),"");
  await fs.writeFile(path.join(b,"surface.png"),"");
  const index=await analysisIndexes([main,a,b,c].map(dir=>({dir,source:"Workspace"})),{},main);
  const uri=pathToFileURL(path.join(main,"ship.ini")).href;
  const live=parse("[Models]\nResourcesMaterial=paint.ini\n[Textures]\n_MainTex=duplicate.png");
  const results=await importUsage(main,[a,b,c],index.checked,new Materials(u=>u===uri && live || undefined),new MeshFiles(),[uri],()=>false);
  assert.equal(results[a].direct,1);
  assert.equal(results[b].indirect,1);
  assert.equal(results[b].ambiguous,1);
  assert.equal(results[c].ambiguous,1);
  assert.equal(results[c].direct,0);
  const first={uri,label:"ship.ini",line:1};
  assert.deepEqual(results[a].examples,[{kind:"direct",steps:[first],value:"paint.ini"}]);
  assert.deepEqual(results[b].examples.find(e=>e.kind==="indirect"),{
    kind:"indirect",steps:[first,{uri:pathToFileURL(path.join(a,"paint.ini")).href,label:path.join("A","paint.ini"),line:1}],
    value:"surface.png"
  });
  assert.deepEqual(results[c].examples,[{kind:"ambiguous",steps:[{...first,line:3}],value:"duplicate.png"}]);
});

test("disabling an imported parent preserves the active project and explicitly enabled nested donors",()=>{
  const parent=path.resolve("Donors"),project=path.join(parent,"My mod"), nested=path.join(parent,"Shared");
  const scope=analysisScope({imports:{projects:[parent,nested],excludeFromAnalysis:[parent]}},project);
  assert.ok(scope.excludes(path.join(parent,"Assets","a.obj")));
  assert.equal(scope.excludes(path.join(project,"a.ini")),false);
  assert.equal(scope.excludes(path.join(nested,"a.ini")),false);
  assert.equal(scope.excludes(parent+"2"),false);
});

test("game and Workshop protection follows physical folders and permits a single donor override",()=>{
  const steam=path.resolve("steamapps"),custom=path.resolve("alternate Workshop location");
  const workshop=path.join(steam,"workshop","content","1286220"),ship=path.join(workshop,"123"),other=path.join(workshop,"1234");
  const game=path.join(steam,"common","Sea Power","Sea Power_Data","StreamingAssets","original");
  const exceptions={[referenceGlob(ship)]:true};
  for (const root of [ship,other,game,path.join(custom,"251")]) {
    const file=path.join(root,"Models","Hull.obj");
    assert.equal(referenceOrigin(file,[custom]).dir,root);
    assert.equal(isReferenceLocked(file,[custom]),true);
    assert.equal(isReferenceLocked(file,[custom],exceptions),root!==ship);
  }
  assert.equal(isReferenceLocked(path.join(game,"..","MyMod","Hull.obj"),[custom]),false);
});

test("import inventory distinguishes metadata-only packs, supported DLLs and unused assets",async t=>{
  const tmp=await fs.mkdtemp(path.join(tmpdir(),"sp-import-data-"));
  t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
  const [project,empty,plugin,art]=["My mod","Utilities","Plugin","Paint"].map(d=>path.join(tmp,d));
  for (const dir of [project,empty,plugin,path.join(art,"textures")]) await fs.mkdir(dir,{recursive:true});
  for (const file of ["_info.ini","readme.txt","enabled.txt","thumbnail.jpg","empty.ini","other.dll"])
    await fs.writeFile(path.join(empty,file),file==="_info.ini" ? "[Mod]\nName=Utilities" : "");
  await fs.writeFile(path.join(plugin,"DeckTweaks.dll"),"");
  await fs.writeFile(path.join(art,"textures","preview.png"),"");
  const dirs=[project,empty,art,plugin];
  const index=await analysisIndexes(dirs.map(dir=>({dir,source:"Workspace"})),{imports:{excludeFromAnalysis:[art]}},project);
  assert.deepEqual(new Set(importData(project,dirs.slice(1),index.full)),new Set([art,plugin]));
});

test("only project indexes the primary folder and restores other sources when turned off",async t=>{
  const temp=await fs.mkdtemp(path.join(tmpdir(),"sp-only-project-"));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const [project,donor,shared,game]=["Project","Donor","Shared data","Game"].map(n=>path.join(temp,n));
  const nested=path.join(project,"nested"),workshop=path.join(temp,"Workshop","123");
  const stock=path.join(game,"Sea Power_Data","StreamingAssets","original");
  const resource=path.join(project,"Assets","Resources");
  const dirs=[project,nested,resource,donor,shared,stock,workshop];
  for (const dir of dirs) {
    await fs.mkdir(dir,{recursive:true});
    await fs.writeFile(path.join(dir,"example.ini"),"[Section]\nTest=1\nTest=2");
  }
  const folders=[project,nested,donor], uris=folders.map(dir=>({uri:pathToFileURL(dir).href}));
  const opts:SearchOptions={imports:{projects:[nested,donor],excludeFromAnalysis:[donor]},gameDirectory:game,
    searchPaths:{dataSubdirectory:shared},workshopDirectories:[path.dirname(workshop)],search:{userMods:false}};
  for (const onlyProject of [false,true,false]) {
    opts.imports.onlyProject=onlyProject;
    // Index fixture sources only, even when the machine also has Steam Workshop mods.
    const content=(await roots(opts,uris)).filter(root=>root.dir.startsWith(temp+path.sep));
    const index=await analysisIndexes(content,opts,project,folders);
    const files=[...index.full.filesByUri.values()].map(f=>f.full);
    for (const dir of dirs) assert.equal(files.includes(path.join(dir,"example.ini")),!onlyProject || dir===project || dir===resource,dir);
    assert.equal(index.excludes(path.join(donor,"example.ini")),true);
    if (onlyProject) {
      const reported:string[]=[];
      await analyze(folders,opts,file=>reported.push(file),()=>false,index);
      assert.deepEqual(reported.sort(),[project,resource].map(d=>path.join(d,"example.ini")).sort());
    }
  }
});

test("batch analysis shares a resolver only within one run",async t=>{
  const dir=await fs.mkdtemp(path.join(tmpdir(),"sp-batch-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  await fs.writeFile(path.join(dir,"base.ini"),"[General]\nName=Shared");
  for (const name of ["a","b"]) await fs.writeFile(path.join(dir,name+".ini"),"#!copy base.ini\n[Example]\nViewArcs=0,90");
  const index=await analysisIndexes([{dir,source:"Workspace"}],{},dir);
  const readers=new Set<Materials>();
  const read=Materials.prototype.readIni;
  t.mock.method(Materials.prototype,"readIni",function(file){
    readers.add(this);
    return read.call(this,file);
  });
  const run=()=>analyze([dir],{},()=>{},()=>false,index);
  await run();
  assert.equal(readers.size,1);
  await fs.writeFile(path.join(dir,"base.ini"),"[General]\nName=Changed");
  await run();
  assert.equal(readers.size,2);
});
