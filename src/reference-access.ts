import * as vscode from "vscode";
import * as path from "node:path";
import {isReferenceLocked,referenceGlob} from "./previews";

export function referenceLocked(uri:vscode.Uri) {
  const config=vscode.workspace.getConfiguration(undefined,uri);
  return uri.scheme==="file" && isReferenceLocked(uri.fsPath,config.get("seapowerIni.workshopDirectories",[]),config.get("files.readonlyExclude",{}));
}
export function requireWritableImport(uri:vscode.Uri) {
  if (referenceLocked(uri)) throw Error("This import is read-only. To edit it, change its access in Adjust Imports.");
}
export async function setImportAccess(dir:string,editable:boolean) {
  const config=vscode.workspace.getConfiguration(undefined,null),key="files.readonlyExclude",glob=referenceGlob(dir);
  const current={...config.inspect<Record<string,boolean>>(key)?.workspaceValue};
  for (const old of Object.keys(current)) if (old===glob || process.platform==="win32" && old.toLowerCase()===glob.toLowerCase()) delete current[old];
  current[glob]=editable;
  await config.update(key,current,vscode.ConfigurationTarget.Workspace);
}

export async function protectCustomWorkshopFolders() {
  if (!vscode.workspace.workspaceFolders?.length) return;
  const config=vscode.workspace.getConfiguration(undefined,null),key="files.readonlyInclude";
  const patterns={...config.inspect<Record<string,boolean>>(key)?.workspaceValue};
  let changed=false;
  for (const dir of config.get<string[]>("seapowerIni.workshopDirectories",[])) {
    if (!path.isAbsolute(dir) || /[\\/]workshop[\\/]content[\\/]1286220$/i.test(dir)) continue;
    const glob=referenceGlob(dir).replace(/\/\*\*$/,"/[0-9]*/**");
    if (patterns[glob]===undefined) {patterns[glob]=true;changed=true;}
  }
  if (changed) await config.update(key,patterns,vscode.ConfigurationTarget.Workspace);
}
