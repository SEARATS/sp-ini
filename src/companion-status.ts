import {readFile} from "node:fs/promises";
import {join} from "node:path";

export function companionStatus(text:string, now=Date.now()) {
  const match=/^1\t(\d+\.\d+\.\d+)\t(\d{13})\t(idle|watching|reloaded|failed|closed)$/.exec(text);
  if (!match || match[3]==="closed") return "offline";
  const age=now-Number(match[2]);
  if (age < -5000 || age > 20000) return "stale";
  return match[1]+" · "+match[3];
}

export type Receipt = {path:string;modified:number;completed:number;outcome:"failed"|"reloaded";message:string;errors?:string[]};
export type Snapshot = {state:string;session?:string;recent?:Receipt[]};

export function snapshot(heartbeat:string, data:string, now=Date.now()):Snapshot {
  const state=companionStatus(heartbeat,now);
  if (state==="offline" || state==="stale" || state.endsWith(" · idle")) return {state};
  try {
    const {timestamp,session,recent}=JSON.parse(data);
    // Two atomic file replacements can straddle a poll. Never pair different writes.
    if (timestamp!==Number(heartbeat.split("\t")[2]) || typeof session!=="string" || !/^[0-9a-f]{32}$/.test(session)
      || !Array.isArray(recent) || recent.length>64) return {state};
    return {state,session,recent:recent.filter(r=>r && typeof r.path==="string"
      && Number.isSafeInteger(r.modified) && Number.isSafeInteger(r.completed) && r.completed<=timestamp
      && ["failed","reloaded"].includes(r.outcome) && typeof r.message==="string" && r.message.length<=500
      && (r.errors===undefined || (Array.isArray(r.errors) && r.errors.length<=12
        && r.errors.every(e=>typeof e==="string" && e.length<=500))))};
  } catch { return {state}; }
}

export async function readCompanionStatus():Promise<Snapshot> {
  if (!process.env.LOCALAPPDATA) return {state:"offline"};
  const dir=join(process.env.LOCALAPPDATA,"SeaPowerHotreload");
  try {
    const [heartbeat,data]=await Promise.all([readFile(join(dir,"status.tsv"),"utf8"),
      readFile(join(dir,"results.json"),"utf8").catch(()=>"")]);
    return snapshot(heartbeat,data);
  } catch { return {state:"offline"}; }
}

const key=(path:string)=>path.replaceAll("/","\\").toLowerCase();
export class SavedFiles {
  private session?:string;
  private history:Receipt[]=[];
  get results():readonly Receipt[]{return this.history;}
  private pending=new Map<string,{session:string;path:string;modified:number;saved:number}>();
  save(session:string,path:string,modified:number,saved=Date.now()) {
    this.pending.set(key(path),{session,path,modified:Math.floor(modified),saved});
  }
  collect(frame:Snapshot,now=Date.now()) {
    if(frame.session!==this.session){this.history=[];this.session=frame.session;}
    const matches:Receipt[]=[];
    for (const [id,save] of this.pending) {
      if (now-save.saved>60000 || (frame.session && frame.session!==save.session)
        || frame.state==="offline" || frame.state==="stale" || frame.state.endsWith(" · idle")) {
        this.pending.delete(id);
        continue;
      }
      const receipt=frame.recent?.find(r=>key(r.path)===id && r.modified===save.modified && r.completed>=save.saved);
      if (receipt && frame.session===save.session) {
        // Use the path from VS Code, never open a path supplied by the companion.
        matches.push({...receipt,path:save.path});
        this.pending.delete(id);
      }
    }
    if(matches.length)this.history=[...matches,...this.history].sort((a,b)=>b.completed-a.completed).slice(0,32);
    return matches;
  }
}
