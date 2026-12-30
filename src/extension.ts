import {registerEventEditor} from "./event-editor";
import {registerScenarioActions} from "./scenario-editor";
import {registerCampaignEditor} from "./campaign-editor";
import {registerMcp} from "./mcp-provider";
import {gameCliPath,gameUnit,openInGame} from "./open-in-game";
import {registerLocalMods} from "./local-mod-picker";
import {registerRestrictedEditing} from "./restricted-editing";
import {registerManual} from "./manual";
import {reviewBatches} from "./batch-review";
import {bakeScreenshots,screenshotTemplate} from "./screenshot-bake";
import {readCompanionStatus,SavedFiles} from "./companion-status";
import {gameProblems} from "./companion-problems";
import {basename,relative} from "node:path";
import {contentChange,watchRoots} from "./content-files";
import { precisionSetting } from "./export-precision";
import { registerBlendExport } from "./blend-export-ui";
import { registerHierarchy } from "./hierarchy-ui";
import { watchFile, unwatchFile, type Stats } from "node:fs";
import * as vscode from "vscode";
import { CompletionRequest, LanguageClient, ProgressType, TransportKind } from "vscode-languageclient/node";
import type { CompletionItem, CompletionList } from "vscode-languageclient/node";
import { randomUUID } from "node:crypto";
import type { EntityProgress } from "./entity-model";
import { referencePatterns } from "./previews";
import { protectCustomWorkshopFolders } from "./reference-access";
import type {MissingSettings} from "./missing-entries";
import type {SearchOptions} from "./roots";
import { registerIniActions } from "./ini-actions";
import { registerMaterialAlignment } from "./material-alignment-ui";
import {gameSettingsController} from "./game-settings-ui";
import { registerAnalysisPages } from "./analysis-settings";
import { projectImports, registerAdjustImports } from "./adjust-imports";
import { registerObjPreview } from "./obj-preview";
import {registerUnitCard} from "./unit-card-editor";
import {registerKitbashBrowser} from "./kitbash-editor";
import {isLooseUnitIni} from "./unit-ini-language";
import {isPoiFile} from "./scenario-poi";
import {isScenarioPreview} from "./visual-preview";
let client;
let gameSettings:Awaited<ReturnType<typeof gameSettingsController>>;

function registerModIniLanguage() {
  const checked = new WeakSet();
  async function detect(editor) {
    const doc = editor.document;
    if (checked.has(editor) || doc.languageId !== "ini" || doc.uri.scheme !== "file" || !/\.ini$/i.test(doc.uri.path)) return;
    checked.add(editor);
    const workspace = vscode.workspace.getWorkspaceFolder(doc.uri);
    const associations = vscode.workspace.getConfiguration("files", doc.uri).get("associations", {});
    if (Object.keys(associations).some(pattern => vscode.languages.match({ pattern: pattern.includes("/") ? pattern : "**/" + pattern }, doc))) return;
    // Generic INI treats apostrophes in trigger text as multiline string delimiters.
    const text=doc.getText();
    if (isLooseUnitIni(doc.uri.path,text) || isScenarioPreview(doc.uri.path,text) || isPoiFile(doc.uri.path,text)) {
      await vscode.languages.setTextDocumentLanguage(doc,"seapower-ini");
      return;
    }
    if (!workspace || !vscode.workspace.isTrusted) return;
    for (let dir = vscode.Uri.joinPath(doc.uri, ".."); ; dir = vscode.Uri.joinPath(dir, "..")) {
      const marker = await vscode.workspace.fs.stat(vscode.Uri.joinPath(dir, "_info.ini")).then(stat => stat.type, () => 0);
      if (marker & vscode.FileType.File) {
        if (!doc.isClosed && doc.languageId === "ini") await vscode.languages.setTextDocumentLanguage(doc, "seapower-ini");
        return;
      }
      if (dir.path.toLowerCase() === workspace.uri.path.toLowerCase() || dir.path === vscode.Uri.joinPath(dir, "..").path) return;
    }
  }
  const visible = editors => editors.forEach(editor => detect(editor).catch(error => console.warn("Sea Power INI language detection:", error.message)));
  const subscription = vscode.window.onDidChangeVisibleTextEditors(visible);
  visible(vscode.window.visibleTextEditors);
  return subscription;
}

function registerObjFolding() {
  const seen = new WeakSet();
  async function collapseObjects(editor) {
    const doc = editor?.document;
    if (!doc || !/\.obj$/i.test(doc.uri.path) || seen.has(doc)) return;
    seen.add(doc);
    if (!vscode.workspace.getConfiguration("seapowerIni", doc.uri).get("obj.collapseObjectsOnOpen")) return;
    const ranges = await vscode.commands.executeCommand<vscode.FoldingRange[]>("vscode.executeFoldingRangeProvider", doc.uri);
    if (vscode.window.activeTextEditor !== editor) { seen.delete(doc); return; }
    const selectionLines = (ranges || []).map(range => range.start).filter(line => /^\s*o(?:\s|$)/.test(doc.lineAt(line).text));
    if (selectionLines.length) await vscode.commands.executeCommand("editor.fold", { selectionLines, levels: 1, direction: "down" });
  }
  const onEditor = editor => collapseObjects(editor).catch(error => console.warn("OBJ folding:", error.message));
  const active = vscode.window.onDidChangeActiveTextEditor(onEditor);
  onEditor(vscode.window.activeTextEditor);
  return active;
}

function options() {
  const config = vscode.workspace.getConfiguration("seapowerIni");
  return { previewCache:config.get<import("./preview-cache").PreviewCacheSettings>("previewCache"), exportPrecision: vscode.workspace.getConfiguration().get<number>(precisionSetting), dllMods:config.get<SearchOptions["dllMods"]>("dllMods"), missingEntries:config.get<MissingSettings>("missingEntries"), blenderPath:config.get<string>("blenderPath"), unitHints: config.get<boolean>("unitHints.enabled"), search: config.get<SearchOptions["search"]>("search"), searchPaths: config.get<SearchOptions["searchPaths"]>("searchPaths"),
    gameSettings:gameSettings?.value,imports:projectImports(),referenceExceptions:vscode.workspace.getConfiguration("files",null).get<Record<string,boolean>>("readonlyExclude",{}),
    gameDirectory: config.get<string>("gameDirectory"), localModDirectories: config.get<string[]>("localModDirectories"),
    workshopDirectories: config.get<string[]>("workshopDirectories") };
}

declare const __SP_INI_REVISION__: string;

function watchCompanion(context:vscode.ExtensionContext) {
  const item=vscode.window.createStatusBarItem("seapower-ini.hotreload",vscode.StatusBarAlignment.Left,0);
  item.name="Sea Power Hotreload";
  const files=new SavedFiles();
  const diagnostics=vscode.languages.createDiagnosticCollection("Sea Power Hotreload");
  context.subscriptions.push(diagnostics,
    vscode.workspace.onDidCloseTextDocument(doc=>diagnostics.delete(doc.uri)),
    vscode.workspace.onDidChangeTextDocument(e=>{
      if (e.contentChanges.length) diagnostics.delete(e.document.uri);
    }));
  let disposed=false, reading=false;
  let session:string|undefined,unpairedSince=0;
  let latest:{text:string;tooltip:string;expires:number}|undefined;
  context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(async doc=>{
    if (doc.uri.scheme!=="file" || !session) return;
    const version=doc.version, saved=Date.now(), current=session;
    const stat=await vscode.workspace.fs.stat(doc.uri).then(s=>s,()=>undefined);
    if (stat && !disposed && current===session && version===doc.version)
      files.save(current,doc.uri.fsPath,stat.mtime,saved);
  }));
  const refresh=async()=>{
    if (reading) return;
    reading=true;
    const frame=await readCompanionStatus();
    reading=false;
    if (disposed) return;
    const {state}=frame;
    // A heartbeat and its receipts are written separately. Keep a confirmed
    // session across a torn read, but never carry it into idle or offline.
    if (session && !frame.session && / · (watching|reloaded|failed)$/.test(state)) {
      unpairedSince ||= Date.now();
      if (Date.now()-unpairedSince<5000) return;
    } else unpairedSince=0;
    if (session!==frame.session) diagnostics.clear();
    if (session!==frame.session || (latest && latest.expires<Date.now())) latest=undefined;
    session=frame.session;
    const results=files.collect(frame);
    for (const receipt of results) {
      const doc=vscode.workspace.textDocuments.find(d=>d.uri.scheme==="file" && d.uri.fsPath===receipt.path);
      if (!doc || doc.isDirty || !/\.ini$/i.test(receipt.path)) continue;
      const problems=gameProblems(receipt,doc.getText()).map(({line,message})=>{
        const problem=new vscode.Diagnostic(doc.lineAt(line).range,message,vscode.DiagnosticSeverity.Error);
        problem.source="Sea Power";
        return problem;
      });
      diagnostics.set(doc.uri,problems);
    }
    if (results.length) {
      const failed=results.some(r=>r.outcome==="failed");
      const errors=results.some(r=>r.errors?.length);
      const label=results.length===1 ? basename(results[0].path) : results.length+" files";
      latest={text:(failed?"$(warning) Hotreload failed · ":errors?"$(warning) Reloaded with errors · ":"$(check) Reloaded · ")+label,
        tooltip:results.map(r=>r.path+" — "+(r.message||r.outcome)).join("\n"),expires:Date.now()+15000};
    }
    item.text=latest?.text ?? "$(sync) Hotreload "+state;
    item.tooltip=latest?.tooltip ?? (state==="stale" ? "No recent heartbeat from Sea Power." : "Hotreload companion status. See Player.log for details.");
    if (state==="offline" && vscode.window.activeTextEditor?.document.languageId!=="seapower-ini") item.hide();
    else item.show();
  };
  const timer=setInterval(refresh,1500);
  context.subscriptions.push(item,{dispose(){disposed=true;clearInterval(timer);}});
  void refresh();
}

function registerGamePreview(context:vscode.ExtensionContext) {
  let busy=false;
  context.subscriptions.push(vscode.commands.registerCommand("seapower-ini.newScreenshotPlan",async()=>{
    const source=vscode.window.activeTextEditor?.document.uri.fsPath ?? "";
    const doc=await vscode.workspace.openTextDocument({content:screenshotTemplate(gameUnit(source),/[\\/]aircraft[\\/]/i.test(source)),language:"seapower-ini"});
    await vscode.window.showTextDocument(doc);
  }));
  async function run(resource:vscode.Uri|undefined,bake:boolean) {
    const uri=resource ?? vscode.window.activeTextEditor?.document.uri;
    if (uri?.scheme!=="file" || !/\.ini$/i.test(uri.fsPath)) return vscode.window.showWarningMessage("Select a saved local INI.");
    const unit=gameUnit(uri.fsPath);
    if (!bake && !unit) return vscode.window.showWarningMessage("Select a unit INI in vessels, aircraft or land_units.");
    if (busy) return vscode.window.showInformationMessage("A Sea Power preview is already loading.");
    const cli=gameCliPath(vscode.workspace.getConfiguration("seapowerIni").get<string>("gameCliPath"),
      context.extensionMode===vscode.ExtensionMode.Development ? context.extensionPath : undefined);
    if (!cli) {
      const choice=await vscode.window.showInformationMessage("This command requires Sea Power CLI and a running Game Bridge.","Configure CLI");
      if (choice) await vscode.commands.executeCommand("workbench.action.openSettings","seapowerIni.gameCliPath");
      return;
    }
    busy=true;
    try {
      if (bake) {
        const dirty=vscode.workspace.textDocuments.find(doc=>doc.uri.toString()===uri.toString() && doc.isDirty);
        if (dirty) {
          if (!await vscode.window.showInformationMessage("Save the screenshot INI before baking?","Save and Continue") || !await dirty.save()) return;
        }
        const [folder]=await vscode.window.showOpenDialog({title:"Choose output folder for a new screenshot batch",
          canSelectFiles:false,canSelectFolders:true,canSelectMany:false,openLabel:"Bake in Sea Power"}) ?? [];
        if (!folder || folder.scheme!=="file") return;
        const result=await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,
          title:"Baking screenshots in the Sea Power Encyclopedia…",cancellable:true},async(_,token)=>{
          const abort=new AbortController();
          const subscription=token.onCancellationRequested(()=>abort.abort());
          try { return await bakeScreenshots(cli,uri.fsPath,folder.fsPath,abort.signal); }
          finally { subscription.dispose(); }
        });
        if(result){
          const action=await vscode.window.showInformationMessage(`Saved ${result.count} screenshot(s) in ${result.output}`,
            "Open Folder","Compare with Baseline…");
          if(action==="Open Folder")await vscode.env.openExternal(vscode.Uri.file(result.output));
          if(action==="Compare with Baseline…")await reviewBatches(context,result.output);
        }
        return;
      }
      await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:"Opening "+unit+" in Sea Power…"},
        async()=>openInGame(cli,unit));
      vscode.window.setStatusBarMessage("Opened "+unit+" in Sea Power",5000);
    } catch(error) {
      void vscode.window.showErrorMessage("Sea Power preview failed. "+(error instanceof Error ? error.message : String(error)));
    } finally { busy=false; }
  }
  context.subscriptions.push(
    vscode.commands.registerCommand("seapower-ini.compareBatches",()=>reviewBatches(context)),
    vscode.commands.registerCommand("seapower-ini.openInGame",(resource?:vscode.Uri)=>run(resource,false)),
    vscode.commands.registerCommand("seapower-ini.bakeScreenshots",(resource?:vscode.Uri)=>run(resource,true)));
}

async function activate(context:vscode.ExtensionContext) {
  registerManual(context);
  context.subscriptions.push(registerModIniLanguage());
  if (vscode.workspace.isTrusted) return activateTrusted(context);

  const editing=registerRestrictedEditing();
  const granted=vscode.workspace.onDidGrantWorkspaceTrust(async()=>{
    granted.dispose();
    editing.dispose();
    await activateTrusted(context);
  });
  context.subscriptions.push(granted,editing);
}

async function activateTrusted(context:vscode.ExtensionContext) {
  registerMcp(context);
  if (process.platform==="win32" && !vscode.env.remoteName) {
    registerGamePreview(context);
    registerLocalMods(context,options);
  }
  if (process.platform==="win32") watchCompanion(context);
  if (context.extensionMode===vscode.ExtensionMode.Development) {
    const revision=typeof __SP_INI_REVISION__==="string" ? __SP_INI_REVISION__ : "revision unavailable";
    const build="SP.ini "+context.extension.packageJSON.version+" · "+revision;
    const item=vscode.window.createStatusBarItem("seapower-ini.build",vscode.StatusBarAlignment.Left,1);
    item.name="SP.ini development build";
    item.text="$(tools) "+build;
    item.tooltip="Copy development build information";
    item.command="seapower-ini.copyDevelopmentBuild";
    context.subscriptions.push(item,vscode.commands.registerCommand(item.command,async()=>{
      await vscode.env.clipboard.writeText(build);
      void vscode.window.setStatusBarMessage("Copied SP.ini build information",2000);
    }));
    item.show();
  }
  if (context.extensionMode === vscode.ExtensionMode.Development && process.env.SEAPOWER_DEV_RELOAD === "1") {
    const stamp = context.asAbsolutePath("dist/.dev-build");
    // A missing stamp also triggers watchFile when the development host starts.
    const onBuild = (current: Stats, previous: Stats) => {
      if (current.nlink && current.mtimeMs !== previous.mtimeMs) {
        void vscode.commands.executeCommand("workbench.action.reloadWindow");
      }
    };
    watchFile(stamp, { interval: 350 }, onBuild);
    context.subscriptions.push({ dispose: () => unwatchFile(stamp, onBuild) });
  }
  const reloadModels = new vscode.EventEmitter<void>();
  gameSettings=await gameSettingsController();
  context.subscriptions.push(gameSettings);
  context.subscriptions.push(registerMaterialAlignment());
  context.subscriptions.push(vscode.commands.registerCommand("seapower-ini.normalizeMeshes",()=>
    vscode.commands.executeCommand("editor.action.codeAction",{kind:"quickfix.seapower.meshReuse",apply:"never"})),
    vscode.commands.registerCommand("seapower-ini.showMeshReferences",(id,ranges)=>{
      const editor=vscode.window.activeTextEditor;
      if (!editor || editor.document.uri.toString()!==id.uri || editor.document.version!==id.version) return;
      const uri=editor.document.uri;
      const locations=ranges.map(({start,end})=>new vscode.Location(uri,new vscode.Range(start.line,start.character,end.line,end.character)));
      return vscode.commands.executeCommand("editor.action.showReferences",uri,editor.selection.active,locations);
    }));
  context.subscriptions.push(reloadModels);
  registerHierarchy(context,reloadModels.event);
  registerBlendExport(context);
  const indexed = new vscode.EventEmitter<void>();
  context.subscriptions.push(
    registerScenarioActions(),
    registerCampaignEditor(context,(params,token)=>client.sendRequest("seapower/campaignPreviews",params,token),indexed.event,
      ()=>client.sendRequest("seapower/scenarioCatalog",{locale:vscode.env.language})),
    registerEventEditor(context,options,indexed.event));
  const meshIndex = new vscode.EventEmitter<string[] | undefined>();
  context.subscriptions.push(meshIndex);
  context.subscriptions.push(registerUnitCard(context,(params,token)=>client.sendRequest("seapower/entityPreview",params,token),indexed.event,
    (id,token)=>client.sendRequest("seapower/weaponAircraft",{id},token)));
  const requestEntity = async (params,token,onChunk?:(chunk:EntityProgress)=>void) => {
    const progressToken = onChunk && randomUUID();
    const listener = onChunk && client.onProgress(new ProgressType<EntityProgress>(),progressToken,onChunk);
    try { return await client.sendRequest("seapower/entityPreview",{...params,progressToken},token); }
    finally { listener?.dispose(); }
  };
  context.subscriptions.push(indexed, registerObjPreview(context,requestEntity,indexed.event,params=>client.sendRequest("seapower/meshMaterials",params),reloadModels.event,
    (method,params,token)=>client.sendRequest(method,params,token)),
    registerIniActions((uri,text,token)=>client.sendRequest("seapower/areaEstimates",{uri,text},token)));
  client = new LanguageClient("seapower-ini", "Sea Power INI",
    { module: context.asAbsolutePath("dist/server.js"), transport: TransportKind.ipc },
    { documentSelector: [{ language: "seapower-ini", scheme: "file" }, { language: "seapower-ini", scheme: "untitled" },
        { language: "wavefront-obj", scheme: "file" }, {scheme:"file",pattern:"**/*.[mM][aA][tT]"}],
      markdown:{isTrusted:{enabledCommands:["seapower-ini.openFlightSection"]}},
      initializationOptions: {...options(),watchContent:true,flightHoverLink:true,previewCacheDirectory:vscode.Uri.joinPath(context.globalStorageUri,"entity-assets-v1").fsPath}, middleware: {
        async provideDocumentLinks(doc, token, next) {
          const links = await next(doc, token);
          for (const link of links || []) {
            const target = link.target;
            if (target?.scheme !== "file" || !/\.(ini|obj)$/i.test(target.path)) continue;
            const location = /^L(\d+)(?:,(\d+))?$/.exec(target.fragment);
            if (!location && (target.fragment || /\.obj$/i.test(target.path))) continue;
            const args = [target.with({ fragment: "" }).toString(), Number(location?.[1] ?? 1) - 1, Number(location?.[2] ?? 1) - 1];
            link.target = vscode.Uri.parse("command:seapower-ini.openSource?" + encodeURIComponent(JSON.stringify(args)));
          }
          return links;
        },
        async provideDefinition(doc, pos, token, next) {
          const result = await next(doc, pos, token);
          for (const location of Array.isArray(result) ? result : [result]) {
            if (!location || !("uri" in location) || location.uri.scheme!=="file") continue;
            if (!/\.obj$/i.test(location.uri.path)) continue;
            const { start, end } = location.range;
            location.uri = location.uri.with({ fragment: "sp-ini-source=" + [start.line, start.character, end.character].join(",") });
          }
          return result;
        }
      } });
  let rebuildId=0;
  let activeRebuilds=0;
  const rebuild = async (changed?:string[],paintOnly=false) => {
    // Overlapping rebuilds may represent several different change sets.
    const selective=paintOnly && activeRebuilds===0;
    activeRebuilds++;
    const id=++rebuildId;
    const result = await client.sendRequest("seapower/rebuild", { options: options(),changed,
      folders: (vscode.workspace.workspaceFolders || []).map(f => ({ uri: f.uri.toString() })) }).finally(()=>activeRebuilds--);
    if (id===rebuildId) {
      indexed.fire();
      meshIndex.fire(selective ? changed.map(file=>vscode.Uri.file(file).toString()) : undefined);
    }
    return result;
  };
  const update = () => rebuild().catch(error => client.error("Rebuilding content index", error));
  const watchers=new Map<string,vscode.FileSystemWatcher>();
  let timer:ReturnType<typeof setTimeout>;
  const queued=new Set<string>();
  let full=false,paintOnly=true,firstChange=0,watchBusy=false;
  const flush=async()=>{
    if (watchBusy || !queued.size) return;
    const changed=full ? undefined : [...queued], selective=paintOnly;
    queued.clear();
    firstChange=0;
    full=false;
    paintOnly=true;
    watchBusy=true;
    try {await rebuild(changed,selective);}
    catch (error) {client.error("Rebuilding content index",error);}
    finally {
      watchBusy=false;
      if (queued.size) scheduleFlush();
    }
  };
  function scheduleFlush() {
    clearTimeout(timer);
    timer=setTimeout(flush,Math.min(500,Math.max(0,firstChange+2000-Date.now())));
  }
  function schedule(root:string,uri:vscode.Uri,kind:"create"|"change"|"delete") {
    const change=contentChange(relative(root,uri.fsPath),kind);
    if (!change) return;
    full ||= change==="tree";
    paintOnly &&= change==="paint";
    firstChange ||= Date.now();
    queued.add(uri.fsPath);
    if (!watchBusy) scheduleFlush();
  }
  // String globs only receive workspace events. Bind to the same search roots
  // the server resolved, including installs discovered from a loose INI.
  context.subscriptions.push(client.onNotification("seapower/contentRoots",(paths:string[])=>{
    const next=new Set(watchRoots(paths));
    for (const [dir,watcher] of watchers) if (!next.has(dir)) {
      watcher.dispose();
      watchers.delete(dir);
    }
    for (const dir of next) {
      if (watchers.has(dir)) continue;
      const watcher=vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir),"**/*"));
      watcher.onDidCreate(uri=>schedule(dir,uri,"create"));
      watcher.onDidChange(uri=>schedule(dir,uri,"change"));
      watcher.onDidDelete(uri=>schedule(dir,uri,"delete"));
      watchers.set(dir,watcher);
    }
  }),{dispose(){
    queued.clear();
    clearTimeout(timer);
    for (const watcher of watchers.values()) watcher.dispose();
    watchers.clear();
  }});
  await client.start();
  registerKitbashBrowser(context,(method,params,token)=>client.sendRequest(method,params,token),meshIndex.event,
    listener=>client.onNotification("seapower/thumbnailProgress",listener),
    listener=>client.onNotification("seapower/kitIndexProgress",listener));
  const sendGameSettings=()=>void client.sendNotification("seapower/gameSettings",gameSettings.value);
  context.subscriptions.push(gameSettings.onChange(sendGameSettings));
  sendGameSettings();
  await protectCustomWorkshopFolders();
  registerAnalysisPages(context,indexed.event,()=>client.sendRequest("seapower/detectedDllMods"));
  registerAdjustImports(context,options,indexed.event,
    (project,donors)=>client.sendRequest("seapower/importData",{project,donors}),
    (project,donors,token)=>client.sendRequest("seapower/importUsage",{project,donors},token));
  context.subscriptions.push(vscode.commands.registerCommand("seapower-ini.showReferences",(uri:string,at:{line:number;character:number},hits:import("vscode-languageserver").Location[])=>{
    const locations=hits.map(({uri,range:{start,end}})=>new vscode.Location(vscode.Uri.parse(uri),
      new vscode.Range(start.line,start.character,end.line,end.character)));
    return vscode.commands.executeCommand("editor.action.peekLocations",vscode.Uri.parse(uri),new vscode.Position(at.line,at.character),locations,"peek");
  }),
    vscode.languages.registerInlineCompletionItemProvider("seapower-ini",{
      async provideInlineCompletionItems(doc,position,context,token) {
        const prefix=doc.lineAt(position.line).text.slice(0,position.character);
        if (!/[\w.-]$/.test(prefix)) return [];
        const result:CompletionItem[]|CompletionList=await client.sendRequest(CompletionRequest.type,{
          textDocument:{uri:doc.uri.toString()},position:{line:position.line,character:position.character}},token);
        if (!result || token.isCancellationRequested || (!Array.isArray(result) && result.isIncomplete)) return [];
        const items=Array.isArray(result)?result:result.items;
        const choices=context.selectedCompletionInfo ? items.filter(i=>i.label===context.selectedCompletionInfo.text) : items;
        if (choices.length!==1) return [];
        const edit=choices[0].textEdit;
        if (!edit || !("range" in edit)) return [];
        const r=edit.range,range=new vscode.Range(r.start.line,r.start.character,r.end.line,r.end.character);
        if (doc.getText(range)===edit.newText || !edit.newText.toLowerCase().startsWith(prefix.slice(r.start.character).toLowerCase())) return [];
        return [new vscode.InlineCompletionItem(edit.newText,range)];
      }
    }));
  context.subscriptions.push(registerObjFolding());
  context.subscriptions.push(
    vscode.commands.registerCommand("seapower-ini.analyze", async () => {
      const workspace = (vscode.workspace.workspaceFolders || []).filter(f => f.uri.scheme === "file");
      const scopes = [{label:"Vanilla game", description:"Check the installed original INIs", vanilla:true}];
      if (workspace.length) scopes.unshift({label:"Entire workspace", description:"Check saved INIs in all workspace folders", vanilla:false});
      const scope = await vscode.window.showQuickPick(scopes, {title:"Analyze Sea Power INI files"});
      if (!scope) return;
      await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:"Analyzing " + scope.label,cancellable:true},async (_,token)=>{
        try {
          const summary = await client.sendRequest("seapower/analyze",{vanilla:scope.vanilla},token);
          if (!summary || token.isCancellationRequested) return;
          await vscode.commands.executeCommand("workbench.actions.view.problems");
          void vscode.window.showInformationMessage(summary);
        } catch (error) { if (!token.isCancellationRequested) void vscode.window.showErrorMessage(error.message); }
      });
    }),
    vscode.commands.registerCommand("seapower-ini.referencePreviews", async () => {
      if (!vscode.workspace.workspaceFolders?.length) {
        await vscode.window.showInformationMessage("Open a mod folder to configure its reference previews.");
        return;
      }
      const config = vscode.workspace.getConfiguration();
      const key = "files.readonlyInclude";
      await config.update(key, { ...await referencePatterns(options()), ...config.inspect<Record<string, boolean>>(key)?.workspaceValue }, vscode.ConfigurationTarget.Workspace);
      for (const setting of ["workbench.editor.enablePreview", "workbench.editor.enablePreviewFromCodeNavigation"]) {
        await config.update(setting, true, vscode.ConfigurationTarget.Workspace);
      }
    }),
    vscode.commands.registerCommand("seapower-ini.refresh", async () => { reloadModels.fire(); void vscode.window.showInformationMessage(await rebuild()); }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration("seapowerIni.workshopDirectories")) void protectCustomWorkshopFolders();
      if (event.affectsConfiguration("seapowerIni.previewCache"))
        void client.sendNotification("seapower/previewCache",options().previewCache);
      if (event.affectsConfiguration(precisionSetting))
        void client.sendNotification("seapower/exportPrecision", options().exportPrecision);
      if (event.affectsConfiguration("files.readonlyExclude")) void client.sendNotification("seapower/referenceAccess",options().referenceExceptions);
      if (event.affectsConfiguration("seapowerIni.missingEntries"))
        void client.sendNotification("seapower/missingEntries",options().missingEntries);
      if (event.affectsConfiguration("seapowerIni.unitHints.enabled"))
        void client.sendNotification("seapower/unitHints", options().unitHints);
      if (["imports","dllMods","blenderPath","search", "searchPaths", "gameDirectory", "localModDirectories", "workshopDirectories"]
        .some(key => event.affectsConfiguration("seapowerIni." + key))) update();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(update)
  );
}
async function deactivate() {
  // Allow the server to finish an in-flight atomic cache write on slower disks.
  await client?.stop(4000);
}
export { activate, deactivate };
