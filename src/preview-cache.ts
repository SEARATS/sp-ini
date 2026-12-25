import { ResourceRegistry } from "./resource-registry";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { deserialize, serialize } from "node:v8";
import { gzip, gunzip } from "node:zlib";

const compress = promisify(gzip);
const decompress = promisify(gunzip);
const entryName = /^[0-9a-f]{64}$/;
const MiB = 1024 * 1024;
export interface PreviewCacheSettings { meshMiB?: number; textureMiB?: number }

function bytes(value?: number) {
  return (Number.isSafeInteger(value) && value >= 0 ? value : 256) * MiB;
}

export class AssetCache {
  get enabled() { return !!this.directory && this.budget>0; }
  private memory = new Map<string, { value: unknown; size: number }>();
  private memorySize = 0;
  private free = 0;
  private reconcile:ReturnType<typeof setTimeout>;
  private maintenance = Promise.resolve();

  constructor(private directory: string, private budget: number) {}

  private trimMemory() {
    while (this.memorySize > this.budget / 4) {
      const oldest = this.memory.keys().next().value;
      this.memorySize -= this.memory.get(oldest).size;
      this.memory.delete(oldest);
    }
  }

  remember(name: string, value: unknown, size: number) {
    if (size > this.budget / 4) return;
    this.memorySize -= this.memory.get(name)?.size ?? 0;
    this.memory.delete(name);
    this.memory.set(name, { value, size });
    this.memorySize += size;
    this.trimMemory();
  }

  recall<T>(name:string):T | undefined {
    const hit=this.memory.get(name);
    if (!hit) return;
    this.memory.delete(name);
    this.memory.set(name,hit);
    return hit.value as T;
  }

  setBudget(budget: number) {
    this.budget = budget;
    this.trimMemory();
    return this.account(0, true);
  }

  private account(size: number, force = false) {
    if (!this.directory) return Promise.resolve();
    this.maintenance = this.maintenance.then(async () => {
      this.free -= size;
      if (this.free >= 0 && !force) return;
      const names = (await fs.readdir(this.directory)).filter(name => entryName.test(name));
      const files = await Promise.all(names.map(async name => {
        const file = join(this.directory, name);
        const stat = await fs.stat(file).catch(() => undefined);
        return { file, size: stat?.size ?? 0, time: stat?.mtimeMs ?? 0 };
      }));
      let total = files.reduce((sum, item) => sum + item.size, 0);
      // A full cache otherwise re-stats every file for each small new mesh.
      // Evict in batches, leaving room for writes on the rest of the page.
      const target = !force && total > this.budget
        ? Math.min(this.budget, Math.max(size, this.budget * 0.95)) : this.budget;
      for (const item of files.sort((a,b) => a.time - b.time)) {
        if (total <= target) break;
        if (await fs.unlink(item.file).then(() => true, () => false)) total -= item.size;
      }
      this.free = Math.max(0, this.budget - total);
    }).catch(() => { this.free = 0; });
    return this.maintenance;
  }

  async get<T>(key: unknown[], build: () => Promise<T>): Promise<T> {
    if (!this.directory || !this.budget) return build();
    const name = createHash("sha256").update(JSON.stringify(key)).digest("hex");
    const hit = this.recall<T>(name);
    if (hit !== undefined) return hit;
    const file = join(this.directory, name);
    try {
      const stored = await fs.readFile(file);
      const raw = stored[0] === 0x1f && stored[1] === 0x8b ? await decompress(stored) : stored;
      const value = deserialize(raw) as T;
      this.remember(name, value, raw.length);
      const now = new Date();
      void fs.utimes(file, now, now).catch(() => {});
      return value;
    } catch { /* Missing or damaged entries are regenerated. */ }
    const result = await build();
    if (result === undefined || !this.budget) return result;
    const temp = file + "." + randomUUID() + ".tmp";
    try {
      const raw = serialize(result);
      this.remember(name, result, raw.length);
      const packed = raw.length >= 256 ? await compress(raw, { level: 1 }) : raw;
      const stored = packed.length < raw.length ? packed : raw;
      if (stored.length > this.budget) return result;
      await fs.mkdir(this.directory, { recursive: true });
      await fs.writeFile(temp, stored);
      await fs.rename(temp, file);
      await this.account(stored.length);
      // Other windows write here too. Reconcile once after a burst of writes.
      clearTimeout(this.reconcile);
      this.reconcile=setTimeout(()=>void this.account(0,true),5000);
      this.reconcile.unref();
    } catch { /* Cache failures must not prevent rendering. */ }
    finally { await fs.unlink(temp).catch(() => {}); }
    return result;
  }
}

export class PreviewCache {
  readonly meshes: AssetCache;
  readonly textures: AssetCache;
  readonly resources: ResourceRegistry;
  constructor(readonly directory?: string, settings: PreviewCacheSettings = {}) {
    this.meshes = new AssetCache(directory && join(directory, "meshes"), bytes(settings.meshMiB));
    this.textures = new AssetCache(directory && join(directory, "textures"), bytes(settings.textureMiB));
    this.resources = new ResourceRegistry(directory,this.meshes,this.textures);
    if (directory) {
      void this.setBudgets(settings);
      // The original flat cache stored only a digest, without its asset type.
      void fs.readdir(directory).then(names => Promise.all(names.filter(name => entryName.test(name))
        .map(name => fs.unlink(join(directory, name)).catch(() => {})))).catch(() => {});
    }
  }

  async setBudgets(settings: PreviewCacheSettings = {}) {
    await Promise.all([this.meshes.setBudget(bytes(settings.meshMiB)), this.textures.setBudget(bytes(settings.textureMiB))]);
  }
}
