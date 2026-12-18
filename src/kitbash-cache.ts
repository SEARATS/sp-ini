import {createHash,randomUUID} from "node:crypto";
import {mkdir,readFile,rename,unlink,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";
import {gzip,gunzip} from "node:zlib";
import type {KitLibrary,KitInventory} from "./kitbash-inventory";
import type {CardBlur} from "./preview-blur";

type Snapshots={library:KitLibrary;inventory:KitInventory;"cards-v3":[string,CardBlur][]};
const compress=promisify(gzip),decompress=promisify(gunzip);

// Unit tabs share the packed INI list. The much larger raw inventory is
// read only for tabs or sorts that use it. Never persist rendered PNGs.
export class BrowserCache {
  private directory:string;
  private pending=new Map<string,Promise<void>>();
  private cards=new Map<string,CardBlur>();
  private dirty=false;
  private timer?:NodeJS.Timeout;
  readonly ready:Promise<void>;

  constructor(root:string,scope:unknown[]) {
    this.directory=join(root,"kitbash-v1",createHash("sha256").update(JSON.stringify(scope)).digest("hex"));
    this.ready=this.read("cards-v3").then(rows=>{
      if (Array.isArray(rows)) for (const row of rows) {
        if (Array.isArray(row) && typeof row[0]==="string" && Array.isArray(row[1]) &&
          row[1].length===6 && typeof row[1][0]==="string" && row[1][0].length===166 && row[1].slice(1).every(Number.isFinite))
          this.cards.set(row[0],row[1]);
      }
    });
  }

  async read<K extends keyof Snapshots>(key:K):Promise<Snapshots[K]|undefined> {
    try {
      const bytes=await readFile(join(this.directory,key));
      const value=JSON.parse((await decompress(bytes,{maxOutputLength:96*1024*1024})).toString("utf8"));
      const fields=key==="library" ? ["donors","rows","assemblies"] : key==="inventory" ? ["groups"] : [];
      if (key==="inventory" && (!value?.metrics || typeof value.metrics!=="object")) return;
      if (fields.every(f=>Array.isArray(value?.[f]))) return value;
    } catch { /* A missed snapshot just uses the live catalog. */ }
  }

  write<K extends keyof Snapshots>(key:K,value:Snapshots[K]) {
    const previous=this.pending.get(key) ?? Promise.resolve();
    const work=previous.then(async()=>{
      const file=join(this.directory,key),temp=file+"."+randomUUID();
      try {
        const bytes=await compress(JSON.stringify(value),{level:1});
        await mkdir(this.directory,{recursive:true});
        await writeFile(temp,bytes);
        await rename(temp,file);
      } catch {await unlink(temp).catch(()=>{});}
    });
    this.pending.set(key,work);
    return work;
  }

  hashes() { return [...this.cards]; }

  remember(id:string,hash:CardBlur,approximate:boolean) {
    const previous=this.cards.get(id);
    if (previous && (approximate || previous.every((v,i)=>v===hash[i]))) return;
    this.cards.delete(id);
    if (this.cards.size>=8192) this.cards.delete(this.cards.keys().next().value);
    this.cards.set(id,hash);
    this.dirty=true;
    this.timer??=setTimeout(()=>void this.flush(),2000);
  }

  async flush() {
    clearTimeout(this.timer);
    this.timer=undefined;
    if (!this.dirty) return;
    this.dirty=false;
    await this.write("cards-v3",this.hashes());
  }
}
