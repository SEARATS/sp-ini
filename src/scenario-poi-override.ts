import * as vscode from "vscode";
import {realpath} from "node:fs/promises";
import {dirname,basename,resolve} from "node:path";
import {campaignReadOnly} from "./campaign-editor";
import {referenceOrigin} from "./previews";
import {sitePosition,type ScenarioMap} from "./scenario-poi";
import type {Point} from "./scenario";

function imported(path:string) {
  return referenceOrigin(path,vscode.workspace.getConfiguration("seapowerIni").get<string[]>("workshopDirectories",[]));
}
async function localFile(uri:vscode.Uri,create=false) {
  if(uri.scheme!=="file"||imported(uri.fsPath))return false;
  // Also guard links through a workspace into an imported directory.
  try {return !imported(await realpath(create?dirname(uri.fsPath):uri.fsPath));}
  catch {return false;}
}

// Resolve on the host. The webview can only point at an existing map marker
// and supply coordinates. It cannot choose a write path or send INI text.
export async function prepareSite(map:ScenarioMap,layerUri:string,id:string,scenario:vscode.Uri) {
  if(!vscode.workspace.isTrusted)throw Error("Trust the workspace to edit local layers.");
  const layer=map?.layers.find(l=>l.uri===layerUri),point=layer?.points.find(p=>p.name===id);
  if(!point||!/^campaigns\/[\w .-]+\.ini$/i.test(layer.target))throw Error("Choose a site in a campaigns layer.");
  const target=layer.target;
  const candidates=map.layers.filter(l=>!l.vanilla&&l.target===target&&(l===layer||l.extendsTarget));
  candidates.sort((a,b)=>Number(b===layer)-Number(a===layer));
  for(const candidate of candidates) {
    const uri=vscode.Uri.parse(candidate.uri);
    if(!await localFile(uri)||uri.fsPath===scenario.fsPath)continue;
    const doc=await vscode.workspace.openTextDocument(uri);
    if(await campaignReadOnly(doc))continue;
    const version=doc.version;
    sitePosition(doc.getText(),target,id,point,candidate.extendsTarget);
    return {uri,id,create:false,async apply(value:Point) {
      if(!vscode.workspace.isTrusted||!await localFile(uri)||await campaignReadOnly(doc))throw Error("The layer is read-only.");
      if(doc.isClosed||doc.version!==version)throw Error("Layer changed. Reopen the site to review the current location.");
      const text=doc.getText();
      return {doc,text,next:sitePosition(text,target,id,value,candidate.extendsTarget)};
    }};
  }
  const root=vscode.workspace.getWorkspaceFolder(scenario)?.uri??vscode.workspace.workspaceFolders?.[0]?.uri;
  const uri=await vscode.window.showSaveDialog({title:"Create a local override for ["+id+"]",filters:{"New location layer":["ini"]},
    defaultUri:root&&vscode.Uri.joinPath(root,target.slice(0,-4)+"_extend.ini")});
  if(!uri)return;
  if(!/\.ini$/i.test(uri.fsPath)||basename(dirname(uri.fsPath)).toLowerCase()!=="campaigns"||
    resolve(uri.fsPath)===resolve(scenario.fsPath)||!await localFile(uri,true))throw Error("Choose a new INI in a local mod's campaigns folder.");
  if(await vscode.workspace.fs.stat(uri).then(()=>true,()=>false))throw Error("Choose a new filename. Existing files will not be replaced.");
  return {uri,id,create:true,async apply(value:Point) {
    if(!vscode.workspace.isTrusted||!await localFile(uri,true))throw Error("Select a writable local folder.");
    return {doc:undefined,text:"",next:sitePosition("#!extend "+target+"\n\n# Points of interest\n",target,id,value,true)};
  }};
}
