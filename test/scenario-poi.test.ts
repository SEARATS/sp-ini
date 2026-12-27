import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {ScenarioMaps} from "../src/scenario-maps";
import {backgroundSettings,editPois,isPoiFile,pointOfInterest} from "../src/scenario-poi";

test("map selection isolates replacements, extends vanilla and respects scenario background counts",async t=>{
  const base=await mkdtemp(join(tmpdir(),"sp-map-"));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const uri=(file:string)=>pathToFileURL(file).href;
  const earth=join(base,"earth"),mod=join(base,"ports"),custom=join(base,"world");
  await mkdir(join(custom,"elevation"),{recursive:true});
  const index=new Catalog(),docs=new Map<string,ReturnType<typeof parse>>();
  function add(dir:string,rel:string,text:string) {
    const full=join(dir,rel);
    const file={full,rel,uri:uri(full),source:dir===earth?"Vanilla":"Workspace"};
    const doc=parse(text);
    docs.set(file.uri,doc);index.add(file,doc);
    return file.uri;
  }
  add(earth,"config.ini","[MissionEditor]\nNumberOfBackgroundAirportFiles=1\nBackgroundAirportFile1_Path=\\campaigns\\airports.ini");
  add(earth,"campaigns/airports.ini","[ABC]\n;Airport name\nLocation=50,2");
  add(earth,"campaigns/ports.ini","[Old port]\nLocation=4,2");
  const extension=add(mod,"campaigns/new.ini","#!extend campaigns/airports.ini\n[More]\nLocation=30,40");
  add(mod,"campaigns/ports.ini","[Updated]\nLocation=5,2");
  add(custom,"_info.ini","[Replaces]\nTerrainData=elevation");
  add(custom,"editor.ini","#!extend config.ini\n[MissionEditor]\nNumberOfBackgroundCityFiles=1\nBackgroundCityFile1_Path=\\campaigns\\_South.ini");
  add(custom,"campaigns/_South.ini","[Bay]\nShowAs=Port,Airport\nLocation=10,11,0");
  const maps=new ScenarioMaps([{dir:earth,source:"Vanilla"}],index.mapFiles,async f=>docs.get(f.uri));
  const data=await maps.map(extension);
  assert.equal(data.terrain,uri(earth));
  assert.deepEqual(data.layers.flatMap(l=>l.points.map(p=>p.title)),["Airport name","More","Updated"]);
  const buffers=new Map([[extension,"#!extend campaigns/airports.ini\n[More]\nLocation=33,40"]]);
  const changed=await maps.map(extension,undefined,undefined,backgroundSettings("[BackgroundData]\nNumberOfBackgroundAirportFiles=0\nNumberOfBackgroundPortFiles=0"),buffers);
  assert.equal(changed.layers.find(l=>l.uri===extension).points[0].lat,33);
  assert.ok(!changed.layers.some(l=>l.enabled));
  const world=await maps.map(uri(join(custom,"missions","a.ini")));
  assert.equal(world.custom,true);
  assert.equal(world.terrain,uri(custom));
  assert.equal(world.layers.length,1);
  assert.equal(world.layers[0].enabled,true);
  assert.deepEqual(world.layers[0].points[0].kinds,["Airport","Port"]);
  assert.equal((await maps.map(extension,uri(custom))).source,uri(custom));
  assert.equal((await maps.map(uri(join(base,"copy.ini")),undefined,undefined,backgroundSettings(
    "[BackgroundData]\nNumberOfBackgroundCityFiles=1\nBackgroundCityFile1_Path=\\campaigns\\_South.ini"))).source,uri(custom));
});

test("POI edits preserve extension directives, line endings and unrelated fields",()=>{
  const text="#!extend campaigns/airports.ini\r\n\r\n[Base]\r\nLocation=1,2,3 ; keep\r\nNation=UK\r\n";
  assert.ok(isPoiFile("test.ini",text));
  assert.ok(!isPoiFile("campaigns/mission.ini","[Mission]\nLocation=1,2\nNation=UK"));
  const moved=editPois(text,[{section:"Base",key:"Location",value:"45,-10,3"}]);
  assert.equal(moved,text.replace("1,2,3","45,-10,3"));
  assert.equal(editPois(text,[],"Base","New"),text.replace("[Base]","[New]"));
  const added=editPois(text,[{section:"New",key:"Location",value:"2,1"}]);
  assert.equal(pointOfInterest(parse(added).sections[1],"Airport").lat,2);
  assert.ok(!editPois(added,[],"New").includes("[New]"));
  assert.equal(editPois(text,{section:"Base",source:"[Base]\nLocation=2,3"}),"#!extend campaigns/airports.ini\r\n\r\n[Base]\r\nLocation=2,3\r\n");
  assert.throws(()=>editPois(added,[],"Base","new"));
  assert.throws(()=>editPois(text,[{section:"Base",key:"Location",value:"91,0"}]));
  assert.throws(()=>editPois(text.replace("extend","copy"),[],"Base"));
  assert.throws(()=>editPois(text+"[BASE]\nLocation=1,2",[],"Base"));
});
