import * as vscode from "vscode";
import {basename} from "node:path";
import type {Receipt,SavedFiles} from "./companion-status";
import {gameProblems} from "./companion-problems";

interface ReloadItem extends vscode.QuickPickItem {receipt?:Receipt;error?:string}

export async function showReloads(heartbeat:string,files:SavedFiles){
  const items:ReloadItem[]=[];
  for(const receipt of files.results){
    const failed=receipt.outcome==="failed",name=basename(receipt.path);
    const time=new Date(receipt.completed).toLocaleTimeString();
    const errors=[...new Set(receipt.errors?.filter(Boolean))];
    const status=failed?"Failed":errors.length?"Reloaded with errors":"Reloaded";
    const icon=failed?"error":errors.length?"warning":"check";
    const path=vscode.workspace.asRelativePath(vscode.Uri.file(receipt.path));
    for(const error of errors.length?errors:[undefined]){
      const detail=error||receipt.message||path;
      items.push({receipt,error,label:"$("+icon+") "+name,description:status+" · "+time+" · "+path,
        detail:detail.replace(/<\/?(?:b|i|color)(?:=[^>]*)?>/gi,"").replace(/\s+/g," ")});
    }
  }
  const tip=heartbeat==="offline"?"Start Sea Power with the Hotreload companion enabled.":
    heartbeat==="stale"?"No recent heartbeat. Check the game and Player.log.":
    heartbeat.endsWith(" · idle")?"Open a unit in the Encyclopedia to begin.":"Save a watched local file to see its result.";
  const empty=!items.length;
  items.push({label:"$(book) Open testing guide",detail:empty?tip:"Hotreload setup and troubleshooting"});
  const picked=await vscode.window.showQuickPick(items,{title:"Sea Power Hotreload · "+heartbeat,
    placeHolder:empty?"No matching saves in this session":"Filter by file or game message",
    matchOnDetail:true,matchOnDescription:true});
  if(!picked)return;
  const receipt=picked.receipt;
  if(!receipt)return vscode.commands.executeCommand("seapower-ini.openManual","manual/testing.md");
  // Only files saved by this editor reach the picker. Never follow paths inside a game error.
  if(!files.results.includes(receipt))return vscode.window.showInformationMessage("This reload result expired.");
  const uri=vscode.Uri.file(receipt.path);
  try {
    const doc=await vscode.workspace.openTextDocument(uri);
    const stat=await vscode.workspace.fs.stat(uri);
    const changed=doc.isDirty||Math.floor(stat.mtime)!==receipt.modified;
    const [problem]=changed||!/[.]ini$/i.test(receipt.path)?[]:gameProblems(
      picked.error?{...receipt,errors:[picked.error]}:receipt,doc.getText());
    await vscode.window.showTextDocument(doc,{selection:problem?doc.lineAt(problem.line).range:undefined});
    if(changed)vscode.window.setStatusBarMessage("File changed since reload. Showing the latest version.",5000);
  }catch{
    void vscode.window.showWarningMessage("Could not open "+basename(receipt.path)+" for this reload.");
  }
}
