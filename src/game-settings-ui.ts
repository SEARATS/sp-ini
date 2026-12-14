import * as vscode from "vscode";
import {readFile} from "node:fs/promises";
import {watchFile,unwatchFile} from "node:fs";
import * as path from "node:path";
import {manualDefaults,readGameSettings,type GameSettings} from "./game-settings";
import {roots} from "./roots";

export async function gameSettingsController() {
  let value=manualDefaults,revision=0;
  const changed=new vscode.EventEmitter<void>(), watched=new Map<string,()=>void>();
  async function refresh() {
    const request=++revision,config=vscode.workspace.getConfiguration("seapowerIni");
    const manual={...manualDefaults,...config.get<Partial<GameSettings>>("gameSettings")};
    const files:string[]=[];
    if (config.get("syncSettingsWithGame",false)) {
      const directory=config.get<string>("gameDirectory") || process.env.SEA_POWER_DIR;
      const original=directory ? path.join(directory,"Sea Power_Data/StreamingAssets/original") :
        (await roots({search:{localMods:false,userMods:false,installedMods:false,workshop:false}},[])).find(r=>r.source==="Vanilla")?.dir;
      files.push(original && path.join(original,"config.ini"),config.get<string>("gameUserSettingsFile") ||
        (process.env.USERPROFILE && path.join(process.env.USERPROFILE,"AppData/LocalLow/Triassic Games/Sea Power/usersettings.ini")));
    }
    const read=(file:string)=>file && readFile(file,"utf8").catch(()=>undefined);
    const [realism,user]=await Promise.all(files.map(read));
    if (request!==revision) return;
    for (const [file,callback] of watched) if (!files.includes(file)) { unwatchFile(file,callback); watched.delete(file); }
    for (const file of files) if (file && !watched.has(file)) {
      const callback=()=>{void refresh();};
      watchFile(file,{persistent:false,interval:1500},callback);
      watched.set(file,callback);
    }
    value=readGameSettings(manual,realism,user);
    changed.fire();
  }
  const listener=vscode.workspace.onDidChangeConfiguration(e=>{
    if (["syncSettingsWithGame","gameSettings","gameDirectory","gameUserSettingsFile"].some(key=>e.affectsConfiguration("seapowerIni."+key))) void refresh();
  });
  await refresh();
  return {get value(){return value;},onChange:changed.event,dispose(){
    revision++; listener.dispose(); changed.dispose();
    for (const [file,callback] of watched) unwatchFile(file,callback);
  }};
}
