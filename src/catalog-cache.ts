import {randomUUID} from "node:crypto";
import * as fs from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";
import {serialize,deserialize} from "node:v8";
import {gzip,gunzip} from "node:zlib";
import {parse} from "./ini";

const compress=promisify(gzip),decompress=promisify(gunzip);
const pathKey=(file:string)=>process.platform==="win32"?file.toLowerCase():file;
type Entry={stamp:string;doc:ReturnType<typeof parse>;size:number};
// Retain parse results only. Source ranks, exclusions and all derived indexes
// are reapplied in discovery order even when the document is unchanged.
export class CatalogCache {
  private entries=new Map<string,Entry>();
  private loaded=false;
  private dirty=false;
  private bytes=0;
  private readonly path:string;
  hits=0;
  misses=0;
  constructor(private directory?:string, private limit=16*1024*1024) {
    // Bump when the parsed INI representation changes.
    if (directory) this.path=join(directory,"ini-docs-v2.gz");
  }

  async begin(paths:Set<string>) {
    this.hits=this.misses=0;
    if (!this.loaded && this.path) {
      this.loaded=true;
      try {
        const data=deserialize(await decompress(await fs.readFile(this.path),{maxOutputLength:this.limit*24}));
        if (data instanceof Map) {
          for (const [key,entry] of data) {
            if (!paths.has(key) || !Array.isArray(entry?.doc?.entries) || !Array.isArray(entry.doc.sections) ||
                !Number.isSafeInteger(entry.size) || entry.size<0 || this.bytes+entry.size>this.limit) continue;
            this.entries.set(key,entry);
            this.bytes+=entry.size;
          }
          this.dirty=this.entries.size!==data.size;
        }
      } catch { /* Missing or incompatible snapshots are cache misses. */ }
    }
    for (const [key,entry] of this.entries) if (!paths.has(key)) {
      this.entries.delete(key);
      this.bytes-=entry.size;
      this.dirty=true;
    }
  }

  private changed?:Set<string>;
  private lastFullCheck=Date.now();
  // Only trust unchanged paths after a full pass in this process.
  useChanges(paths?:Set<string>) {
    clearTimeout(this.timer);
    // Periodically reconcile on the next rebuild in case a watcher missed a change.
    this.changed=this.loaded && paths && Date.now()-this.lastFullCheck<300_000 ? new Set([...paths].map(pathKey)) : undefined;
    if (!this.changed) this.lastFullCheck=Date.now();
  }

  async read(full:string) {
    const old=this.entries.get(full);
    if (old && this.changed && !this.changed.has(pathKey(full))) {
      this.hits++;
      return old.doc;
    }
    const stat=await fs.stat(full,{bigint:true}).catch(()=>undefined);
    const stamp=stat && [stat.size,stat.mtimeNs,stat.ctimeNs,stat.ino].join("/");
    if (old && !this.changed && stamp && old.stamp===stamp) {
      this.hits++;
      return old.doc;
    }
    if (old) {
      this.entries.delete(full);
      this.bytes-=old.size;
      this.dirty=true;
    }
    this.misses++;
    const text=await fs.readFile(full,"utf8").catch(()=>undefined);
    if (text===undefined) return;
    const doc=parse(text);
    const size=Buffer.byteLength(text)+256;
    if (stamp && size+this.bytes<=this.limit) {
      this.entries.set(full,{stamp,doc,size});
      this.bytes+=size;
      this.dirty=true;
    }
    return doc;
  }

  private timer:ReturnType<typeof setTimeout>;
  private writing=Promise.resolve();
  scheduleSave() {
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>void this.save(),1200);
    this.timer.unref();
  }

  // A partially rebuilt catalog must not replace the last complete snapshot.
  close(indexing:boolean) {
    clearTimeout(this.timer);
    return indexing ? this.writing : this.save();
  }

  save() {
    clearTimeout(this.timer);
    return this.writing=this.writing.then(()=>this.flush());
  }

  private async flush() {
    if (!this.path || !this.dirty) return;
    const temp=this.path+"."+randomUUID()+".tmp";
    try {
      this.dirty=false;
      const payload=await compress(serialize(this.entries),{level:1});
      await fs.mkdir(this.directory,{recursive:true});
      await fs.writeFile(temp,payload);
      await fs.rename(temp,this.path);
    } catch { this.dirty=true;await fs.unlink(temp).catch(()=>{}); }
  }
}
