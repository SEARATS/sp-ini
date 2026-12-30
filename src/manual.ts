import * as vscode from "vscode";
import {randomBytes} from "node:crypto";

// Only open known tools. Never execute an arbitrary command from a link or a message.
const tools=new Map([
  ["settings",()=>vscode.commands.executeCommand("workbench.action.openSettings","@ext:searats.seapower-ini")],
  ["problems",()=>vscode.commands.executeCommand("workbench.actions.view.problems")],
  ...["createLocalMod","openLocalMod","newScenario","openMeshBrowser","adjustImports","missingRules","codeMods","openPois"]
    .map(id=>[id,()=>vscode.commands.executeCommand("seapower-ini."+id)] as const)
]);

export function registerManual(context:vscode.ExtensionContext) {
  const dist=vscode.Uri.joinPath(context.extensionUri,"dist");
  let panel:vscode.WebviewPanel;
  context.subscriptions.push(vscode.commands.registerCommand("seapower-ini.openManual",async(target?:unknown)=>{
    const topic=typeof target==="string"&&/^manual\/[\w-]+\.md(#[\w-]+)?$/.test(target)?target:"";
    if(panel){
      panel.reveal(panel.viewColumn);
      if(topic)await panel.webview.postMessage({topic});
      return;
    }
    const view=panel=vscode.window.createWebviewPanel("seapower-ini.manual","Sea Power INI Manual",
      vscode.window.tabGroups.activeTabGroup.activeTab?vscode.ViewColumn.Beside:vscode.ViewColumn.Active,
      {enableScripts:true,enableFindWidget:true,retainContextWhenHidden:true,localResourceRoots:[dist]});
    const web=view.webview;
    const asset=(file:string)=>web.asWebviewUri(vscode.Uri.joinPath(dist,file));
    const nonce=randomBytes(18).toString("base64");
    view.iconPath=vscode.Uri.joinPath(dist,"icon.png");
    const messages=web.onDidReceiveMessage(async msg=>{
      if(msg?.topic) await context.workspaceState.update("manual.topic",msg.topic);
      else if(tools.has(msg?.tool)) {
        if(!vscode.workspace.isTrusted && !["settings","problems"].includes(msg.tool)){
          void vscode.window.showInformationMessage("This tool requires a trusted workspace.");
          return;
        }
        try {await tools.get(msg.tool)();}
        catch(error){void vscode.window.showErrorMessage(error.message);}
      }
    });
    view.onDidDispose(()=>{messages.dispose();panel=undefined;});
    try {
      const pages=await vscode.workspace.fs.readFile(vscode.Uri.joinPath(dist,"manual.html"));
      if(view!==panel)return;
      const local=process.platform==="win32"&&!vscode.env.remoteName;
      web.html=`<!doctype html><html lang="en"><head>
        <meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https://raw.githubusercontent.com/SEARATS/sp-media/; style-src ${web.cspSource}; font-src ${web.cspSource}; script-src 'nonce-${nonce}'">
        <link rel="stylesheet" href="${asset("codicon.css")}"><link rel="stylesheet" href="${asset("manual-viewer.css")}">
        </head><body data-local="${local}" data-topic="${encodeURIComponent(topic||context.workspaceState.get("manual.topic",""))}">
        <header>
          <button id="back" title="Back" aria-label="Back" class="codicon codicon-arrow-left"></button>
          <button id="forward" title="Forward" aria-label="Forward" class="codicon codicon-arrow-right"></button>
          <button id="home" title="Manual home" aria-label="Manual home" class="codicon codicon-home"></button>
          <select aria-label="Chapter"></select>
          <input type="search" aria-label="Search manual" placeholder="Search manual…" autocomplete="off">
        </header>
        <div class="reader">
          <div class="sections" hidden>
            <strong>In this chapter</strong>
            <div role="navigation" aria-label="Sections"></div>
            <select aria-label="Jump to section"></select>
          </div>
          <main tabindex="-1"></main>
        </div>
        ${Buffer.from(pages).toString("utf8")}
        <script nonce="${nonce}" src="${asset("manual-viewer.js")}"></script></body></html>`;
    } catch(error) {view.dispose();throw error;}
  }),new vscode.Disposable(()=>panel?.dispose()));
}
