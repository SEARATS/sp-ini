import assert from "node:assert/strict";
import {test} from "node:test";
import {parse} from "../src/ini";
import {donorMeshes,kitSections,rawMesh,resourceMeshKey} from "../src/kitbash-library";
import {Catalog} from "../src/catalog";
import {ThumbnailTimings,type ThumbnailUpdate} from "../src/thumbnail-progress";
import {KitAssets} from "../src/kitbash-assets";
import {Materials} from "../src/materials";
import {MeshFiles} from "../src/meshes";
import {StockAssets,stockDiffuse} from "../src/stock-assets";
import {encode} from "blurhash";
import {PNG} from "pngjs";

const file={uri:"file:///mod/vessels/workboat.ini",rel:"vessels/workboat.ini",source:"Workspace"};
const ini=`[Models]
ResourcesFolder=ships/workboat/
ResourcesRoot=workboat
ResourcesMesh=hull
ResourcesMaterial=paint
[Submodels]
SubModel1=Port
SubModel2=Starboard
SubModel3=AnchorPoint
[Port]
Mesh=wheel
ResourcesMeshFolder=ships/tug/
RootMesh=tug.obj,CORRECT_OBJ_ORIENTATION
Material=rubber
ResourcesMaterialFolder=ships/fittings/
MaterialTextureDiffuse=red.png
MaterialTextureNormal=normal.png
Position=-1,0,0
[Starboard]
Mesh=wheel
Material=rubber
Position=1,0,0
[AnchorPoint]
Mesh=Dummy
[Unplaced]
Mesh=unused`;

test("library indexes the body and each selectable placed mesh, preserving donor references",()=>{
  const parts=donorMeshes(file,parse(ini));
  assert.deepEqual(parts.map(p=>[p.section,p.mesh,p.family]),[["Models","hull","Vessels"],["Port","wheel","Vessels"],["Starboard","wheel","Vessels"]]);
  assert.notEqual(parts[1].id,parts[2].id);
  assert.equal(parts[1].id,donorMeshes(file,parse("; comment\n"+ini))[1].id);
  const copy=kitSections(parts.slice(1));
  assert.match(copy,/\[wheel\]\nParent=RootObject\nResourcesMeshFolder=ships\/tug\/\nRootMesh=tug.obj,CORRECT_OBJ_ORIENTATION/);
  assert.match(copy,/ResourcesMaterialFolder=ships\/fittings\/\nMaterial=rubber\nMaterialTextureDiffuse=red.png\nMaterialTextureNormal=normal.png/);
  assert.match(copy,/\[wheel_2\]\nParent=RootObject\nResourcesMeshFolder=ships\/workboat\//);
  assert.equal(copy.match(/Position=0,0,0/g).length,2);
});

test("raw model paths match declared references by resource and nested mesh path",()=>{
  const packed=rawMesh("ships/workboat/workboat","deck/rail");
  assert.equal(packed.root,"workboat");assert.equal(packed.folder,"ships/workboat/");
  assert.equal(packed.origin,"packed");assert.equal(packed.mesh,"deck/rail");
  assert.equal(resourceMeshKey(packed),resourceMeshKey({...packed,folder:"Ships/Workboat/"}));
  assert.notEqual(resourceMeshKey(packed),resourceMeshKey({...packed,mesh:"rail"}));
  assert.notEqual(rawMesh("ships/tug/tug","deck/rail").id,packed.id);
  assert.notEqual(rawMesh("ships/workboat/workboat","deck/rail",file).id,packed.id);
});

test("standalone preview uses the same primary prefab and effective section as the assembly",async t=>{
  const catalog=new Catalog(),stock=new StockAssets();
  const refs=donorMeshes(file,parse(ini+"\n[Starboard]\nMesh=replacement"));
  assert.deepEqual(refs.filter(p=>p.section==="Starboard").map(p=>p.mesh),["replacement"]);
  const port=refs.find(p=>p.section==="Port");
  catalog.kitParts.set(port.id,port);
  stock.directory="game";
  t.mock.method(stock,"read",async(kind,_name,scope)=>{
    assert.equal(scope,"ships/workboat/workboat");
    if (kind==="MeshExists") return true;
    if (kind==="MeshHierarchy") return [{path:"wheel",scale:[0.01,0.01,0.01]}];
    if (kind==="MeshGeometry") return {positions:"",uvs:""};
  });
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),stock);
  assert.deepEqual((await assets.get({kind:"geometry",id:port.id})).scale,[0.01,0.01,0.01]);
});

test("geometry is available before materials; shared geometry keeps each diffuse override in gallery and inspector",async t=>{
  const archive=new Catalog(),refs=donorMeshes(file,parse(ini));
  const red={...refs[1],root:"tug",diffuse:"red"},blue={...red,id:refs[2].id,diffuse:"blue"};
  archive.kitParts.set(red.id,red);archive.kitParts.set(blue.id,blue);
  let materialReads=0;
  const stock=new StockAssets();
  t.mock.method(stock,"read",async(kind:string,name:string)=>{
    if (kind==="MeshGeometry") return {positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64"),uvs:Buffer.alloc(24).toString("base64")};
    if (kind==="Texture2D") {
      materialReads++;
      const png=new PNG({width:1,height:1});
      png.data.writeUInt32BE(name==="red"?0xff2211ff:0x2244ffff);
      return {png:PNG.sync.write(png).toString("base64")};
    }
  });
  const assets=new KitAssets(archive,new MeshFiles(),new Materials(()=>undefined),stock);
  const geometry=await assets.get({kind:"geometry",id:red.id});
  const clay=await assets.get({kind:"thumbnail",id:red.id});
  assert.ok(geometry.geometry && clay.image);assert.equal(materialReads,0);
  const a=await assets.get({kind:"texturedThumbnail",id:red.id}),b=await assets.get({kind:"texturedThumbnail",id:blue.id});
  assert.ok(a.image && b.image);assert.notEqual(a.image,b.image);assert.notEqual(a.image,clay.image);
  const r=await assets.get({kind:"texture",id:red.id}),s=await assets.get({kind:"texture",id:blue.id});
  assert.notEqual(r.paint.maps[0],s.paint.maps[0]);assert.equal(materialReads,2);
  const switched=await assets.get({kind:"texture",id:red.id,appearanceTexture:"liveries/blue.png",opaque:true});
  assert.equal(switched.paint.maps[0],s.paint.maps[0]);
  assert.deepEqual((await assets.get({kind:"texture",id:red.id})).paint,r.paint);
});

test("show the first visible mesh immediately and throttle only later partial frames",async()=>{
  const catalog=new Catalog(),stock=new StockAssets();
  const [body]=donorMeshes(file,parse(ini));
  catalog.kitParts.set(body.id,body);
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),stock);
  const geometry={positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64"),uvs:""};
  const scene:import("../src/entity-model").EntityScene={geometry:[geometry],textures:[],warnings:[],parts:[
    {id:"models",name:"Hull",visible:true,collider:false,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]},
    {id:"fitting",name:"Fitting",parent:"models",visible:true,collider:false,position:[2,0,0],rotation:[0,0,0],scale:[1,1,1]}
  ]};
  let time=0;
  const events:ThumbnailUpdate[]=[];
  const now=()=>time;
  const progress=new ThumbnailTimings(now).start("body",false,event=>events.push(event));
  const advance=assets.geometryProgress(body,{},progress,now);
  advance(0,5,scene);
  advance(1,5,scene); // Missing mesh
  scene.parts[0].geometry=0;
  advance(2,5,scene); // Same clock tick as the initial progress message
  const first=events.at(-1);
  assert.equal(first.done,2);
  assert.match(first.preview,/^data:image\/png;base64,/);
  time=100;
  scene.parts[1].geometry=0;
  advance(3,5,scene);
  assert.equal(events.at(-1).preview,undefined);
  time=500;
  advance(4,5,scene);
  const partial=events.at(-1).preview;
  assert.ok(partial && partial!==first.preview);
  advance(5,5,scene);
  assert.equal(events.at(-1).preview,undefined);
  const final=await assets.assemblyThumbnail(body,false,async()=>({scene,paint:{}}),()=>false);
  assert.ok(final.image && final.cardBlur);
  assert.notEqual(final.image,partial);
  assert.equal(PNG.sync.read(Buffer.from(final.image.split(",")[1],"base64")).width,476);
});

test("stock cards and hulls use per-material BlurHash before any texture reads",async t=>{
  const catalog=new Catalog(),stock=new StockAssets();
  const [body,port,starboard]=donorMeshes({...file,source:"Vanilla"},parse(ini));
  const blue={...port,id:starboard.id,section:starboard.section,diffuse:"blue.png"};
  for (const p of [body,port,blue]) catalog.kitParts.set(p.id,p);
  const redHash=encode(new Uint8ClampedArray([240,20,30,255]),1,1,1,1);
  const blueHash=encode(new Uint8ClampedArray([20,30,240,255]),1,1,1,1);
  const geometry={positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64"),uvs:Buffer.alloc(24).toString("base64")};
  const reads=new Set<string>();
  t.mock.method(stock,"read",async(kind:string)=>{reads.add(kind);if (kind==="MeshGeometry") return geometry;});
  t.mock.method(stock,"placeholder",(_kind:string,_name:string,scope:string)=>({
    "ships/workboat/paint":redHash,"ships/fittings/red":redHash,"ships/fittings/blue":blueHash
  })[scope]);
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),stock);
  const first=await assets.get({kind:"thumbnail",id:port.id});
  const second=await assets.get({kind:"thumbnail",id:blue.id});
  assert.ok(first.image && second.image);
  assert.notEqual(first.image,second.image);
  const scene:import("../src/entity-model").EntityScene={geometry:[geometry],textures:[],warnings:[],parts:[
    {id:"models",name:"Hull",geometry:0,visible:true,collider:false,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]}
  ]};
  const hull=await assets.assemblyThumbnail(body,false,async()=>({scene,paint:{}}),()=>false);
  assert.equal(scene.parts[0].blurHash,redHash);
  assert.equal(hull.image,first.image);
  assert.deepEqual([...reads],["MeshExists","MeshGeometry"]);
  const png=new PNG({width:1,height:1});
  png.data.set([20,240,30,255]);
  Object.assign(assets,{paint:async()=>({maps:[png]})});
  const full=await assets.assemblyThumbnail(body,true,async()=>assert.fail("expected cached hull"),()=>false);
  assert.ok(full.image);
  assert.notEqual(full.image,hull.image);
});

test("packed group picks preserve the child path and intermediate transform, excluding siblings",async t=>{
  const catalog=new Catalog(),stock=new StockAssets();
  stock.directory="fixture";
  const owner=rawMesh("ships/workboat/workboat","deck");
  const node=(path:string,parent:number,drawable:boolean)=>({name:path.split("/").pop(),path,parent,drawable,
    position:[0,parent+1,0],quaternion:[0,0,0,1],scale:[1,1,1]});
  t.mock.method(stock,"read",async(kind:string)=>{
    if (kind==="MeshHierarchy") return [node("",-1,false),node("deck",0,true),node("deck/mount",1,false),
      node("deck/mount/rail",2,true),node("unused",0,true)];
    if (kind==="MeshGeometry") return {positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64"),uvs:Buffer.alloc(24).toString("base64")};
  });
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),stock);
  const members=await assets.members([owner],()=>false);
  assert.equal(members.length,1);
  assert.equal(members[0].owner,owner.id);
  assert.deepEqual(members[0].chain.map(n=>n.position[1]),[2,3]);
  assert.match(kitSections([members[0].part]),/^Mesh=deck\/mount\/rail$/m);
  assert.equal(catalog.kitParts.get(members[0].part.id),members[0].part);
});

test("inventory pages share in-flight work, retain completed results and already contain sizes",async t=>{
  const catalog=new Catalog(),stock=new StockAssets(),calls:string[]=[];
  stock.directory="fixture";
  t.mock.method(stock,"read",async(kind,name)=>{
    assert.equal(kind,"MeshInventoryPage");
    calls.push(name);
    const sizes=name==="0"?Object.fromEntries(Array.from({length:4000},(_,i)=>["piece"+i,i])):{seat:3};
    return {models:{["ships/group"+name]:{root:"frame",sizes}},next:name==="0"?192:null,total:384};
  });
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),stock);
  const [first,again]=await Promise.all([assets.inventoryPage(0),assets.inventoryPage(0)]);
  assert.equal(first,again);
  assert.equal(first.more,true);
  assert.equal(first.progress,.5);
  assert.equal(first.entries.length,4000);
  assert.equal(catalog.kitParts.get(first.entries[0].id),first.entries[0]);
  assert.deepEqual(calls,["0"]);
  assert.equal((await assets.modelInventory(false)).entries.length,4001);
  assert.equal((await assets.modelInventory(true)).entries.at(-1).meshSize,3);
  assert.deepEqual(calls,["0","192"]);
});

test("library sort metrics count placed instances and named children while preserving source mesh bounds",async t=>{
  const catalog=new Catalog(),stock=new StockAssets();
  stock.directory="fixture";
  const refs=donorMeshes(file,parse(ini));
  for (const part of refs) catalog.kitParts.set(part.id,part);
  t.mock.method(stock,"read",async()=>({next:null,models:{
    "ships/workboat/workboat":{root:"workboat",sizes:{hull:20,wheel:2,"wheel/spoke":0.5,unused:30}}
  }}));
  const {entries,metrics}=await new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),stock).modelInventory();
  assert.deepEqual(metrics[refs[0].id],{meshSize:20,pickCount:4});
  assert.deepEqual(metrics[refs[2].id],{meshSize:2,pickCount:2});
  assert.equal(metrics[refs[1].id].meshSize,undefined);
  assert.equal(entries.find(p=>p.mesh==="wheel/spoke").pickCount,1);
});

test("packed terrain decals use their color layer and retain transparent edges",async t=>{
  const stock=new StockAssets(),pixel=new PNG({width:1,height:1});
  pixel.data.set([58,84,32,71]);
  const color={name:"site_decal",png:PNG.sync.write(pixel).toString("base64")};
  const maps={_Texture1:color,_Splat:{name:"mask",png:"invalid"}};
  t.mock.method(stock,"read",async()=>({shader:"Nils/Terrain/Terrain Decal",floats:{},maps}));
  const image=await stockDiffuse(stock,"site_decal","ground objects/site/site_decal");
  assert.deepEqual([...image.data],[58,84,32,71]);
});
test("a unit card includes visible instances in their parent frames and omits hidden parts",async ()=>{
  const catalog=new Catalog(),[body]=donorMeshes(file,parse(ini));
  catalog.kitParts.set(body.id,body);
  const assets=new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),new StockAssets());
  const geometry={positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64"),uvs:""};
  const scene:import("../src/entity-model").EntityScene={geometry:[geometry],textures:[],warnings:[],parts:[]};
  const root:typeof scene.parts[number]={id:"models",name:"Hull",geometry:0,visible:true,collider:false,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]};
  scene.parts.push(root,{...root,id:"pivot",parent:"models",geometry:undefined,position:[8,0,0]},
    {...root,id:"deck",parent:"pivot"},{...root,id:"hidden",position:[10000,0,0],visible:false});
  const result=await assets.assemblyThumbnail(body,false,async()=>({scene,paint:{}}),()=>false);
  assert.equal((await assets.assembly(body.id,async()=>assert.fail("thumbnail geometry was rebuilt"))).scene,scene);
  const image=PNG.sync.read(Buffer.from(result.image.split(",")[1],"base64"));
  const columns=Array<boolean>(image.width).fill(false);
  for (let pixel=0;pixel<image.width*image.height;pixel++) if (image.data[pixel*4+3]) columns[pixel%image.width]=true;
  assert.equal(columns.filter((filled,i)=>filled && !columns[i-1]).length,2);
});

test("a land airbase tagged Ground+Vehicle is browsable with its placed parts as an airfield",()=>{
  const donor={...file,rel:"land_units/station.ini"};
  const parts=donorMeshes(donor,parse("[General]\nLandUnitSubType=Airbase // game subtype\n[Tacview]\nTag=Ground+Vehicle\n"+ini));
  assert.ok(parts.length>1);
  assert.ok(parts.every(p=>p.airfield && !p.groundVehicle));
  assert.ok(donorMeshes(file,parse(ini)).every(p=>!p.airfield));
});

test("ports and fixed SAM sites stay in statics while mobile SAMs stay in ground vehicles",()=>{
  const donor={...file,rel:"land_units/test.ini"};
  const body=(kind:string,mobility="")=>donorMeshes(donor,parse("[General]\nLandUnitSubType="+kind+"\n"+mobility+"\n[Tacview]\nTag=Ground+Vehicle\n"+ini))[0];
  assert.equal(body("Port").groundVehicle,false);
  assert.equal(body("SAM").groundVehicle,false);
  assert.equal(body("SAM","IsMobile=True").groundVehicle,true);
  assert.equal(body("MobileUnit").groundVehicle,true);
});

test("a packed LOD without renderer paint uses its same-scope INI material only when unambiguous",async t=>{
  const catalog=new Catalog(),stock=new StockAssets();
  const body=donorMeshes(file,parse(ini))[0],lod=rawMesh(body.folder+body.root,body.mesh+"_lod1");
  for (const p of [body,lod]) catalog.kitParts.set(p.id,p);
  const png=new PNG({width:1,height:1});png.data.fill(255);
  const tex={name:"hull",png:PNG.sync.write(png).toString("base64")};
  t.mock.method(stock,"read",async(kind:string,name:string)=>kind==="MaterialDiffuse" && name===body.material
    ? {shader:"",floats:{},maps:{_MainTex:tex}} : undefined);
  const preview=()=>new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),stock).get({kind:"texture",id:lod.id});
  assert.ok((await preview()).paint.maps[0]);
  catalog.kitParts.set("conflict",{...body,id:"conflict",material:"alternate"});
  assert.equal((await preview()).paint.maps.length,0);
});

test("cargo modules bind their own mesh and material folders without a Models block",()=>{
  const doc=parse("[Cargo]\nMesh=ignore\n[Truck]\nResourcesMeshFolder=ships/_modular_parts/\nRootMesh=vehicles\nMesh=truck\nResourcesMaterialFolder=ground objects/truck/\nMaterial=truck_mat");
  const parts=donorMeshes({...file,rel:"systems/cargo.ini"},doc);
  assert.equal(parts.length,1);
  assert.equal(resourceMeshKey(parts[0]),resourceMeshKey(rawMesh("ships/_modular_parts/vehicles","truck")));
  assert.equal(parts[0].materialFolder,"ground objects/truck/");
  assert.equal(parts[0].material,"truck_mat");
  assert.equal(parts[0].primary,undefined);
  assert.deepEqual(donorMeshes(file,doc),[]);
});

test("standalone child models borrow collection textures only for matching UVs",async t=>{
  const catalog=new Catalog(),stock=new StockAssets();
  const child=rawMesh("ships/truck/truck","truck_body");
  const donor={...donorMeshes(file,parse(ini))[0],source:"Vanilla",mesh:child.mesh};
  for (const p of [child,donor]) catalog.kitParts.set(p.id,p);
  const pixel=new PNG({width:1,height:1});pixel.data.fill(255);
  const tex={name:"panel",png:PNG.sync.write(pixel).toString("base64")};
  let match=false;
  t.mock.method(stock,"read",async(kind:string,name:string,scope:string)=>{
    if(kind==="MeshGeometry") return {positions:"AAAA",uvs:match?"same":scope};
    if(kind==="MaterialDiffuse" && name===donor.material) return {shader:"",floats:{},maps:{_MainTex:tex}};
  });
  const preview=()=>new KitAssets(catalog,new MeshFiles(),new Materials(()=>undefined),stock).get({kind:"texture",id:child.id});
  assert.equal((await preview()).paint.maps.length,0);
  match=true;
  assert.ok((await preview()).paint.maps[0]);
});

test("inventory measurements survive restarts and invalidate on changed vertex data",async t=>{
  const {PreviewCache}=await import("../src/preview-cache");
  const {mkdtemp,rm}=await import("node:fs/promises");
  const {join}=await import("node:path");
  const {tmpdir}=await import("node:os");
  const dir=await mkdtemp(join(tmpdir(),"shape-measurements-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  async function load(span:number) {
    const stock=new StockAssets();
    stock.directory="fixture";
    stock.previewCache=new PreviewCache(dir);
    const sample=Buffer.from(new Float32Array([0,0,0,span,0,0,0,1,0]).buffer).toString("base64");
    t.mock.method(stock,"read",async()=>({next:null,models:{
      "ships/unit":{root:"frame",sizes:{panel:span},simple:{panel:sample},shapes:{panel:["1",[1,1,1],1]}}
    }}));
    const assets=new KitAssets(new Catalog(),new MeshFiles(),new Materials(()=>undefined),stock);
    return (await assets.modelInventory()).entries[0];
  }
  const first=await load(2);
  assert.deepEqual(await load(2),first);
  assert.ok(first.shapeTags.includes("Triangle"));
  const changed=await load(3);
  assert.notEqual(first.profile.geometryId,changed.profile.geometryId);
  assert.equal(changed.profile.dimensions[0],3);
});
