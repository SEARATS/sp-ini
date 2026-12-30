import {watchModelFile} from "./watch-model-file";
import { precisionSetting } from "./export-precision";
import * as vscode from "vscode";
import {requireWritableImport} from "./reference-access";
import { basename, dirname, extname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { readBlendPreview } from "./blend-export";
import { changes, rebindExport, sceneHierarchy } from "./hierarchy";
import { readFbx } from "./fbx-reader";
import { modelTags } from "./model-tags";
import { specialRoles } from "./export-roles";
import type { FlightBinding } from "./flight-surfaces";
import { exportRoot, exportCategories, exportRows, fitTaggedColliders, objExportHierarchy, planExport, type ExportCategory, type ExportChoice } from "./export-plan";
import { assignMeshMaterials, readMeshOverrides, trackSectionNames, writeExportPreference, type EmptyKeyMode } from "./mesh-sidecar";
import { orderHierarchy } from "./mesh-order";
import { checkSidecar, editMeshTags, moveMeshInList, saveMeshTagChanges, watchMeshTags } from "./mesh-tags-ui";
import { meshFlagSetting } from "./mesh-flags";
import { readExportGeometry } from "./export-rig";

export async function openExportPanel(context: vscode.ExtensionContext, uri: vscode.Uri, reloadModels: vscode.Event<void>) {
  if (uri.scheme !== "file" || !/\.(fbx|obj|blend)$/i.test(uri.path)) throw Error("Choose an OBJ, FBX or Blender file.");
  const name = basename(uri.fsPath);
  async function readSource(signal:AbortSignal) {
    const dirty = vscode.workspace.textDocuments.find(doc => doc.isDirty && doc.uri.toString() === uri.toString());
    const bytes = /\.blend$/i.test(name)
      ? await readBlendPreview(uri.fsPath, vscode.workspace.getConfiguration("seapowerIni", uri).get("blenderPath"), signal)
      : dirty ? Buffer.from(dirty.getText()) : Buffer.from(await vscode.workspace.fs.readFile(uri));
    if (signal.aborted) return;
    const roots = /\.obj$/i.test(name) ? objExportHierarchy(bytes.toString("utf8"), new Map()) : sceneHierarchy(readFbx(bytes,"counts"));
    return {roots, bytes};
  }
  let source = await vscode.window.withProgress({location:vscode.ProgressLocation.Notification, title:"Reading " + name, cancellable:true}, async (_, token) => {
    const controller = new AbortController();
    const cancellation = token.onCancellationRequested(() => controller.abort());
    try {
      return await readSource(controller.signal);
    } catch (error) { if (!token.isCancellationRequested) throw error; }
    finally { cancellation.dispose(); }
  });
  if (!source) return;
  let roots = source.roots;
  let geometry:ReturnType<typeof readExportGeometry>;
  function getGeometry() {
    if (!geometry) { geometry = readExportGeometry(name,source.bytes); source.bytes = undefined; }
    return geometry;
  }
  const rigPreference = "export.showRig";
  let emptyKeys:EmptyKeyMode = "comment";
  let smartRenames = true, trackRenames = false;
  let sectionNames = new Map<string,string>();
  const readRows = () => {
    const rules = vscode.workspace.getConfiguration(undefined,uri).get(meshFlagSetting);
    const saved = readMeshOverrides(uri.fsPath);
    const {order,tags,materials} = saved;
    ({smartRenames,trackRenames,sectionNames,emptyKeys} = saved);
    roots = orderHierarchy(assignMeshMaterials(source.roots,materials,sectionNames),order);
    return exportRows(roots,modelTags(source.roots,name,tags,rules),rules);
  };
  let rows = readRows(), byPath = new Map(rows.map(row => [row.path,row]));
  const dist = vscode.Uri.joinPath(context.extensionUri, "dist");
  const panel = vscode.window.createWebviewPanel("seapower-ini.export", "Export INI · " + name, vscode.ViewColumn.Active,
    {enableScripts:true, retainContextWhenHidden:true, localResourceRoots:[dist]});
  const web = panel.webview;
  const sourceName=vscode.workspace.asRelativePath(uri,true).replaceAll("\\","/");
  let rebinding=false;
  let target: vscode.TextDocument, targetVersion: number, generation = 0, request = 0;
  let plan: ReturnType<typeof planExport>;
  let enabled = new Set<ExportCategory>(exportCategories);
  const roles = new Map<string, ExportChoice>();
  let distances: number[] = [];
  let flightControls:FlightBinding[]=[];
  let sourceError = "", sidecarError = "", needsModelRefresh = false;
  let pending:AbortController;
  function refresh() {
    generation++;
    plan = undefined;
    if (sourceError || sidecarError) { void web.postMessage({type:"stale", smartRenames, trackRenames, emptyKeys, generation, error:sourceError || sidecarError}); return; }
    const before = target?.getText();
    targetVersion = target?.version;
    let preview = "", error = "";
    try {
      const choices = new Map(rows.map(row => [row.path, roles.get(row.path) ?? row.category]));
      const primitives = enabled.has("Collider") ? fitTaggedColliders(rows,() => getGeometry().bounds) : [];
      // Use the same source for clipboard, Save As and target updates.
      const rebound=before && rebindExport(before,sourceName,exportRoot);
      rebinding=!!rebound;
      plan = planExport(sourceName, roots, enabled, choices, rebound || before, distances, primitives,
        vscode.workspace.getConfiguration().get<number>(precisionSetting),{smartRenames,emptyKeys,flightControls});
      if (rebinding) plan.note="Legacy export identified only by filename. Verify the changes belong to "+sourceName+". "+plan.note;
      if (trackRenames && smartRenames && [...plan.renames.keys()].some(path=>!sectionNames.has(path))) {
        checkSidecar(uri);
        trackSectionNames(uri.fsPath,plan.renames);
      }
      if (plan.count || (target && plan.after !== before)) preview = target ? changes(basename(target.fileName), before, plan.after) : plan.text;
    } catch (e) { plan = undefined; error = e.message; }
    void web.postMessage({type:"preview", smartRenames, trackRenames, emptyKeys, generation, request, preview, error, target:target?.fileName, rigIni:target ? plan?.text ?? "" : undefined,
      count:plan?.count ?? 0, surfaceNames:plan?.surfaceNames, note:plan?.note, changed:!target || (plan && before !== plan.after)});
  }
  const edits = vscode.workspace.onDidChangeTextDocument(e => { if (e.document === target) refresh(); });
  function updateTags() {
    try {
      rows = readRows();
      byPath = new Map(rows.map(row => [row.path,row]));
      sidecarError = "";
      if (needsModelRefresh) {
        for (const path of roles.keys()) if (!byPath.has(path)) roles.delete(path);
        void web.postMessage({type:"reloaded",rows,categories:exportCategories});
        needsModelRefresh = false;
      } else void web.postMessage({type:"tags",rows});
    } catch (error) {
      sidecarError = "Preview is stale. Could not read mesh settings: " + error.message;
    }
    refresh();
  }
  const watcher = watchMeshTags(uri, updateTags);
  const modelWatcher = watchModelFile(uri,reloadModels,() => {
    pending?.abort();
    sourceError = "Source changed. The displayed preview is stale while " + name + " reloads.";
    refresh();
  }, async () => {
    const controller = pending = new AbortController();
    try {
      const next = await readSource(controller.signal);
      if (!next || controller.signal.aborted) return;
      source = next;
      geometry = undefined;
      needsModelRefresh = true;
      sourceError = "";
      updateTags();
    } catch (error) {
      if (controller.signal.aborted) return;
      sourceError = "Preview is stale. Could not reload " + name + ": " + error.message;
      refresh();
    }
  });
  const settings = vscode.workspace.onDidChangeConfiguration(e => {
    if (e.affectsConfiguration(meshFlagSetting,uri)) updateTags();
    else if (e.affectsConfiguration(precisionSetting)) refresh();
  });
  panel.onDidDispose(() => { pending?.abort(); modelWatcher.dispose(); edits.dispose(); watcher.dispose(); settings.dispose(); });
  web.onDidReceiveMessage(async message => {
    try {
      if (message.type === "ready") {
        await web.postMessage({type:"model", rows, categories:exportCategories, showRig:context.workspaceState.get(rigPreference,true)});
        refresh();
      } else if (message.type === "smartRenames" && typeof message.enabled === "boolean") {
        try {
          checkSidecar(uri);
          writeExportPreference(uri.fsPath,"smartRenames",message.enabled);
          smartRenames = message.enabled;
        } finally { refresh(); }
      } else if (message.type === "emptyKeys" && ["disabled","comment","direct"].includes(message.mode)) {
        try {
          checkSidecar(uri);
          writeExportPreference(uri.fsPath,"emptyKeys",message.mode);
          emptyKeys = message.mode;
        } finally { refresh(); }
      } else if (message.type === "trackRenames" && typeof message.enabled === "boolean") {
        try {
          checkSidecar(uri);
          trackSectionNames(uri.fsPath,plan?.renames ?? new Map(),message.enabled);
          rows = readRows();
        } finally { refresh(); }
      } else if (message.type === "moveMesh") {
        moveMeshInList(uri,message);
        updateTags();
      } else if (message.type === "addTags" || message.type === "removeTag") {
        const row = byPath.get(message.path);
        if (!row?.mesh) return;
        if (message.type === "addTags") await editMeshTags(uri,[row.mesh,row.name],row.tags,row.name,"add");
        else if (row.tags.includes(message.tag)) saveMeshTagChanges(uri,row.mesh,row.name,new Map([[message.tag,false]]));
        updateTags();
      } else if (message.type === "rigAssets") {
        try {
          await web.postMessage({type:"rigAssets", assets:getGeometry().assets});
        } catch (error) { await web.postMessage({type:"rigAssets", error:error.message}); }
      } else if (message.type === "showRig" && typeof message.visible === "boolean") {
        await context.workspaceState.update(rigPreference,message.visible);
      } else if (message.type === "selection") {
        if (!Array.isArray(message.categories) || !Array.isArray(message.roles)) return;
        enabled = new Set(exportCategories.filter(c => message.categories.includes(c)));
        roles.clear();
        for (const [path, role] of message.roles) {
          const row = byPath.get(path);
          if (row && (role === "Skip" || role === "Helper" || (row.mesh && (exportCategories.includes(role) || specialRoles.includes(role))))) roles.set(path, role);
        }
        distances = Array.isArray(message.distances) ? message.distances.map(d => typeof d === "number" ? d : NaN) : [];
        flightControls=Array.isArray(message.flightControls)?message.flightControls:[];
        request = message.request;
        refresh();
      } else if (message.type === "target") {
        const result = await vscode.window.showOpenDialog({openLabel:"Review changes to INI", filters:{INI:["ini"]}});
        if (result?.length) {
          if (!/\.ini$/i.test(result[0].path)) throw Error("Choose an INI file.");
          target = await vscode.workspace.openTextDocument(result[0]);
          refresh();
        }
      } else if (message.type === "clearTarget") {
        target = undefined;
        refresh();
      } else if (message.generation === generation && plan && (plan.count || (target && message.type === "apply" && plan.after !== target.getText()))) {
        if (message.type === "copy" && !target) {
          await vscode.env.clipboard.writeText(plan.text);
          void vscode.window.showInformationMessage("Copied generated INI.");
        } else if (message.type === "save" && !target) {
          const suffix = enabled.size === 1 && enabled.has("Collider") ? "_colliders.ini" : ".ini";
          const destination = await vscode.window.showSaveDialog({defaultUri:vscode.Uri.file(join(dirname(uri.fsPath),basename(name,extname(name)) + suffix)), filters:{INI:["ini"]}});
          if (destination && message.generation === generation) {
            if (!/\.ini$/i.test(destination.path)) throw Error("Choose an INI file.");
            requireWritableImport(destination);
            if (vscode.workspace.textDocuments.some(doc => doc.isDirty && doc.uri.toString() === destination.toString())) throw Error("Save your edits to the destination INI first.");
            await vscode.workspace.fs.writeFile(destination, Buffer.from(plan.text));
          }
        } else if (message.type === "new" && !target) {
          await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({language:"seapower-ini", content:plan.text}));
        } else if (message.type === "apply" && target) {
          if (rebinding) {
            const accept="Rebind and apply";
            const choice=await vscode.window.showWarningMessage(
              "This export identifies only "+name+". Replace the reviewed sections with those from "+sourceName+"?",
              {modal:true},accept);
            if (choice!==accept || message.generation!==generation) return;
          }
          requireWritableImport(target.uri);
          if (target.isClosed || target.version !== targetVersion) {
            target = await vscode.workspace.openTextDocument(target.uri);
            refresh();
            return;
          }
          const doc = target, edit = new vscode.WorkspaceEdit();
          edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), plan.after);
          if (!await vscode.workspace.applyEdit(edit)) throw Error("Could not apply the reviewed changes.");
          await vscode.window.showTextDocument(doc);
        }
      }
    } catch (e) { void vscode.window.showErrorMessage(e.message); }
  });
  const nonce = randomBytes(18).toString("base64");
  const script = web.asWebviewUri(vscode.Uri.joinPath(dist, "export-viewer.js"));
  web.html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style nonce="${nonce}">
  *{box-sizing:border-box} body{display:grid;grid-template-rows:auto minmax(0,1fr) auto;height:100vh;margin:0;padding:16px;gap:12px}
  header,footer,.categories{display:flex;align-items:center;gap:12px;flex-wrap:wrap} h2{font-size:1em;margin:0 0 8px}
  .preview-heading{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:8px}.preview-heading h2{margin:0}
  main{display:grid;grid-template-columns:minmax(260px,1fr) minmax(300px,1.35fr);gap:16px;min-height:0}
  section{min-width:0;min-height:0;display:flex;flex-direction:column} #objects,pre{overflow:auto;border:1px solid var(--vscode-panel-border);margin:0;flex:1}
  .row{display:flex;align-items:center;gap:8px;padding:4px 8px}.row:nth-child(even){background:var(--vscode-list-hoverBackground)}
  .row>span{flex:1;overflow-wrap:anywhere}.off>span{color:var(--vscode-descriptionForeground)}
  #objects{container-type:inline-size}.tags,.tag-list{display:flex;align-items:center;gap:3px;justify-content:flex-end}
  .tags{max-width:38%;min-width:0}.tag-list{min-width:0;flex-wrap:wrap}.tags[hidden],.tag-list:empty{display:none}
  .tag-chip{display:inline-flex;align-items:center;min-width:0;max-width:100%;padding:0 4px;border-radius:4px;background:var(--vscode-badge-background);color:var(--vscode-badge-foreground);font-size:.9em}
  .tag-chip span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .tags button{background:transparent;color:inherit;padding:1px 4px;font:inherit}.tag-chip button{flex:none;inline-size:1.3em;padding:0;overflow:hidden}
  @media(hover:hover) and (pointer:fine){
    @container(min-width:441px){
      .tag-list:not(:has(>:nth-child(4))){flex-wrap:nowrap}
      .tag-list:not(:has(>:nth-child(4)))>.tag-chip:not(:hover):not(:focus-within)>button{inline-size:0}
    }
  }
  .tags button:focus-visible{outline:1px solid var(--vscode-focusBorder)}
  .tags .add-tag{font-size:1.15em}.add-tag:hover{background:var(--vscode-toolbar-hoverBackground)}
  .moves{display:inline-flex;gap:1px}.moves button{padding:1px 3px}
  @container(max-width:440px){.row{gap:4px}.row select{max-width:32%}.row>span{min-width:3em;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}}
  #lod-settings label{white-space:nowrap}#lod-settings input{width:5em}#lod-settings:empty{display:none}
  #surfaces{margin-top:10px;max-height:54%;overflow:auto;flex:none}
  #surfaces summary{padding-block:5px;cursor:pointer;font-weight:600}
  #surfaces small{display:block;color:var(--vscode-descriptionForeground);margin:4px 0 8px}
  .binding{padding:8px 0;border-top:1px solid var(--vscode-panel-border)}
  .binding>div{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  .binding label{display:grid;flex:1;min-width:55px;gap:3px;color:var(--vscode-descriptionForeground);font-size:12px}
  .binding input,.binding select{font:inherit;min-width:0;width:100%;padding:3px 5px;background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,transparent)}
  .binding .model{flex:1;min-width:8em}.binding .surface{width:8em}.binding button{font-size:16px;background:transparent;padding:2px 6px;color:inherit}
  .binding button:hover{background:var(--vscode-toolbar-hoverBackground)}
  .binding>div+div{margin-top:5px}
  #surfaces button:focus-visible{outline:1px solid var(--vscode-focusBorder)}
  input,select{accent-color:var(--vscode-focusBorder)} select{color:var(--vscode-dropdown-foreground);background:var(--vscode-dropdown-background)}
  pre{padding:12px;font-family:var(--vscode-editor-font-family);user-select:text} #status{color:var(--vscode-descriptionForeground)}
  button{border:0;padding:6px 10px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);cursor:pointer}
  button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}button:disabled{opacity:.5;cursor:default}
  #targetName{overflow-wrap:anywhere}
  #rig{margin-bottom:8px} #rig summary{cursor:pointer;font-weight:600;padding:3px 0}
  #rig-view{position:relative;height:clamp(110px,31vh,420px);border:1px solid var(--vscode-panel-border)}
  #movement:not([hidden]){display:flex;gap:8px;align-items:center;margin-top:6px}
  #movement select{max-width:45%}#travel{min-width:0;flex:1}#travel-value{min-width:4em;text-align:right}
  #rig canvas{display:block;width:100%;height:100%;touch-action:none} #rig-tools{position:absolute;bottom:5px;left:5px;display:flex;gap:8px;align-items:center;background:var(--vscode-editor-background)}
  #rig-note{position:absolute;top:4px;left:6px;max-width:95%;max-height:45%;overflow:auto;white-space:pre-line;background:var(--vscode-editor-background)}
  @media(max-width:620px){main{grid-template-columns:1fr;grid-template-rows:minmax(75px,1fr) minmax(180px,2fr)} #rig-view{height:clamp(85px,21vh,180px)}}
  </style></head><body><header><strong>Export categories</strong><div class="categories"></div><div id="lod-settings" class="categories"></div></header>
  <main><section><h2>Objects</h2><div id="objects"></div>
  <details id="surfaces"><summary>Aircraft flight controls</summary>
    <small>Bind exported meshes in numbering order. Leave angles blank for game defaults. Flaps use separate animations.</small>
    <div id="bindings"></div><button id="add-binding">+ Add flight control</button>
  </details></section><section>
  <details id="rig"><summary>Rig preview</summary><div id="rig-view"><canvas aria-label="Exported submodel rig"></canvas>
  <span id="rig-note" role="status"></span><div id="rig-tools"><button id="fit-rig">Fit rig</button><label><input id="parent-links" type="checkbox" checked>Parent links</label></div></div>
  <div id="movement" hidden><select id="surface-model" aria-label="Test a flight control"></select>
  <input id="travel" aria-label="Flight control travel" title="Move from minimum to maximum deflection. Double-click to reset." type="range" min="-100" max="100" value="0">
  <output id="travel-value" for="travel"></output></div></details>
  <div class="preview-heading"><h2 id="heading">Planned INI</h2><label title="Use stock-style submodel section names for this model"><input type="checkbox" id="smart-renames" checked> Smart renames</label><label title="Save new section names by object path in the mesh sidecar"><input type="checkbox" id="track-renames"> Track renames</label><label>Empty keys <select id="empty-keys"><option value="disabled">Disabled</option><option value="comment" selected>Comment</option><option value="direct">Direct</option></select></label><button id="copy" class="primary" disabled>Copy INI</button></div>
  <small id="targetName"></small><pre id="preview" tabindex="0"></pre></section></main>
  <footer><button id="new" disabled>Open as new INI</button><button id="save" disabled>Save INI as…</button>
  <button id="target">Choose target INI…</button><button id="apply" class="primary" hidden>Apply changes</button>
  <button id="clearTarget" hidden>Back to generated INI</button><span id="status" role="status"></span></footer>
  <script nonce="${nonce}" src="${script}"></script></body></html>`;
}
