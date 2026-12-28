import * as vscode from "vscode";
import {realpath} from "node:fs/promises";
import {isAbsolute,relative,sep} from "node:path";
import {parse} from "./ini";
import {graphData} from "./campaign-graph";
import {unitStamp} from "./campaign-units";
import {editFormation,formations,waveConfig,type Formation} from "./campaign-waves";

type Request={version:number;choice?:string;operation:"read"|"edit"|"create"|"save"|"source";stamp?:string;create?:boolean;preset?:Formation;id?:string};
export async function waveEditor(campaign:vscode.TextDocument,msg:Request,language:string,locked:(doc:vscode.TextDocument)=>Promise<boolean>) {
  const data=parse(campaign.getText()),config=waveConfig(data);
  const {name:choice,file}=config.files.find(f=>f.name===(msg.choice??config.defaultChoice))??config.files[0];
  const dir=vscode.Uri.joinPath(campaign.uri,"..");
  const readOnly=await locked(campaign)||!!graphData(data).notice;
  function current() {
    if(campaign.isClosed||msg.version!==campaign.version)throw Error("Campaign changed. Refresh reinforcements.");
  }
  // Only follow INIs named in this campaign. Never accept a webview-supplied path.
  async function resolve(path:string) {
    const parts=path.replaceAll("\\","/").split("/");
    if(dir.scheme!=="file"||!/\.ini$/i.test(path)||parts.some(s=>!s||s===".."||s==="."||s.includes(":")))
      throw Error("Choose an INI inside the campaign folder.");
    const uri=vscode.Uri.joinPath(dir,...parts);
    const exists=await vscode.workspace.fs.stat(uri).then(()=>true,e=>{if(e.code==="FileNotFound")return false;throw e;});
    const target=await realpath(exists?uri.fsPath:vscode.Uri.joinPath(uri,"..").fsPath);
    const rel=relative(await realpath(dir.fsPath),target);
    if(isAbsolute(rel)||rel===".."||rel.startsWith(".."+sep)||exists&&target===await realpath(campaign.uri.fsPath))
      throw Error("Choose a separate INI inside the campaign folder.");
    return {uri,exists};
  }
  const base={choice,file,locked:readOnly,missing:false,dirty:false,presets:[] as Formation[],stamp:"",problem:""};
  if(!file)return {...base,problem:"Set a formations file in campaign settings to author presets."};
  const {uri,exists}=await resolve(file);
  if(!exists) {
    if(msg.operation!=="create")return {...base,missing:true,problem:"Missing formations file · "+file};
    current();
    if(readOnly)throw Error("Campaign is read-only.");
    const edit=new vscode.WorkspaceEdit();
    edit.createFile(uri,{overwrite:false,ignoreIfExists:false});
    if(!await vscode.workspace.applyEdit(edit))throw Error("Could not create formations file.");
  }
  const doc=await vscode.workspace.openTextDocument(uri);
  const blocked=readOnly||await locked(doc)||!!parse(doc.getText()).modifiers.length;
  current();
  if(msg.operation==="edit"||msg.operation==="save") {
    if(blocked)throw Error("Formations are read-only.");
    if(doc.isClosed||msg.stamp!==unitStamp(parse(doc.getText())))throw Error("Formations changed. Refresh before editing.");
    if(msg.operation==="save") {
      if(!await doc.save())throw Error("Could not save "+file+".");
    } else {
      const text=editFormation(doc.getText(),msg.preset,!!msg.create);
      const edit=new vscode.WorkspaceEdit();
      edit.replace(uri,new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),text);
      if(!await vscode.workspace.applyEdit(edit))throw Error("Could not update "+file+".");
    }
  }
  const source=parse(doc.getText());
  if(msg.operation==="source") {
    const line=source.sections.find(s=>s.name.toLowerCase()===("force_preset_"+msg.id).toLowerCase())?.line??0;
    await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.Beside,preview:true,selection:new vscode.Range(line,0,line,0)});
  }
  let local=parse("");
  if(config.localization)try {
    const ref=await resolve(config.localization);
    if(ref.exists)local=parse((await vscode.workspace.openTextDocument(ref.uri)).getText());
  } catch { /* Optional labels fall back to preset IDs. */ }
  return {...base,locked:blocked,dirty:doc.isDirty,stamp:unitStamp(source),presets:formations(source,local,language)};
}
export type WaveState=Awaited<ReturnType<typeof waveEditor>>;
