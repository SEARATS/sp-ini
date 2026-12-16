import assert from "node:assert/strict";
import test from "node:test";
import { MeshFiles } from "../src/meshes";

test("OBJ previews combine separated blocks by exact name within one file", async () => {
  const text = [
    "o Vents", "v 1 0 0", "v 2 0 0", "v 1 1 0", "usemtl A", "f 1 2 3",
    "o vents", "f 3 2 1",
    "o Vents", "v 4 0 0", "v 5 0 0", "v 4 1 0", "usemtl B", "f 4 5 6",
    "g Vents", "f 1 3 4"
  ].join("\n");
  const doc = {version:1, getText:()=>text};
  const meshes = new MeshFiles(uri=>uri.endsWith("other.obj") ? {version:1,getText:()=>text.split("o vents")[0]} : doc);
  const file = {uri:"file:///test.obj",full:"test.obj"};
  const model = await meshes.model(file);
  assert.deepEqual(model.objects.map(o=>o.name), ["Vents","vents"]);
  assert.deepEqual(model.objects[0].faces.map(f=>f.material), ["A","B","B"]);
  const lookup = await meshes.previewSource(file);
  const points = (data:string) => Array.from(new Float32Array(Uint8Array.from(Buffer.from(data,"base64")).buffer));
  assert.deepEqual(points((await lookup("Vents",false)).positions), [
    1,0,0, 2,0,0, 1,1,0, 4,0,0, 5,0,0, 4,1,0, 1,0,0, 1,1,0, 4,0,0
  ]);
  assert.equal(points((await lookup("vents",false)).positions).length,9);
  const other = await meshes.previewSource({uri:"file:///other.obj",full:"other.obj"});
  assert.equal(points((await other("Vents",false)).positions).length,9);
});
