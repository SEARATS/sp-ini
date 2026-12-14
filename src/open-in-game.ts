import {execFile} from "node:child_process";
import {existsSync} from "node:fs";
import {isAbsolute,join} from "node:path";

// Only the development extension can opt into its own pinned CLI build.
export function gameCliPath(configured:string | undefined, developmentRoot?:string, exists=existsSync) {
  if (configured || !developmentRoot) return configured;
  const exe=join(developmentRoot,"external","sp-cli","artifacts","seapower-cli","seapower-cli.exe");
  return exists(exe) ? exe : undefined;
}

export function gameUnit(path:string) {
  const match=/(?:^|[\\/])(?:vessels|aircraft|land_units)[\\/]([^\\/]+)\.ini$/i.exec(path);
  const unit=match?.[1];
  if (unit && !/_(variants|squadrons)$/i.test(unit) && !/^[.\s-]|[\x00-\x1f]|\s$/.test(unit)) return unit;
}

export function gameReply(stdout:string,stderr:string) {
  for (const output of [stdout,stderr]) {
    try {
      const response=JSON.parse(output);
      if (typeof response?.error==="string") return {error:response.error};
      if (response?.ok===true && response.state==="unit-selected") return {ok:true};
    } catch { /* Unstructured CLI output is not confirmation. */ }
  }
  return {};
}

export function openInGame(cli:string, unit:string):Promise<void> {
  if (!isAbsolute(cli) || !/\.exe$/i.test(cli)) throw new Error("Set an absolute path to seapower-cli.exe in Settings.");
  const args=["encyclopedia","--unit",unit,"--confirm","--timeout","240","--format","json"];
  return new Promise((resolve,reject)=>{
    execFile(cli,args,{windowsHide:true,timeout:255000,encoding:"utf8"},(error,stdout,stderr)=>{
      const result=gameReply(stdout,stderr);
      if (!error && result?.ok===true) return resolve();
      const reason=error?.killed ? "Timed out. Check the game before retrying." :
        result.error || (error?.code==="ENOENT" ? "Check the configured Sea Power CLI path." : "No confirmation from Sea Power.");
      reject(new Error(String(reason).slice(0,400)));
    });
  });
}
