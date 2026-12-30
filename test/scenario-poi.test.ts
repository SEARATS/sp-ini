import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {siteIssues,checkSiteLinks,reviewSites,sampleSites} from "../src/scenario-site-review";
import {ScenarioMaps} from "../src/scenario-maps";
import {autoLayers,backgroundChanges,backgroundSettings,editPois,isPoiFile,loadBackground,pointOfInterest,sitePosition,syncAutoLayers,type PoiLayer} from "../src/scenario-poi";
import {editScenario,starter} from "../src/scenario";
import {playable} from "../src/scenario-drawing";
import {groupedTree} from "../src/grouped-tree";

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
  assert.deepEqual(data.layers.flatMap(l=>l.points.map(p=>p.title)),["Airport name","Updated","More"]);
  const mission=uri(join(mod,"missions","test.ini"));
  const empty=await maps.map(mission,undefined,undefined,[]);
  assert.ok(!empty.layers.some(l=>l.enabled));
  const layer=empty.layers.find(l=>l.uri===extension);
  const source="[Mission]\n";
  const text=editScenario(source,backgroundChanges(parse(source),layer,true));
  assert.match(text,/LoadBackgroundData=True/);
  assert.match(text,/BackgroundAirportFile1_Path=\\campaigns\\airports.ini/);
  const reload=await maps.map(mission,undefined,undefined,backgroundSettings(text));
  assert.deepEqual(reload.layers.filter(l=>l.enabled).map(l=>l.file),["campaigns/airports.ini","campaigns/new.ini"]);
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
  const copy=uri(join(base,"other","campaigns","_South.ini"));
  const preview=await maps.map(copy,uri(custom),undefined,undefined,new Map([[copy,"[Bay]\nLocation=3,4"]]));
  assert.equal(preview.source,uri(custom));
  assert.equal(preview.layers.length,1);
  assert.equal(preview.layers[0].uri,copy);
  assert.equal(preview.layers[0].points[0].lat,3);
  assert.equal(preview.original.points[0].lat,10);
  const overlay=await maps.map(extension,uri(custom),undefined,undefined,new Map([
    [extension,"#!extend campaigns/_South.ini\n[bay]\nNation=South"]
  ]));
  assert.equal(overlay.layers.length,2);
  assert.equal(overlay.layers[1].points[0].lat,10);
  assert.deepEqual(overlay.layers[1].points[0].kinds,["Airport","Port"]);
  assert.equal(overlay.layers[1].points[0].nation,"South");
  assert.equal(overlay.original.points[0].nation,undefined);
  assert.equal((await maps.map(uri(join(base,"copy.ini")),undefined,undefined,backgroundSettings(
    "[BackgroundData]\nNumberOfBackgroundCityFiles=1\nBackgroundCityFile1_Path=\\campaigns\\_South.ini"))).source,uri(custom));
});

test("a site override touches one Location and only extends the requested target",()=>{
  const target="campaigns/airports.ini",p={lat:51,lon:-1};
  const base="#!extend campaigns/airports.ini\n[EGLL]\nLocation=51.4,-0.4,15 # keep\n[EGKK]\nNation=UK";
  assert.equal(sitePosition(base,target,"egll",p,true),base.replace("51.4,-0.4","51,-1"));
  const empty="#!extend campaigns/airports.ini\n\n# Points of interest\n";
  assert.match(sitePosition(empty,target,"EGLL",p,true),/^#!extend campaigns\/airports.ini[\s\S]*\[EGLL\]\nLocation=51,-1/);
  const next=sitePosition(base,target,"EGXX",p,true);
  assert.match(next,/\[EGXX\]\nLocation=51,-1/);
  assert.throws(()=>sitePosition(base,"campaigns/ports.ini","EGLL",p,true));
  assert.throws(()=>sitePosition(base+"\n[egll]",target,"egll",p,true));
  assert.throws(()=>sitePosition(base,target,"EGLL",{...p,lat:91},true));
  assert.throws(()=>sitePosition("[EGLL]\nNation=UK",target,"Other",p,false));
});

test("site review checks available ID sets and stops terrain hints at a missing sample or coast",async()=>{
  const text="[A]\nLocation=92,7\n[a]\nAirports=EGXX\nPorts=Harbour";
  const doc=parse(text);
  const cities:PoiLayer={uri:"local",file:"cities.ini",kind:"City",points:[],target:"campaigns/cities.ini",enabled:true,vanilla:false,issues:siteIssues(doc)};
  const air:PoiLayer={...cities,kind:"Airport",uri:"air",target:"campaigns/airports.ini",points:["sea","unknown","shore"].map((name,i)=>({
    name,title:name,lat:3+i,lon:179.999,kinds:["Airport"]
  })),issues:[]};
  const docs=new Map([["local",doc]]);
  checkSiteLinks([cities],docs);
  assert.deepEqual(cities.issues.map(i=>i.line),[1,2]);
  docs.set("air",parse("[EGLL]\nLocation=51,0"));
  checkSiteLinks([cities,air],docs);
  assert.deepEqual(cities.issues.map(i=>i.line),[1,2,3]);
  const rows=reviewSites([cities,air]);
  const abort=new AbortController();
  await sampleSites(rows,async points=>{
    assert.ok(points.every(p=>Math.abs(p.lon)<=180));
    return points.map((_,i)=>i===8?null:i===12?2:-13);
  },abort.signal,()=>{});
  assert.deepEqual(rows.filter(r=>r.hint).map(r=>r.name),["sea"]);
  assert.equal(rows.find(r=>r.name==="unknown").height,null);
  let calls=0;
  await sampleSites(Array(201).fill(rows.at(-1)),async points=>{
    calls++;assert.equal(points.length,500);abort.abort();return [];
  },abort.signal,()=>{});
  assert.equal(calls,1);
});

test("Auto uses the playable area and effective points, and turning it off keeps the generated list",()=>{
  function layer(file:string,lat:number,lon:number,kind:PoiLayer["kind"],target=file):PoiLayer {
    return {file,uri:file,vanilla:target===file,target,kind,enabled:false,points:[{name:"ID",title:"ID",lat,lon,kinds:[kind]}]};
  }
  const layers=[
    layer("campaigns/airports.ini",5,2,"Airport"),
    layer("new.ini",30,40,"Airport","campaigns/airports.ini"),
    layer("campaigns/ports.ini",5,2,"Port"),
    layer("campaigns/map_labels.ini",30,40,"Label")
  ];
  const waiting=syncAutoLayers(starter,layers,true);
  assert.ok(autoLayers(parse(waiting)));
  assert.equal(syncAutoLayers(waiting,layers,false),starter);
  const area=(text:string,lat:number,lon:number)=>editScenario(text,playable({lat,lon},80,30,1));
  const airport=syncAutoLayers(area(waiting,30,40),layers);
  assert.match(airport,/LoadBackgroundData=True/);
  assert.match(airport,/NumberOfBackgroundAirportFiles=1/);
  assert.match(airport,/BackgroundAirportFile1_Path=\\campaigns\\airports.ini/);
  assert.doesNotMatch(airport,/BackgroundPortFile|new\.ini/);
  assert.equal(syncAutoLayers(airport,layers),airport);
  const port=syncAutoLayers(area(airport,5,2),layers);
  assert.match(port,/NumberOfBackgroundAirportFiles=0/);
  assert.match(port,/BackgroundPortFile1_Path=\\campaigns\\ports.ini/);
  const manual=syncAutoLayers(port,layers,false);
  assert.ok(!autoLayers(parse(manual)));
  assert.match(manual,/BackgroundPortFile1_Path/);
  assert.equal(syncAutoLayers(area(manual,0,0),layers),area(manual,0,0));
  assert.match(syncAutoLayers(area(port,0,0),layers),/LoadBackgroundData=False/);
  assert.doesNotMatch(port,/BackgroundAirportFile1_Path|map_labels/);
  assert.doesNotMatch(airport,/map_labels/);
  const missing=airport+"\nNumberOfBackgroundPortFiles=1\nBackgroundPortFile1_Path=missing.ini\n";
  const another=syncAutoLayers(area(missing,5,2),layers);
  assert.match(another,/BackgroundPortFile1_Path=missing.ini/);
  assert.match(another,/BackgroundPortFile2_Path=\\campaigns\\ports.ini/);
});

test("layer edits keep numbered settings together and disabling loading preserves the selection",()=>{
  const files=["a","b","c"].map(name=>({file:name+".ini",target:name+".ini",kind:"Port" as const}));
  let text="[Mission]\r\n[Environment]\r\nLoadBackgroundData=False\r\n[BackgroundData]\r\nNumberOfBackgroundPortFiles=2\r\n"+
    "BackgroundPortFile1_Path=\\A.ini\r\nBackgroundPortFile1_DefaultGroupFile=first\r\n"+
    "BackgroundPortFile2_Path=\\b.ini # keep\r\nBackgroundPortFile2_DefaultGroupFile=second\r\nOther=7\r\n";
  const toggle=(index:number,on:boolean)=>text=editScenario(text,backgroundChanges(parse(text),files[index],on));
  toggle(2,true);
  assert.match(text,/NumberOfBackgroundPortFiles=3/);
  assert.match(text,/LoadBackgroundData=True/);
  assert.equal(editScenario(text,[loadBackground(false)]),text.replace("=True","=False"));
  toggle(0,false);
  assert.match(text,/BackgroundPortFile1_Path=\\b.ini # keep\r\nBackgroundPortFile1_DefaultGroupFile=second/);
  assert.match(text,/BackgroundPortFile2_Path=\\c.ini/);
  toggle(2,false);
  toggle(1,false);
  assert.match(text,/LoadBackgroundData=False/);
  assert.match(text,/NumberOfBackgroundPortFiles=0\r\nOther=7\r\n/);
  assert.doesNotMatch(text,/BackgroundPortFile\d/);
});

test("layer prefixes branch only when shared and preserve the full file identity",()=>{
  const rows=["us_cities_atlantic","us_cities_gulf","us_ports_atlantic","asia_ports"].map(name=>({name}));
  const tree=groupedTree(rows);
  assert.deepEqual(tree.map(n=>"path" in n?n.label:n.display),["us","cities","atlantic","gulf","ports_atlantic","asia_ports"]);
  assert.deepEqual(tree.flatMap(n=>"item" in n?[n.item]:[]),rows);
});

test("POI edits preserve extension directives, line endings and unrelated fields",()=>{
  const text="#!extend campaigns/airports.ini\r\n\r\n[Base]\r\nLocation=1,2,3 # keep\r\nNation=UK\r\n";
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
  const port="[Calais]\nLocation=50.9513,1.8561\nShowAs=Port,Airport\nEgressPointLocation=50.9858,1.8158,3\n";
  const exit={section:"Calais",key:"EgressPointLocation",value:"51,1.8,3"};
  assert.equal(editPois(port,[exit]),port.replace("50.9858,1.8158,3",exit.value));
  assert.throws(()=>editPois(port,[{...exit,value:"51,181"}]),/EgressPointLocation/);
  assert.throws(()=>editPois(text.replace("extend","copy"),[],"Base"));
  assert.throws(()=>editPois(text+"[BASE]\nLocation=1,2",[],"Base"));
});
