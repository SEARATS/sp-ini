import {createHash} from "node:crypto";
import {tmpdir} from "node:os";
import {join} from "node:path";

export function pipeName(token:string) {
  const name="sp-ini-"+createHash("sha256").update(token).digest("hex").slice(0,32);
  return process.platform==="win32" ? "\\\\.\\pipe\\"+name : join(tmpdir(),name);
}
