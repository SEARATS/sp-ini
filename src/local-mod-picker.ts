import * as vscode from "vscode";
import {randomBytes} from "node:crypto";
import {createLocalMod,initializeLocalGit,isModLandingFolder,localMods} from "./local-mods";
import type {SearchOptions} from "./roots";

export function registerLocalMods(context:vscode.ExtensionContext,settings:()=>SearchOptions) {
  const folders=vscode.workspace.workspaceFolders;
  const landing=folders?.length===1 && folders[0].uri.scheme==="file" && isModLandingFolder(folders[0].uri.fsPath);
  let current:vscode.WebviewPanel;
  let showCreation=false;
  function choose(creating=false) {
    showCreation=creating;
    if (current) {
      current.reveal();
      void current.webview.postMessage({type:"page",creating});
      return;
    }
    const dist=vscode.Uri.joinPath(context.extensionUri,"dist");
    const panel=current=vscode.window.createWebviewPanel("seapower-ini.localMods","Sea Power Projects",
      vscode.ViewColumn.Active,{enableScripts:true,localResourceRoots:[dist],retainContextWhenHidden:true});
    const web=panel.webview;
    const asset=(file:string)=>web.asWebviewUri(vscode.Uri.joinPath(dist,file));
    const nonce=randomBytes(18).toString("base64");
    panel.iconPath=vscode.Uri.joinPath(dist,"icon.png");
    let catalog:Awaited<ReturnType<typeof localMods>>;
    let busy=false;
    const browse=async(title:string)=>(await vscode.window.showOpenDialog({title,canSelectFolders:true,
      canSelectFiles:false,canSelectMany:false,openLabel:"Select folder"}))?.[0]?.fsPath;
    const messages=web.onDidReceiveMessage(async message=>{
      if (current!==panel) return;
      if (message.type==="manual") return vscode.commands.executeCommand("seapower-ini.openManual");
      if (busy) return;
      busy=true;
      try {
        if (message.type==="start" || message.type==="refresh") {
          if (message.type==="start") await web.postMessage({type:"page",creating:showCreation});
          catalog=await localMods(settings());
          await web.postMessage({type:"list",...catalog});
          return;
        }
        if (message.type==="location") {
          const dir=await browse("Choose a parent folder for the new mod");
          if (dir && catalog) {
            if (!catalog.gameFolders.includes(dir)) catalog.gameFolders.push(dir);
            await web.postMessage({type:"location",folders:catalog.gameFolders,index:catalog.gameFolders.indexOf(dir)});
          }
          return;
        }
        let dir:string;
        if (message.type==="browse") dir=await browse("Open a local mod");
        if (message.type==="open" && Number.isInteger(message.index)) dir=catalog?.mods[message.index]?.dir;
        if (message.type==="create" && typeof message.name==="string" && Number.isInteger(message.index)) {
          const parent=catalog?.gameFolders[message.index];
          if (!parent) throw Error("Choose a parent folder.");
          dir=await createLocalMod(parent,message.name,message.preset);
          if (message.git===true) {
            try {
              const git=vscode.extensions.getExtension<{enabled:boolean;getAPI(version:1):{git:{path:string}}}>("vscode.git");
              const binary=git?.isActive && git.exports.enabled ? git.exports.getAPI(1).git.path : undefined;
              await initializeLocalGit(dir,binary);
            } catch (error) {
              await vscode.window.showWarningMessage("Your mod was created, but Git initialization failed.",
                {modal:true,detail:error.code==="ENOENT" ? "Install Git to enable local version control." : error.message},
                {title:"Open mod",isCloseAffordance:true});
            }
          }
        }
        if (dir && current===panel) await vscode.commands.executeCommand("vscode.openFolder",vscode.Uri.file(dir),
          {forceNewWindow:!landing && Boolean(folders?.length)});
      } catch (error) {
        if (current===panel) await web.postMessage({type:"error",message:error.message});
      } finally {
        busy=false;
        if (current===panel) void web.postMessage({type:"ready"});
      }
    });
    panel.onDidDispose(()=>{messages.dispose();current=undefined;});
    web.html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${web.cspSource}; font-src ${web.cspSource}; style-src ${web.cspSource}; script-src 'nonce-${nonce}'">
    <link rel="stylesheet" href="${asset("codicon.css")}"><link rel="stylesheet" href="${asset("local-mod-viewer.css")}"></head>
    <body><main>
    <header><img src="${asset("icon.png")}" alt="" width="36" height="36"><strong>Sea Power INI</strong>
      <button id="manual"><i class="codicon codicon-book"></i>Manual</button>
    </header>
    <section id="library"${creating ? " hidden" : ""}>
      <div class="line"><h1>Local mods</h1><button id="browse"><i class="codicon codicon-folder-opened"></i>Open folder…</button></div>
      <div class="line"><input id="search" aria-label="Search local mods" type="search" placeholder="Search local mods">
      <button id="refresh" title="Refresh local mods" aria-label="Refresh local mods"><i class="codicon codicon-refresh"></i></button></div>
      <button class="row" id="new"><i class="codicon codicon-add"></i><strong>Create new local mod</strong><i class="codicon codicon-chevron-right"></i></button>
      <div id="results"></div><p id="notice" role="status">Finding local mods…</p>
    </section>
    <section id="creation"${creating ? "" : " hidden"}>
      <button id="back"><i class="codicon codicon-arrow-left"></i>Local mods</button>
      <h1>New local mod</h1>
      <form>
        <label for="name">Mod name</label>
        <input id="name" placeholder="e.g. Harbor Lights" maxlength="100" required autocomplete="off" aria-describedby="validation">
        <div id="validation" role="alert"></div>
        <label for="preset">Start with</label>
        <select id="preset" aria-describedby="contents">
          <option value="empty">Empty mod</option>
          <option value="scenario">Scenario · Outbound passage</option>
          <option value="campaign">Linear campaign · Day and night</option>
        </select>
        <p id="contents"></p>
        <label for="folder">Parent folder</label>
        <div class="line"><select id="folder"></select><button type="button" id="location">Browse…</button></div>
        <p id="destination"></p>
        <label class="git"><input type="checkbox" id="git">Initialize a Git repository</label>
        <div class="line actions"><button type="button" id="cancel">Cancel</button><button id="create" disabled>Create and open</button></div>
      </form>
    </section>
    <p id="error" role="alert"></p>
    </main><script nonce="${nonce}" src="${asset("local-mod-viewer.js")}"></script></body></html>`;
  }
  context.subscriptions.push(vscode.commands.registerCommand("seapower-ini.openLocalMod",()=>choose()),
    vscode.commands.registerCommand("seapower-ini.createLocalMod",()=>choose(true)),
    new vscode.Disposable(()=>current?.dispose()));
  if (landing && vscode.workspace.getConfiguration("seapowerIni").get("showModPicker",true)) choose();
}
