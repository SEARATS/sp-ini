import assert from "node:assert/strict";
import {test} from "node:test";
import {parse} from "../src/ini";
import {donorMeshes,kitSections,rawMesh,resourceMeshKey} from "../src/kitbash-library";
import {Catalog} from "../src/catalog";
import {KitAssets} from "../src/kitbash-assets";
import {Materials} from "../src/materials";
import {MeshFiles} from "../src/meshes";
import {StockAssets} from "../src/stock-assets";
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

test("geometry is available before materials; shared geometry keeps each diffuse override in gallery and inspector",async t=>{
  const archive=new Catalog(),refs=donorMeshes(file,parse(ini));
  const red={...refs[1],root:"tug",diffuse:"red"},blue={...red,id:refs[2].id,diffuse:"blue"};
  archive.kitParts.set(red.id,red);archive.kitParts.set(blue.id,blue);
  let materialReads=0;
  const stock=new StockAssets();
  t.mock.method(stock,"read",async(kind:string,name:string)=>{
    if (kind==="Mesh") return {obj:"o wheel\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nf 1/1 2/2 3/3"};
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
});
