import {execFile} from "node:child_process";
import {isAbsolute,relative,dirname} from "node:path";

export function screenshotTemplate(unit="usn_ddg_kidd",aircraft=false) {
  return `# Save as screenshots.ini and run Bake Screenshots in Game.
# Use the unit INI filename without .ini. Variant is zero-based.
[ScreenshotDefaults]
Unit=${unit}
Variant=0
Distance=${aircraft?45:240}
Up=${aircraft?0:10}
Fov=38
Frame=16:10
ShowHud=false
SettleFrames=16

[Screenshot.Bow]
Yaw=145
Pitch=14

[Screenshot.Broadside]
Yaw=90
Pitch=5

[Screenshot.Overhead]
Yaw=0
Pitch=85
Distance=${aircraft?55:320}
`;
}

type Batch={count:number,output:string};

export function bakeReply(stdout:string,stderr:string,parent:string):Batch {
  for (const text of [stdout,stderr]) {
    let reply;
    try { reply=JSON.parse(text); } catch { continue; }
    if (typeof reply?.error==="string") throw new Error(reply.error.slice(0,500));
    if (reply?.ok===true && reply.state==="baked" && Number.isInteger(reply.count) && reply.count>0 &&
        typeof reply.output==="string" && isAbsolute(reply.output) && relative(parent,dirname(reply.output))==="")
      return {count:reply.count,output:reply.output};
  }
  throw new Error("No completed screenshot batch. Check the CLI and Game Bridge versions.");
}

export function bakeScreenshots(cli:string,ini:string,parent:string,signal:AbortSignal):Promise<Batch|undefined> {
  if (!isAbsolute(cli) || !/\.exe$/i.test(cli)) throw new Error("Set an absolute path to seapower-cli.exe in Settings.");
  const args=["bake-screenshots","--ini",ini,"--output",parent,"--confirm","--format","json"];
  return new Promise((resolve,reject)=>{
    execFile(cli,args,{windowsHide:true,timeout:615000,encoding:"utf8",signal},(error,stdout,stderr)=>{
      if (signal.aborted) return resolve(undefined);
      if (error?.code==="ENOENT") return reject(new Error("Check the configured Sea Power CLI path."));
      try {
        const batch=bakeReply(stdout,stderr,parent);
        if (error) throw error;
        resolve(batch);
      } catch (e) { reject(e); }
    });
  });
}
