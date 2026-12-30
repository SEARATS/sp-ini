import * as vscode from "vscode";
import {randomUUID} from "node:crypto";
import {matchShots,readShotBatch} from "./shot-batches";

export async function reviewBatches(context:vscode.ExtensionContext,output?:string) {
  async function choose(openLabel:string) {
    const [folder]=await vscode.window.showOpenDialog({canSelectFolders:true,canSelectFiles:false,canSelectMany:false,
      title:"Choose a screenshot batch containing manifest.json",openLabel})??[];
    return folder?.scheme==="file"?folder:undefined;
  }
  const baseline=await choose("Use as baseline");
  if(!baseline)return;
  const current=output?vscode.Uri.file(output):await choose("Compare with baseline");
  if(!current)return;
  if(baseline.fsPath===current.fsPath)return vscode.window.showWarningMessage("Choose two different screenshot batches.");
  const dist=vscode.Uri.joinPath(context.extensionUri,"dist");
  const batch=(dir:vscode.Uri)=>readShotBatch(dir.fsPath,file=>vscode.Uri.joinPath(dir,file).toString());
  try{
    const [a,b]=await Promise.all([batch(baseline),batch(current)]);
    const rows=matchShots(a,b);
    const panel=vscode.window.createWebviewPanel("seapower-ini.shotReview","Screenshot comparison",vscode.ViewColumn.Active,
      {enableScripts:true,localResourceRoots:[dist,baseline,current]});
    const web=panel.webview,nonce=randomUUID();
    for(const frame of [...a.frames,...b.frames])if(frame.image)
      frame.image=web.asWebviewUri(vscode.Uri.parse(frame.image)).toString();
    web.onDidReceiveMessage(message=>{
      if(message==="ready")void web.postMessage({rows,baseline:a.frames.length+"/"+a.requested,current:b.frames.length+"/"+b.requested});
    });
    web.html=`<!doctype html><html lang="en"><head><meta charset="UTF-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${web.cspSource}; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
      <style nonce="${nonce}">
      body {padding:0;color:var(--vscode-foreground);font:var(--vscode-font-size) var(--vscode-font-family)}
      body,main,nav {display:flex;flex-direction:column;gap:12px}
      header,footer {padding:12px 16px;background:var(--vscode-sideBar-background);display:flex;align-items:center;gap:12px;flex-wrap:wrap}
      header label {margin-left:auto}input {vertical-align:middle;accent-color:var(--vscode-focusBorder)}
      #counts,small,footer {color:var(--vscode-descriptionForeground)}
      section {display:grid;grid-template-columns:minmax(210px,24%) 1fr;gap:20px;padding:0 16px}
      nav {gap:1px;overflow:auto;max-height:calc(100vh - 150px)}
      button {font:inherit;color:inherit;border:none;cursor:pointer;background:transparent;padding:9px;text-align:left;overflow-wrap:anywhere}
      button:hover {background:var(--vscode-list-hoverBackground)}
      button[aria-pressed=true] {background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
      button[aria-pressed=true] small {color:inherit}
      button small {display:block;margin-top:4px}
      h2 {font-size:1.2em;font-weight:500;margin:8px 0 0;overflow-wrap:anywhere}
      main {min-width:0}#details {overflow-wrap:anywhere}
      #views {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:12px}
      figure {margin:0}figcaption {margin-bottom:6px;color:var(--vscode-descriptionForeground)}
      img,canvas {width:100%;max-height:40vh;object-fit:contain;background:#151515}
      canvas {width:auto;max-width:100%}
      @media(max-width:670px){section {grid-template-columns:1fr}nav {max-height:26vh}}
      </style></head>
      <body><header><strong>Screenshot comparison</strong><span id="counts"></span>
      <label><input type="checkbox"> Hide identical shots</label></header>
      <section><nav aria-label="Shots"></nav><main></main></section>
      <footer>Compared by shot name. Lighting, motion and HUD changes can affect pixels. Both folders are read-only here.</footer>
      <script nonce="${nonce}" src="${web.asWebviewUri(vscode.Uri.joinPath(dist,"batch-review-viewer.js"))}"></script></body></html>`;
  }catch(error){
    void vscode.window.showErrorMessage("Cannot compare screenshot batches. "+String(error));
  }
}
