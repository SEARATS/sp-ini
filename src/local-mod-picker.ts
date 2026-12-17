import * as vscode from "vscode";
import {createLocalMod,isModLandingFolder,localMods,modNameError} from "./local-mods";
import type {SearchOptions} from "./roots";

export function registerLocalMods(context:vscode.ExtensionContext,settings:()=>SearchOptions) {
  const folders=vscode.workspace.workspaceFolders;
  const landing=folders?.length===1 && folders[0].uri.scheme==="file" && isModLandingFolder(folders[0].uri.fsPath);
  let active=false;
  async function choose() {
    if (active) return;
    active=true;
    try {
      const {gameFolders,mods}=await localMods(settings());
      const create={label:"$(add) Create New Local Mod…",dir:""};
      const browse={label:"$(folder-opened) Browse for Folder…",dir:""};
      const pick=await vscode.window.showQuickPick([create,browse,...mods.map(m=>({
        label:m.name,description:m.dir,dir:m.dir
      }))],{title:"Sea Power INI",placeHolder:"Open a local mod or create one",matchOnDescription:true});
      if (!pick) return;
      let dir=pick.dir;
      if (pick===create) {
        const parent=gameFolders.length===1 ? gameFolders[0] :
          gameFolders.length>1 ? await vscode.window.showQuickPick(gameFolders,{title:"Choose a Sea Power installation"}) :
          (await vscode.window.showOpenDialog({title:"Choose a parent folder for the new mod",canSelectFolders:true,
            canSelectFiles:false,canSelectMany:false,openLabel:"Use Folder"}))?.[0]?.fsPath;
        if (!parent) return;
        const name=await vscode.window.showInputBox({title:"New Sea Power Mod",prompt:"Create a mod folder and _info.ini in "+parent,
          placeHolder:"Mod name",validateInput:modNameError});
        if (!name) return;
        dir=await createLocalMod(parent,name);
      } else if (pick===browse) {
        dir=(await vscode.window.showOpenDialog({canSelectFolders:true,canSelectFiles:false,canSelectMany:false,
          title:"Open Local Mod",openLabel:"Open Mod"}))?.[0]?.fsPath;
      }
      if (dir) await vscode.commands.executeCommand("vscode.openFolder",vscode.Uri.file(dir),
        {forceNewWindow:!landing && Boolean(folders?.length)});
    } catch (error) {
      void vscode.window.showErrorMessage("Could not open the local mod. "+error.message);
    } finally { active=false; }
  }
  context.subscriptions.push(vscode.commands.registerCommand("seapower-ini.openLocalMod",choose));
  if (landing && vscode.workspace.getConfiguration("seapowerIni").get("showModPicker",true)) void choose();
}
