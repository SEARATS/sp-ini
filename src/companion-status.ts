import {readFile} from "node:fs/promises";
import {join} from "node:path";

export function companionStatus(text:string, now=Date.now()) {
  const match=/^1\t(\d+\.\d+\.\d+)\t(\d{13})\t(idle|watching|reloaded|failed|closed)$/.exec(text);
  if (!match || match[3]==="closed") return "offline";
  const age=now-Number(match[2]);
  if (age < -5000 || age > 20000) return "stale";
  return match[1]+" · "+match[3];
}

export async function readCompanionStatus() {
  if (!process.env.LOCALAPPDATA) return "offline";
  try {
    return companionStatus(await readFile(join(process.env.LOCALAPPDATA,"SeaPowerHotreload","status.tsv"),"utf8"));
  } catch { return "offline"; }
}
