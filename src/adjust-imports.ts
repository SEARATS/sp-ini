import * as vscode from "vscode";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import {randomUUID} from "node:crypto";
import {children,isModImport,orderedSources,roots,workshopTitle,type SearchOptions} from "./roots";
import type {ImportUsage} from "./import-usage";
import {referenceOrigin} from "./previews";
import {referenceLocked,setImportAccess} from "./reference-access";

const view="seapower-ini.adjustImports";
const folders=()=>vscode.workspace.workspaceFolders?.filter(f=>f.uri.scheme==="file") ?? [];
const same=(a:string,b:string)=>path.relative(a,b)==="";
const config=(uri:vscode.Uri)=>vscode.workspace.getConfiguration("seapowerIni.imports",uri);
const subpaths={directory:"Assets",resourcesSubdirectory:"Resources",dataSubdirectory:"StreamingAssets"};
const machineFolders=["gameDirectory","localModDirectories","workshopDirectories"] as const;
type ImportList="projects"|"excludeFromAnalysis";

export function projectImports():SearchOptions["imports"] {
  const home=folders()[0]?.uri;
  if (!home) return {};
  const paths=(key:ImportList)=>config(home).get<string[]>(key,[]).filter(p=>typeof p==="string" && p.trim()).map(p=>path.resolve(home.fsPath,p));
  return {onlyProject:config(home).get<boolean>("onlyProject",false),projects:paths("projects"),excludeFromAnalysis:paths("excludeFromAnalysis")};
}

async function setPaths(home:vscode.Uri,key:ImportList,dirs:string[],include:boolean) {
  const settings=config(home), old=settings.get<string[]>(key,[]);
  const next=old.filter(p=>!dirs.some(dir=>same(path.resolve(home.fsPath,p),dir)));
  if (include) next.push(...dirs.map(dir=>(path.relative(home.fsPath,dir) || ".").split(path.sep).join("/")));
  await settings.update(key,next,vscode.ConfigurationTarget.WorkspaceFolder);
}

async function nearbyProjects(dir:string) {
  const parent=path.dirname(dir);
  const candidates=new Set((await children(parent)).filter(e=>e.isDirectory() && !e.name.startsWith(".")).map(e=>path.join(parent,e.name)));
  for (let at=parent;at!==path.dirname(at);at=path.dirname(at)) candidates.add(at);
  const found=await Promise.all([...candidates].filter(p=>!same(p,dir)).map(async p=>{
    for (const marker of ["_info.ini","Assets/StreamingAssets","ProjectSettings/ProjectVersion.txt"]) {
      if (await fs.stat(path.join(p,marker)).then(()=>true,()=>false)) return p;
    }
  }));
  return found.filter(Boolean).sort();
}

export function registerAdjustImports(context:vscode.ExtensionContext,options:()=>SearchOptions,indexed:vscode.Event<void>,
  inventory:(project:string,donors:string[])=>Promise<string[]>,
  usage:(project:string,donors:string[],token:vscode.CancellationToken)=>Promise<Record<string,ImportUsage>>) {
  let active:vscode.WebviewPanel;
  function attach(panel:vscode.WebviewPanel) {
    active=panel;
    const dist=vscode.Uri.joinPath(context.extensionUri,"dist");
    panel.webview.options={enableScripts:true,localResourceRoots:[dist]};
    let rows=new Map<string,string>(), revision=0, pending=Promise.resolve();
    let scan:vscode.CancellationTokenSource,timer:ReturnType<typeof setTimeout>;
    let lastUsage:Record<string,ImportUsage>,generation=0;
    function stopScan() {lastUsage=undefined;clearTimeout(timer);scan?.cancel();scan?.dispose();scan=undefined;}
    function scheduleUsage() {
      stopScan();
      const home=folders()[0]?.uri;
      if (!home || !rows.size || !panel.visible || options().imports?.onlyProject) return;
      const request=scan=new vscode.CancellationTokenSource();
      timer=setTimeout(async ()=>{
        try {
          const used=await usage(home.fsPath,[...rows.keys()],request.token);
          if (scan===request) {
            lastUsage=used;
            await panel.webview.postMessage({used,generation:++generation});
          }
        } catch {
          if (scan===request) await panel.webview.postMessage({usageFailed:true});
        }
      },300);
    }
    async function refresh() {
      stopScan();
      const version=++revision, current=folders(), home=current[0]?.uri;
      if (!home) { rows.clear(); await panel.webview.postMessage({items:[],home:""}); return; }
      const opts=options(), imports=opts.imports;
      const content=await roots(opts,current.map(f=>({uri:f.uri.toString()})));
      const names=new Map<string,string>();
      const add=(dir:string,type:string)=>{
        const origin=referenceOrigin(dir,opts.workshopDirectories);
        if (origin) {dir=origin.dir;type=origin.type;}
        if ((origin || !same(dir,home.fsPath)) && ![...names.keys()].some(p=>same(p,dir))) names.set(dir,type);
      };
      for (const root of content) if (isModImport(root)) add(root.dir,root.origin==="game" ? "Game" : root.origin==="workshop" ? "Workshop" : "Local");
      for (const dir of imports.projects ?? []) add(dir,"Misc");
      for (const folder of current) add(folder.uri.fsPath,"Misc");
      const items=await Promise.all([...names].map(async ([dir,type])=>{
        const info=await fs.readFile(path.join(dir,"_info.ini"),"utf8").catch(()=>"");
        const name=(type==="Workshop" ? workshopTitle(info) : /^\s*Name\s*=\s*([^\r\n;#]+)/im.exec(info)?.[1].trim()) || path.basename(dir);
        const origin=referenceOrigin(dir,opts.workshopDirectories);
        return {dir,name,type,workspace:current.some(f=>same(f.uri.fsPath,dir)),primary:same(dir,home.fsPath),
          explicit:imports.projects?.some(p=>same(p,dir)),locked:origin ? referenceLocked(vscode.Uri.file(dir)) : undefined,
          analysis:!imports.excludeFromAnalysis?.some(p=>same(p,dir))};
      }));
      if (version!==revision || active!==panel) return;
      rows=names;
      await panel.webview.postMessage({items:items.sort((a,b)=>a.name.localeCompare(b.name)),home:home.fsPath,
        onlyProject:!!imports.onlyProject,sources:orderedSources(opts.search?.order).map(id=>({id,enabled:opts.search?.[id]!==false})),
        subpaths:{...subpaths,...opts.searchPaths},locations:Object.fromEntries(machineFolders.map(k=>[k,opts[k] ?? (k==="gameDirectory" ? "" : [])]))});
      if (items.length && !imports.onlyProject) void inventory(home.fsPath,[...rows.keys()]).then(available=>{
        if (version===revision && active===panel) return panel.webview.postMessage({available});
      }).catch(e=>{if (active===panel) void vscode.window.showErrorMessage(String(e));});
      scheduleUsage();
    }
    async function act(message:{action:string;dir?:string;enabled?:boolean;key?:string;step?:number}) {
      const home=folders()[0]?.uri;
      if (message.action==="codeMods" || message.action==="missingRules") {
        await vscode.commands.executeCommand("seapower-ini."+message.action);
        return;
      }
      if (message.action==="ready" || !home) return;
      const settings=vscode.workspace.getConfiguration("seapowerIni");
      if (message.action==="mode" && typeof message.enabled==="boolean") {
        await config(home).update("onlyProject",message.enabled,vscode.ConfigurationTarget.WorkspaceFolder);
        return;
      }
      const order=orderedSources(options().search?.order), id=order.find(v=>v===message.key);
      if (message.action==="source" && id && typeof message.enabled==="boolean") {
        await settings.update("search."+id,message.enabled,vscode.ConfigurationTarget.Workspace);
        return;
      }
      if (message.action==="moveSource" && id && Math.abs(message.step)===1) {
        const from=order.indexOf(id),to=from+message.step;
        if (to>=0 && to<order.length) {
          [order[from],order[to]]=[order[to],order[from]];
          await settings.update("search.order",order,vscode.ConfigurationTarget.Workspace);
        }
        return;
      }
      if (message.action==="subpath" && Object.hasOwn(subpaths,message.key)) {
        const key="searchPaths."+message.key;
        const value=await vscode.window.showInputBox({title:"Set search folder",value:settings.get<string>(key),
          prompt:"Enter a relative or absolute folder. Leave empty to use the default."});
        if (value!==undefined) await settings.update(key,value.trim() || subpaths[message.key],vscode.ConfigurationTarget.Workspace);
        return;
      }
      const location=machineFolders.find(k=>k===message.key);
      if (location && (message.action==="pickFolder" || message.action==="clearFolder")) {
        const multiple=location!=="gameDirectory", old=multiple ? settings.get<string[]>(location,[]) : [];
        if (message.action==="clearFolder") {
          await settings.update(location,multiple ? old.filter(d=>d!==message.dir) : "",vscode.ConfigurationTarget.Global);
        } else {
          const picked=await vscode.window.showOpenDialog({title:"Select search folder",canSelectFiles:false,canSelectFolders:true,canSelectMany:multiple});
          if (picked?.length) await settings.update(location,multiple ? [...new Set([...old,...picked.map(u=>u.fsPath)])] : picked[0].fsPath,vscode.ConfigurationTarget.Global);
        }
        return;
      }
      if (message.action==="browse") {
        const nearby=(await nearbyProjects(home.fsPath)).filter(p=>![...rows.keys()].some(dir=>same(p,dir)));
        let dirs:string[];
        if (nearby.length) {
          const picked=await vscode.window.showQuickPick([{label:"Browse for folder…",dir:""},...nearby.map(dir=>({label:path.basename(dir),description:dir,dir}))],
            {title:"Add import",matchOnDescription:true});
          if (!picked) return;
          if (picked.dir) dirs=[picked.dir];
        }
        dirs??=(await vscode.window.showOpenDialog({title:"Add import",openLabel:"Add import",canSelectFiles:false,canSelectFolders:true,canSelectMany:true,defaultUri:home}))?.map(u=>u.fsPath);
        dirs=dirs?.filter(dir=>!same(dir,home.fsPath));
        if (dirs?.length) await setPaths(home,"projects",dirs,true);
      } else if (rows.has(message.dir)) {
        if (message.action==="forget") await setPaths(home,"projects",[message.dir],false);
        if (message.action==="access" && typeof message.enabled==="boolean" && referenceOrigin(message.dir,options().workshopDirectories))
          await setImportAccess(message.dir,message.enabled);
        if (message.action==="analysis" && typeof message.enabled==="boolean" && !same(home.fsPath,message.dir))
          await setPaths(home,"excludeFromAnalysis",[message.dir],!message.enabled);
        if (message.action==="workspace" && !folders().some(f=>same(f.uri.fsPath,message.dir))) {
          if (!vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders.length,0,{uri:vscode.Uri.file(message.dir)}))
            throw Error("VS Code could not add this folder to the workspace.");
        }
      }
    }
    const update=()=>void refresh().catch(e=>vscode.window.showErrorMessage(String(e)));
    const listeners=[panel.webview.onDidReceiveMessage(message=>{
      if (message.action==="openReference") {
        const {dir,example,step}=message;
        if (generation!==message.generation || !rows.has(dir) || !Number.isInteger(example) || !Number.isInteger(step)) return;
        const target=lastUsage?.[dir]?.examples[example]?.steps[step];
        if (!target) return;
        const uri=vscode.Uri.parse(target.uri);
        if (uri.scheme!=="file" || !/\.ini$/i.test(uri.path)) return;
        void vscode.window.showTextDocument(uri,{viewColumn:vscode.ViewColumn.Beside,
          selection:new vscode.Range(target.line,0,target.line,0)}).then(undefined,e=>vscode.window.showErrorMessage(String(e)));
        return;
      }
      pending=pending.then(()=>act(message)).catch(e=>{void vscode.window.showErrorMessage(String(e));})
        .then(()=>{if (active===panel) update();});
    }),vscode.workspace.onDidChangeWorkspaceFolders(update),indexed(update),
    panel.onDidChangeViewState(()=>{if (panel.visible) scheduleUsage();else stopScan();}),
    vscode.workspace.onDidChangeTextDocument(e=>{if (e.contentChanges.length && /\.ini$/i.test(e.document.uri.path)) scheduleUsage();}),
    vscode.workspace.onDidChangeConfiguration(e=>{if (e.affectsConfiguration("seapowerIni") || e.affectsConfiguration("files.readonlyExclude")) update();})];
    panel.onDidDispose(()=>{stopScan();if (active===panel) active=undefined; listeners.forEach(l=>l.dispose());});
    const nonce=randomUUID(),asset=(name:string)=>panel.webview.asWebviewUri(vscode.Uri.joinPath(dist,name));
    panel.webview.html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${panel.webview.cspSource} 'nonce-${nonce}'; font-src ${panel.webview.cspSource}; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${asset("codicon.css")}">
<style nonce="${nonce}">
body{max-width:1050px;margin:2em auto;padding:0 1.5em;color:var(--vscode-foreground);font:var(--vscode-font-size) var(--vscode-font-family)}
header{display:flex;align-items:center;justify-content:space-between;gap:1em}h1{font-size:1.55em;font-weight:500;margin:0}
#home,small{color:var(--vscode-descriptionForeground);overflow-wrap:anywhere}button,input{font:inherit}button{cursor:pointer;border:1px solid transparent;padding:4px 10px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
header button{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}
input[type=search]{width:min(28em,100%);box-sizing:border-box;background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,transparent);padding:6px 8px}
table{width:100%;border-collapse:collapse;margin-top:1em}th,td{text-align:left;padding:8px;border-bottom:1px solid var(--vscode-panel-border)}th{font-weight:500}td:first-child{width:42%}td small{display:block}summary{cursor:pointer}input[type=checkbox]{accent-color:var(--vscode-focusBorder)}button:disabled{opacity:.6}
body{margin:24px auto;line-height:1.5}header button,.workspace button{border-radius:3px;white-space:nowrap}button .codicon,.project .codicon{vertical-align:-2px;margin-right:5px}
.project{display:flex;align-items:center;color:var(--vscode-descriptionForeground);margin:3px 0 18px}.project .codicon{font-size:14px}
select{font:inherit;border:1px solid var(--vscode-dropdown-border,transparent);border-radius:3px;background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground);padding:3px}
.toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px}.toolbar span{color:var(--vscode-descriptionForeground);white-space:nowrap}
.scroll{overflow-x:auto;margin-top:10px;border:1px solid var(--vscode-panel-border);border-radius:5px}table{margin:0;min-width:610px}
th{background:var(--vscode-sideBar-background);color:var(--vscode-descriptionForeground);font-size:.92em;white-space:nowrap}th,td{padding:9px 12px}
td:first-child{max-width:220px;width:39%}td small,#home{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:100%}
td:first-child strong{font-weight:600} .type{white-space:nowrap}.type .codicon{margin-right:6px;vertical-align:-2px;color:var(--vscode-symbolIcon-folderForeground,var(--vscode-descriptionForeground))}
th:nth-child(3),td:nth-child(3){text-align:center}summary{color:var(--vscode-textLink-foreground)}details small{margin-top:4px}tbody tr:last-child td{border:0}
tr.empty,tr.empty small,tr.empty .codicon{color:var(--vscode-disabledForeground,var(--vscode-descriptionForeground))}tr.empty button{color:var(--vscode-descriptionForeground)}tr.empty input{filter:grayscale(1)}
.trail{margin-top:7px;padding-left:8px;border-left:2px solid var(--vscode-panel-border);overflow-wrap:anywhere}
.trail button{display:block;text-align:left;color:var(--vscode-textLink-foreground);padding:0;background:none;overflow-wrap:anywhere}
.trail button:hover{text-decoration:underline}.trail span{color:var(--vscode-descriptionForeground)}
.controls{display:flex;align-items:center;gap:1.5em;flex-wrap:wrap;margin-bottom:1em}.sources{margin:0 0 1em}.sources summary{width:fit-content}
#source-list{list-style:none;margin:.5em 0;padding:0;max-width:36em}.settings-row{display:flex;align-items:center;gap:.5em;margin:3px 0}.settings-row label,.settings-row span:first-child{flex:1}
.settings-row button{border-radius:3px}.settings-row button:disabled{cursor:default}.locations{max-width:42em}.locations h3{font-size:1em;margin:1em 0 .3em}.locations small{flex:1}.folder-path{padding-left:1em}
</style></head><body><header><h1>Adjust Imports</h1><button id="browse"><i class="codicon codicon-add" aria-hidden="true"></i>Add import…</button></header>
<div class="project"><i class="codicon codicon-root-folder" aria-hidden="true"></i><span id="home"></span></div>
<div class="controls"><label><input type="checkbox" id="only-project"> Only project</label><small id="mode-note"></small></div>
<details class="sources"><summary>Search sources and folders</summary><p>Sources are searched from top to bottom.</p><ol id="source-list"></ol>
<div class="locations"><h3>Project folders</h3><div id="subpaths"></div><h3>Folders on this machine</h3><div id="locations"></div></div></details>
<div class="toolbar"><input id="filter" type="search" placeholder="Filter by name, path or type" aria-label="Filter imports"><span id="total"></span></div>
<div class="scroll"><table><thead><tr><th>Import</th><th>Type</th><th title="Allow this import to satisfy references during static analysis">Static analysis</th><th>Used by analysis</th><th>Access</th><th>Workspace</th></tr></thead><tbody></tbody></table></div>
<p id="status" role="status">Loading imports…</p><nav aria-label="Analysis settings"><button id="codeMods">Supported Code Mods</button> <button id="missingRules">Missing Entry Rules</button></nav><script nonce="${nonce}" src="${asset("imports-viewer.js")}"></script></body></html>`;
  }
  context.subscriptions.push(vscode.commands.registerCommand(view,()=>{
    if (active) active.reveal();
    else attach(vscode.window.createWebviewPanel(view,"Adjust Imports",vscode.ViewColumn.Active,{}));
  }),vscode.window.registerWebviewPanelSerializer(view,{async deserializeWebviewPanel(panel){attach(panel);}}));
}
