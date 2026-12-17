import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PreviewCache } from "../src/preview-cache";
import { StockAssets } from "../src/stock-assets";

test("direct texture overrides survive a reader restart and expire on archive changes", async t => {
  const dir = await mkdtemp(join(tmpdir(), "stock-overrides-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archive = join(dir, "resources.assets");
  await writeFile(archive, "original");
  let reads = 0;
  const open = () => {
    const stock = new StockAssets();
    stock.directory = dir;
    stock.previewCache = new PreviewCache(dir, { meshMiB: 0 });
    Object.assign(stock, { start: () => ({
      stdin: { write(line: string) {
        const { id, kind } = JSON.parse(line);
        stock["pending"].get(id)({ name: kind, png: String(++reads) });
        stock["pending"].delete(id);
      } }
    }) });
    return stock;
  };
  for (const expected of [2, 2, 4]) {
    if (expected === 4) await writeFile(archive, "new version");
    const stock = open();
    for (const kind of ["Texture2D", "ResourceTexture"] as const) {
      const image = await stock.read(kind, "transparent", "textures/Misc/transparent");
      assert.equal(image.name, kind);
    }
    assert.equal(reads, expected);
  }
});

test("mesh and texture eviction use independent budgets and compressed disk sizes", async t => {
  const dir = await mkdtemp(join(tmpdir(), "asset-budgets-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const settings = { meshMiB: 1, textureMiB: 1 };
  const cache = new PreviewCache(dir, settings);
  const mesh = new Float32Array(512 * 1024).fill(1.5);
  await cache.meshes.get(["hull"], async () => mesh);
  const [name] = await readdir(join(dir, "meshes"));
  const stored = await readFile(join(dir, "meshes", name));
  assert.equal(stored.readUInt16BE(), 0x1f8b);
  assert.ok(stored.length < mesh.byteLength / 10);
  for (const key of ["a", "b"]) await cache.textures.get([key], async () => randomBytes(768 * 1024));
  assert.equal((await readdir(join(dir, "textures"))).length, 1);
  const reopened = new PreviewCache(dir, settings);
  assert.deepEqual(await reopened.meshes.get(["hull"], async () => assert.fail("mesh was evicted")), mesh);
  await reopened.setBudgets({ ...settings, textureMiB: 0 });
  assert.deepEqual(await readdir(join(dir, "textures")), []);
  await reopened.textures.get(["off"], async () => Buffer.from("pixels"));
  assert.deepEqual(await readdir(join(dir, "textures")), []);
  assert.deepEqual(await readdir(join(dir, "meshes")), [name]);
});
