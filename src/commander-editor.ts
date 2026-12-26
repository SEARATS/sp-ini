import * as vscode from "vscode";
import {realpath} from "node:fs/promises";
import {dirname} from "node:path";
import {parse} from "./ini";
import {editIniSections} from "./scenario";
import {commanderFile,commanderGroups,editCommander,inlineCommander} from "./campaign-commander";
import {graphData} from "./campaign-graph";
import {unitStamp} from "./campaign-units";
import type {ConfigAction} from "./campaign-config";

type Request={operation:"read"|"edit"|"source"|"save"|"create"|"link";version:number;stamp?:string;change?:ConfigAction};
const replace=(edit:vscode.WorkspaceEdit,doc:vscode.TextDocument,text:string)=>
  edit.replace(doc.uri,new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),text);

export async function handleCommander(campaign:vscode.TextDocument,msg:Request,locked:(doc:vscode.TextDocument)=>Promise<boolean>) {
  if(campaign.uri.scheme!=="file")throw Error("Open a local campaign for commander settings.");
  const data=parse(campaign.getText()),ref=commanderFile(data),op=msg.operation;
  const file=ref||"commander_settings.ini",dir=vscode.Uri.joinPath(campaign.uri,"..");
  if(!/^[^\\/:*?"<>|\r\n]+\.ini$/i.test(file)||/^campaign\.ini$/i.test(file))throw Error("Use a separate .ini file in the campaign folder.");
  const entry=(await vscode.workspace.fs.readDirectory(dir)).find(([name])=>name.toLowerCase()===file.toLowerCase());
  const uri=vscode.Uri.joinPath(dir,entry?.[0]??file);
  if(entry&&(entry[1]!==vscode.FileType.File||dirname(await realpath(uri.fsPath))!==await realpath(dir.fsPath)))
    throw Error("Choose a commander file inside the campaign folder.");
  const readOnly=await locked(campaign)||!!graphData(data).notice;
  function current() {
    if(campaign.isClosed||msg.version!==campaign.version)throw Error("Campaign changed. Refresh commander settings.");
    if(readOnly)throw Error("This campaign is read-only.");
  }
  let separate=!!ref;
  const canLink=!ref&&!inlineCommander(data);
  if(op==="create"||op==="link") {
    if(!ref&&!canLink||op==="link"&&(!canLink||!entry)||op==="create"&&entry)throw Error("Refresh commander settings before continuing.");
    const edit=new vscode.WorkspaceEdit();
    if(op==="create") {
      const eol=campaign.eol===vscode.EndOfLine.CRLF?"\r\n":"\n";
      const initial=["[CommanderSettings]","","[OfficerRanks]","","[TaskForceRibbons]","","[MissionRewards]",""].join(eol);
      edit.createFile(uri,{contents:Buffer.from(initial),overwrite:false,ignoreIfExists:false});
    } else if(!inlineCommander(parse((await vscode.workspace.openTextDocument(uri)).getText())))throw Error("No commander sections in "+file+".");
    if(!ref)replace(edit,campaign,editIniSections(campaign.getText(),data,[{section:"TaskForceMode",key:"CommanderSettingsFile",value:file}]));
    current();
    if(!await vscode.workspace.applyEdit(edit))throw Error("Could not configure "+file+".");
    separate=true;
  } else if(ref&&!entry) {
    return {file,locked:readOnly,offer:"create" as const,missing:true};
  }
  const doc=separate?await vscode.workspace.openTextDocument(uri):campaign;
  const blocked=readOnly||await locked(doc)||!!parse(doc.getText()).modifiers.length;
  if(op==="source")await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.Beside,preview:true});
  if(op==="edit"||op==="save") {
    current();
    if(blocked)throw Error("These commander settings are read-only.");
    if(doc.isClosed||msg.stamp!==unitStamp(parse(doc.getText())))throw Error("Commander settings changed. Refresh before editing.");
    if(op==="save") {
      if(!await doc.save())throw Error("Could not save commander settings.");
    } else {
      const text=editCommander(doc.getText(),msg.change);
      const edit=new vscode.WorkspaceEdit();
      replace(edit,doc,text);
      if(!await vscode.workspace.applyEdit(edit))throw Error("Could not update commander settings.");
    }
  }
  const next=parse(doc.getText());
  return {file:separate?file:"campaign.ini",inline:!separate,locked:blocked,dirty:doc.isDirty,
    offer:!separate&&canLink?(entry?"link" as const:"create" as const):undefined,
    groups:commanderGroups(next),stamp:unitStamp(next)};
}
export type CommanderState=Awaited<ReturnType<typeof handleCommander>>;
