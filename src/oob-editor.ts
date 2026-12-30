import * as vscode from "vscode";
import {editRosterFormation,rosterFormations,rosterScales,type RosterFormation} from "./roster-formations";
import {realpath,open} from "node:fs/promises";
import {dirname} from "node:path";
import {parse} from "./ini";
import {graphData} from "./campaign-graph";
import {unitStamp} from "./campaign-units";
import {editOob,linkOob,newOob,oobFiles,orderOfBattle,type OobRole,type OobEdit,type OobStyle} from "./campaign-oob";

type Request={operation:"read"|"create"|"link"|"edit"|"source"|"save";file:string;version:number;stamp?:string;
  player?:string;enemy?:string;style?:OobStyle;role?:OobRole;edit?:OobEdit;formation?:RosterFormation;addFormation?:boolean};
const filename=(name:string)=>typeof name==="string"&&/^[\w-][\w .-]*\.ini$/i.test(name)&&!/^(campaign\.ini$|unit_roster_descriptions_)/i.test(name);
const range=(doc:vscode.TextDocument)=>new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length));

// Discover unassigned rosters with custom names without parsing the campaign's other INIs.
async function looksLikeRoster(uri:vscode.Uri) {
  try {
    const handle=await open(uri.fsPath,"r");
    try {
      const chunk=Buffer.alloc(2048);
      const {bytesRead}=await handle.read(chunk);
      return /^\s*\[(?:Allowed(?:Vessels|Aircraft|Helicopters|Submarines)|Surface\w+_\w+|SubmarinesPersistent_\w+|(?:Aircraft|Helicopters)Reusable_\w+)\]/im.test(chunk.toString("utf8",0,bytesRead));
    } finally {await handle.close();}
  } catch {return false;}
}

export async function handleOob(campaign:vscode.TextDocument,msg:Request,locked:(doc:vscode.TextDocument)=>Promise<boolean>) {
  const dir=vscode.Uri.joinPath(campaign.uri,".."),data=parse(campaign.getText());
  const refs=oobFiles(data),op=msg.operation;
  const readOnly=await locked(campaign)||!!graphData(data).notice;
  function current() {
    if(campaign.isClosed||msg.version!==campaign.version)throw Error("Campaign changed. Refresh the roster.");
    if(readOnly)throw Error("This campaign is read-only.");
  }
  if(campaign.uri.scheme!=="file")throw Error("Open a local campaign to use the roster editor.");
  const files:string[]=[];
  const entries=await vscode.workspace.fs.readDirectory(dir);
  for(const [name,type] of entries) {
    if(type!==vscode.FileType.File||!filename(name))continue;
    if([refs.player,refs.opfor].some(ref=>ref.toLowerCase()===name.toLowerCase())||
      (/(?:roster|orbat|oob)/i.test(name)&&!/description/i.test(name))||await looksLikeRoster(vscode.Uri.joinPath(dir,name)))files.push(name);
  }
  files.sort();
  const file=op==="create"?msg.file:files.find(f=>f===msg.file)??(op==="read"?files.find(f=>f.toLowerCase()===refs.player.toLowerCase())??files[0]:undefined);
  const eol=campaign.eol===vscode.EndOfLine.CRLF?"\r\n":"\n";
  if(op==="create") {
    if(!filename(file))throw Error("Use a local .ini filename with letters, numbers, spaces, underscores or hyphens.");
    const target=vscode.Uri.joinPath(dir,file);
    if(vscode.workspace.textDocuments.some(d=>d.uri.fsPath.toLowerCase()===target.fsPath.toLowerCase())||
      entries.some(([name])=>name.toLowerCase()===file.toLowerCase()))throw Error("This filename is already in use.");
    const empty=newOob(msg.player,msg.enemy,eol,msg.style),edit=new vscode.WorkspaceEdit();
    if(msg.edit&&!orderOfBattle(parse(empty)).groups.some(g=>g.section===msg.edit.section))throw Error("Choose a section in this roster.");
    const text=msg.edit?editOob(empty,{...msg.edit,add:true}):empty;
    edit.createFile(target,{contents:Buffer.from(text),overwrite:false,ignoreIfExists:false});
    current();
    if(!await vscode.workspace.applyEdit(edit))throw Error("Could not create "+file+".");
    files.push(file);
  }
  if(!file) {
    if(op!=="read")throw Error("Select a campaign roster first.");
    return {files,refs,readOnly};
  }
  const uri=vscode.Uri.joinPath(dir,file);
  if(dirname(await realpath(uri.fsPath))!==await realpath(dir.fsPath))throw Error("Choose a file inside the campaign.");
  const doc=await vscode.workspace.openTextDocument(uri);
  const lockedFile=readOnly||await locked(doc);
  const prior=parse(doc.getText());
  if(op==="source")await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.Beside,preview:true});
  if(op==="link"||op==="edit"||op==="save") {
    current();
    if(doc.isClosed||msg.stamp!==unitStamp(prior))throw Error("Roster changed. Refresh before continuing.");
    if(!orderOfBattle(prior).groups.length||prior.modifiers.length)throw Error("Open this roster in source to edit it.");
    if(op!=="link"&&lockedFile)throw Error("This roster is read-only.");
    if(op==="save") {
      if(!await doc.save())throw Error("Could not save "+file+".");
    } else {
      const target=op==="link"?campaign:doc;
      const text=op==="link"?linkOob(data,file,msg.role,eol):
        msg.formation?editRosterFormation(doc.getText(),msg.formation,msg.addFormation===true):editOob(doc.getText(),msg.edit);
      if(text!==target.getText()) {
        const edit=new vscode.WorkspaceEdit();
        edit.replace(target.uri,range(target),text);
        if(!await vscode.workspace.applyEdit(edit))throw Error("Could not update "+target.fileName+".");
      }
    }
  }
  const next=parse(doc.getText());
  return {file,files,refs:oobFiles(parse(campaign.getText())),readOnly,locked:lockedFile||!!next.modifiers.length,
    stamp:unitStamp(next),dirty:doc.isDirty,battle:orderOfBattle(next),
    formations:rosterFormations(next),scales:rosterScales(data)};
}

export type OobState=Awaited<ReturnType<typeof handleOob>>;
