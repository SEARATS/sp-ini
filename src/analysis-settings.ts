import * as vscode from "vscode";
import {randomUUID} from "node:crypto";
import {dllProfiles} from "./dll-mods";

import {analysisPages,levels,modes,ruleName,type Levels,type Page,type PageData,type Scope} from "./analysis-settings-model";

const modNames:Record<keyof typeof dllProfiles,string>={anchorChainPack:"Anchor Chain Expansion Pack",amphibs:"Amphibs",airdrop:"Airdrop",
  boatOps:"Boat Ops",deckTweaks:"Deck Tweaks",deckpark:"Deckpark",unrep:"UNREP",spacewar:"Spacewar",crimeanTom:"Crimean Tom",
  keel:"Keel",observer:"Observer",ooda:"OODA"};

export function registerAnalysisPages(context:vscode.ExtensionContext,indexed:vscode.Event<void>,detected:()=>Promise<string[]>) {
  const panels=new Map<Page,vscode.WebviewPanel>();
  const ruleKeys=Object.keys(context.extension.packageJSON.contributes.configuration.properties)
    .filter(k=>k.startsWith("seapowerIni.missingEntries.")).map(k=>k.slice("seapowerIni.".length));
  const hasWorkspace=()=>!!(vscode.workspace.workspaceFile || vscode.workspace.workspaceFolders?.length);
  function attach(page:Page,panel:vscode.WebviewPanel) {
    panels.set(page,panel);
    let scope:Scope=hasWorkspace()?"workspace":"user",queued=Promise.resolve(),disposed=false;
    const settings=()=>vscode.workspace.getConfiguration("seapowerIni");
    const layer=()=>scope==="workspace"?"workspaceValue":"globalValue";
    function refresh() {
      if (disposed) return;
      if (!hasWorkspace()) scope="user";
      const data:PageData={scope,workspace:hasWorkspace()},cfg=settings();
      if (page==="codeMods") data.mods=Object.entries(dllProfiles).map(([id,dll])=>{
        const v=cfg.inspect<string>("dllMods."+id);
        return {id,name:modNames[id],dll:dll+".dll",mode:(scope==="workspace" && v.workspaceValue) || v.globalValue || v.defaultValue,owned:v[layer()]!==undefined};
      }).sort((a,b)=>a.name.localeCompare(b.name));
      else data.groups=ruleKeys.map(key=>{
        const v=cfg.inspect<Levels>(key);
        const values=new Map<string,[string,string]>();
        for (const layer of [v.defaultValue,v.globalValue,scope==="workspace" && v.workspaceValue])
          for (const [name,value] of Object.entries(layer || {})) values.set(name.toLowerCase(),[name,value]);
        return {key,values:Object.fromEntries(values.values()),owned:Object.keys(v[layer()] ?? {}).map(n=>n.toLowerCase())};
      });
      void panel.webview.postMessage({data});
    }
    async function detection() {
      if (page!=="codeMods" || disposed) return;
      try {const ids=await detected(); if (!disposed) await panel.webview.postMessage({detected:ids});}
      catch {if (!disposed) void panel.webview.postMessage({detected:null});}
    }
    async function handle(m:{action:string;scope?:Scope;key?:string;name?:string;value?:string}) {
      if (m.action==="ready" || m.action==="scope") {
        if (m.scope==="user" || m.scope==="workspace" && hasWorkspace()) scope=m.scope;
        refresh();
        if (m.action==="ready") void detection();
        return;
      }
      if (m.scope!==scope || scope==="workspace" && !hasWorkspace()) return;
      const target=scope==="workspace"?vscode.ConfigurationTarget.Workspace:vscode.ConfigurationTarget.Global;
      const reset=m.action==="reset";
      if (!reset && m.action!=="set") return;
      if (page==="codeMods" && Object.hasOwn(dllProfiles,m.key) && (reset || modes.includes(m.value)))
        await settings().update("dllMods."+m.key,reset?undefined:m.value,target);
      if (page==="missingRules" && ruleKeys.includes(m.key) && typeof m.name==="string" && (reset || levels.includes(m.value))) {
        const name=ruleName(m.key,m.name);
        if (!name) throw Error("Enter a section name or a Section/Property pair.");
        const cfg=settings(),own=cfg.inspect<Levels>(m.key)[layer()] ?? {};
        const entries=Object.entries(own).filter(([key])=>key.toLowerCase()!==name.toLowerCase());
        if (!reset) entries.push([name,m.value]);
        await cfg.update(m.key,entries.length?Object.fromEntries(entries):undefined,target);
      }
      refresh();
    }
    const listeners=[panel.webview.onDidReceiveMessage(m=>{
      queued=queued.then(()=>handle(m)).catch(e=>{void vscode.window.showErrorMessage(String(e));refresh();});
    }),vscode.workspace.onDidChangeConfiguration(e=>{
      if (e.affectsConfiguration("seapowerIni."+(page==="codeMods"?"dllMods":"missingEntries"))) refresh();
    }),vscode.workspace.onDidChangeWorkspaceFolders(refresh)];
    if (page==="codeMods") listeners.push(indexed(()=>void detection()));
    panel.onDidDispose(()=>{disposed=true;panels.delete(page);listeners.forEach(l=>l.dispose());});
    const dist=vscode.Uri.joinPath(context.extensionUri,"dist"),nonce=randomUUID();
    panel.webview.options={enableScripts:true,localResourceRoots:[dist]};
    const script=panel.webview.asWebviewUri(vscode.Uri.joinPath(dist,"analysis-settings-viewer.js"));
    panel.webview.html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<style nonce="${nonce}">body{max-width:860px;margin:24px auto;padding:0 20px;color:var(--vscode-foreground)}
h1{font-size:1.6em;font-weight:500}header,.filters{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header{justify-content:space-between}
select,input,button{font:inherit;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,var(--vscode-panel-border));padding:4px 7px}
button{cursor:pointer;color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground)}:focus-visible{outline:1px solid var(--vscode-focusBorder)}
label{display:inline-flex;align-items:center;gap:6px}input[type=search]{flex:1;min-width:10em}table{border-collapse:collapse;width:100%;margin:16px 0}
td,th{text-align:left;padding:7px 6px;border-bottom:1px solid var(--vscode-panel-border)}th,small,p{color:var(--vscode-descriptionForeground)}small{display:block}
th:first-child{width:48%}button:disabled{opacity:.5}#empty{margin-top:12px}</style></head>
<body data-page="${page}"><header><h1>${analysisPages[page]}</h1><label>Settings scope <select id="scope"><option value="user">User</option><option value="workspace">Workspace</option></select></label></header>
<p>${page==="codeMods"?"Auto enables INI support when the analyzer finds the mod’s DLL.":"Choose what the Problems panel reports when an INI is missing a section or property."}</p>
<div class="filters">${page==="missingRules"?'<label>Unit profile <select id="profile"></select></label><label>Rules <select id="kind"><option value="properties">Properties</option><option value="sections">Sections</option></select></label>':''}
<input id="filter" type="search" aria-label="Filter entries" placeholder="${page==="codeMods"?"Filter mods":"Filter rules"}"></div>
<table><thead><tr><th id="name">${page==="codeMods"?"Mod":"Property"}</th>${page==="codeMods"?"<th>Indexed DLL</th>":""}<th>${page==="codeMods"?"INI support":"Severity"}</th><th></th></tr></thead><tbody></tbody></table>
<div role="status" id="empty"></div>${page==="missingRules"?'<form id="add"><input aria-label="New rule name" id="new-name" required> <button>Add rule</button></form>':''}
<script nonce="${nonce}" src="${script}"></script></body></html>`;
  }
  for (const page of Object.keys(analysisPages) as Page[]) {
    const id="seapower-ini."+page;
    context.subscriptions.push(vscode.commands.registerCommand(id,()=>{
      const panel=panels.get(page);
      if (panel) panel.reveal();else attach(page,vscode.window.createWebviewPanel(id,analysisPages[page],vscode.ViewColumn.Active,{}));
    }),vscode.window.registerWebviewPanelSerializer(id,{async deserializeWebviewPanel(panel){attach(page,panel);}}));
  }
}
