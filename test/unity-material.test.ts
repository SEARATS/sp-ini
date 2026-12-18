import {decodeDDS} from "../src/dds";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { PNG } from "pngjs";
import { buildCatalog } from "../src/catalog";
import { unityMaterial } from "../src/unity-material";
import { Materials } from "../src/materials";
import { parse } from "../src/ini";
import { partDiffuse, stockHover } from "../src/part-material";
import { StockAssets } from "../src/stock-assets";

test("shared material resolves each part's diffuse override from its own folder", async t=>{
  const root = await mkdtemp(join(tmpdir(),"sp-part-mat-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  for (const [folder,color] of [["port",0xff0000ff],["starboard",0x0000ffff]] as const) {
    await mkdir(join(root,folder));
    const png = new PNG({width:1,height:1});
    png.data.writeUInt32BE(color);
    await writeFile(join(root,folder,"finish.png"),PNG.sync.write(png));
  }
  const catalog = await buildCatalog([{dir:root,source:"Workspace"}]);
  const stock = new StockAssets(), materials = new Materials(()=>undefined);
  t.after(()=>stock.close());
  const colors = [];
  for (const folder of ["port","starboard"]) {
    const doc = parse("[Door]\nMaterial=paint\nResourcesMaterialFolder="+folder+"/\nMaterialTextureDiffuse=finish");
    const {image} = await partDiffuse(doc.entries[0],doc,pathToFileURL(join(root,"unit.ini")).href,catalog,materials,stock);
    colors.push(image.data.readUInt32BE(0));
  }
  assert.deepEqual(colors,[0xff0000ff,0x0000ffff]);
});

test("Unity materials resolve sidecar GUIDs in the owning project and share the INI preview", async t => {
  const root = await mkdtemp(join(tmpdir(),"sp-ini-guid-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  async function write(rel:string, value:string|Buffer) {
    const full = join(root,rel);
    await mkdir(dirname(full),{recursive:true});
    await writeFile(full,value);
    return full;
  }
  const guid = "0a234567890123456789012345678901";
  const source = `%YAML 1.1
%TAG !u! tag:unity3d.com,2011:
--- !u!21 &2100000
Material:
  m_SavedProperties:
    m_TexEnvs:
    - _BaseMap:
        m_Texture: {type: 3, guid: ${guid.toUpperCase()}, fileID: 2800000}
    - _MainTex:
        m_Texture: {fileID: 0}
    - _Detail:
        m_Texture: {fileID: 2800000, guid: deadbeef}
    m_Floats:
    - _Smoothness: 0.75
    m_Colors:
    - _BaseColor: {r: 1, g: 0, b: 0, a: 1}
--- !u!114 &1
MonoBehaviour: {}
`;
  for (const project of ["first","second"]) {
    const png = new PNG({width:1,height:1});
    png.data.set(project === "first" ? [0,0,0,255] : [200,150,150,255]);
    await write(project+"/Assets/Art/renamed.png", PNG.sync.write(png));
    await write(project+"/Assets/Art/renamed.png.meta","fileFormatVersion: 2\nguid: "+guid+"\n");
  }
  const full = await write("second/Assets/Materials/paint.mat",source);
  const vehicle = await write("second/Assets/Materials/unit.ini","[Part]\nMaterial=paint");
  await write("second/Assets/Materials/paint_ini.ini","[Textures]\n_MainTex=../Art/renamed.png");
  const catalog = await buildCatalog(["first","second"].map(name=>({dir:join(root,name),source:"Workspace"})));
  const reader = new Materials(()=>undefined), uri=pathToFileURL(vehicle).href;
  for (const ref of ["paint","paint.mat","paint_ini.ini"]) {
    const doc = parse("[Part]\nMaterial="+ref);
    const file = reader.materialFile(doc.entries[0],doc,uri,catalog);
    const model = await reader.preview(file,catalog);
    assert.ok(model.lit);
    assert.ok(model.maps[0].image);
    if (ref === "paint_ini.ini") continue;
    assert.equal(file.full,full);
    // The material tints its own preview while the shared source texture stays unchanged.
    assert.deepEqual([...(await reader.diffuse(file,catalog)).data], [200,0,0,255]);
    const sourceMap = (await reader.materialData(file,catalog)).maps[0];
    assert.deepEqual([...(await reader.texture(sourceMap.file)).data], [200,150,150,255]);
    assert.deepEqual(model.maps.map(m=>m.slot),["_BaseMap","_Detail"]);
    assert.equal(model.maps[1].status,"File missing");
    assert.match((await reader.hover(file,catalog)).contents.value,/!\[Lit material\]/);
  }
  const colorOnly = source.replace(/    m_TexEnvs:[\s\S]*?(?=    m_Floats:)/,"");
  const parsed = unityMaterial(colorOnly);
  assert.equal(parsed.doc.entries.find(k=>k.name==="_BaseColor").value,"{*}ff0000ff");
  assert.ok(reader.tiles("solid",parsed.doc,[],new Map()).lit);
  const tga = Buffer.alloc(21);
  tga[2] = 2;
  tga.writeUInt16LE(1,12);
  tga.writeUInt16LE(1,14);
  tga[16] = 24;
  tga.set([87,65,43],18);
  const tgaPath = await write("second/Assets/Art/swatch.tga",tga);
  const image = await reader.texture({uri:pathToFileURL(tgaPath).href,full:tgaPath,rel:"swatch.tga"});
  assert.deepEqual([...image.data],[43,65,87,255]);
  assert.equal(unityMaterial("not a text-serialized material"),undefined);
});

test("model material folder and part overrides are shared by loose and packed previews",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"sp-folders-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,"skins"));
  await writeFile(join(dir,"skins","paint.ini"),"[Textures]\n_MainTex=finish.tga");
  const tga=Buffer.alloc(21);
  tga[2]=2;tga[12]=1;tga[14]=1;tga[16]=24;tga.set([3,2,1],18);
  await writeFile(join(dir,"skins","finish.tga"),tga);
  const uri=pathToFileURL(join(dir,"demo.ini")).href;
  const reader=new Materials(()=>undefined),stock=new StockAssets();
  t.after(()=>stock.close());
  const catalog=await buildCatalog([{dir,source:"Workspace"}]);
  const doc=parse("[Models]\nResourcesFolder=meshes\nResourcesMaterialFolder=skins\n[Door]\nMesh=Door\nMaterial=paint\nMaterialTextureDiffuse=finish");
  assert.equal(reader.materialFile(doc.entries[3],doc,uri,catalog).rel,"skins/paint.ini");
  const result=await partDiffuse(doc.entries[3],doc,uri,catalog,reader,stock);
  assert.deepEqual([...result.image.data],[1,2,3,255]);
  const calls=[];
  t.mock.method(stock,"read",async(kind,name,scope)=>{
    calls.push([kind,name,scope]);
    if (kind==="MeshGeometry") return {
      positions:Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer).toString("base64"),
      uvs:Buffer.alloc(24).toString("base64")
    };
  });
  await stockHover(stock,reader,doc,uri,doc.entries[2],await buildCatalog([]),true,"meshes");
  assert.ok(calls.some(([kind,,scope])=>kind==="Texture2D" && scope==="skins/finish"));
  assert.ok(calls.some(([kind,,scope])=>kind==="MaterialDiffuse" && scope==="skins/paint"));
});

test("DDS top mip handles BC1, BC2, BC3, non-square dimensions and malformed inputs",()=>{
  const bytes=Buffer.alloc(144);
  bytes.write("DDS ");bytes.writeUInt32LE(124,4);bytes.writeUInt32LE(32,76);
  bytes.writeUInt32LE(3,12);bytes.writeUInt32LE(2,16);
  for (const format of ["DXT1","DXT3","DXT5"]) {
    bytes.fill(0,128);bytes.write(format,84);
    bytes.writeUInt16LE(0xf800,format==="DXT1"?128:136);
    if (format==="DXT3") bytes[128]=0x7f;
    if (format==="DXT5") {bytes[128]=255;bytes[129]=100;bytes[130]=8;}
    const result=decodeDDS(bytes);
    assert.equal(result.data.length,24);
    assert.deepEqual([...result.data.subarray(0,4)],[255,0,0,255]);
    assert.equal(result.data[7],format==="DXT1"?255:format==="DXT3"?119:100);
  }
  assert.equal(decodeDDS(bytes.subarray(0,143)),undefined);
  bytes.write("DX10",84);
  assert.equal(decodeDDS(bytes),undefined);
  bytes.write("DXT1",84);bytes.writeUInt32LE(0xffffffff,16);
  assert.equal(decodeDDS(bytes),undefined);
});
