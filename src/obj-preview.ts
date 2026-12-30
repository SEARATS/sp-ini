import {addMaterialEdit} from "./material-paint-ui";
import {previewQueries,registerPreviewMcp} from "./preview-mcp-host";
import type {LivePreview} from "./preview-mcp";
import {kitPalette,kitChanged,savedKey} from "./kit-palette";
import {showMaterialPreview} from "./material-editor";
import {isPoiFile} from "./scenario-poi";
import {showScenarioEditor} from "./scenario-editor";
import {isScenarioPreview,isMaterialPreview} from "./visual-preview";
import {screenshotViews,shotUnits,unitCameras,type ShotView} from "./screenshot-views";
import {kitInsertion,type kitTarget} from "./kit-insert";
import type {KitHit} from "./kit-assembly-search";
import type {PlacedMember} from "./kit-assembly-placement";
import type {KitAsset} from "./kitbash-assets";
import {mirrorEdits} from "./mirror";
import {transformLines,updatedParts} from "./preview-transforms";
import {editableSections,transformEdits} from "./submodel-edits";
import {watchModelFile} from "./watch-model-file";
import {revealSourceDefinition} from "./source-navigation";
import { randomBytes } from "node:crypto";
import { watchFile, unwatchFile, type Stats } from "node:fs";
import * as vscode from "vscode";
import {referenceLocked} from "./reference-access";
import {exportUnitObj} from "./unit-obj-export";
import type {UnitObjPlan} from "./unit-obj-plan";
import { readBlendPreview } from "./blend-export";
import { needsFbxReader, readFbx } from "./fbx-reader";
import { flatten, sceneHierarchy, type ModelNode } from "./hierarchy";
import { objExportHierarchy } from "./export-plan";
import { modelTags } from "./model-tags";
import { fbxOutline } from "./model-outline";
import { parse,previewSourceRange,type IniSource } from "./ini";
import {emptyDeck,taxiEdits,taxiLayout} from "./taxiways";
import {localColliderParts,type EntityScene} from "./entity-model";
import { entityModes } from "./entity-mode";
import { previewColors } from "./preview-colors";
import { meshFlagMatcher, meshFlagSetting } from "./mesh-flags";
import { isMissingTextureColor, type MissingTextureColor } from "./missing-textures";
import { readMeshOverrides } from "./mesh-sidecar";
import { editMeshTags, moveMeshInList, watchMeshTags } from "./mesh-tags-ui";
const viewType = "seapower-ini.obj";

function openSourceBeside(document, column) {
  if (!vscode.workspace.getConfiguration("seapowerIni", document.uri).get("obj.openSourceBeside")) return;
  const others = vscode.window.tabGroups.all.filter(group => group.viewColumn !== column);
  const source = others.find(group => group.tabs.some(({ input }) =>
    input instanceof vscode.TabInputText && input.uri.toString() === document.uri.toString()));
  const neighbor = others.sort((a, b) => Math.abs(a.viewColumn - column) - Math.abs(b.viewColumn - column))[0];
  return vscode.commands.executeCommand("vscode.openWith", document.uri, "default", {
    viewColumn: (source || neighbor)?.viewColumn ?? vscode.ViewColumn.Beside, preserveFocus: true
  });
}

function registerObjPreview(context:vscode.ExtensionContext, entityRequest, onIndexChanged: vscode.Event<void>, resolveMaterials, reloadModels: vscode.Event<void>,
  serverRequest:<T>(method:string,params:object,token:vscode.CancellationToken)=>Promise<T>) {
  const dist = vscode.Uri.joinPath(context.extensionUri, "dist");
  const live=new Map<string,LivePreview>();
  let nextPreview=0;
  context.subscriptions.push(registerPreviewMcp(context,live));
  const looseColorChanged = new vscode.EventEmitter<void>();
  context.subscriptions.push(looseColorChanged);
  let looseColor: MissingTextureColor;
  const openSource = vscode.commands.registerCommand("seapower-ini.openSource", async (url: string, line: number, column: number) => {
    if (typeof url !== "string" || ![line,column].every(n => Number.isSafeInteger(n) && n >= 0)) return;
    const uri = vscode.Uri.parse(url);
    if (uri.scheme !== "file" || !/\.(ini|obj)$/i.test(uri.path)) return;
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, { selection: new vscode.Range(line, column, line, column), preview: true });
  });
  const command = vscode.commands.registerCommand("seapower-ini.previewObj", resource => {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    const uri = resource || (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom ? input.uri : undefined);
    if (uri && /\.obj$/i.test(uri.path)) return vscode.commands.executeCommand("vscode.openWith", uri, viewType, vscode.ViewColumn.Beside);
  });
  function resolveCustomTextEditor(document, panel) {
    if (revealSourceDefinition(document,panel)) return;
    panel.webview.options = { enableScripts: true, localResourceRoots: [dist, vscode.workspace.getWorkspaceFolder(document.uri)?.uri ?? vscode.Uri.joinPath(document.uri, "..")] };
    let timer;
    const send = () => {
      const text = document.getText();
      void updateModelTags(objExportHierarchy(text,new Map()));
      return panel.webview.postMessage({ type:"model", sourceUri:document.uri.toString(), text, url:panel.webview.asWebviewUri(document.uri).toString() });
    };
    const messages = panel.webview.onDidReceiveMessage(message => { if (message.type === "ready") send(); });
    let paired = false;
    function pair() {
      if (paired || !panel.visible || !panel.viewColumn) return;
      paired = true;
      openSourceBeside(document, panel.viewColumn)?.then(undefined, error => vscode.window.showErrorMessage(error.message));
    }
    const visibility = panel.onDidChangeViewState(pair);
    const edits = vscode.workspace.onDidChangeTextDocument(event => {
      if (event.document !== document || !event.contentChanges.length) return;
      clearTimeout(timer);
      timer = setTimeout(send, 350);
    });
    panel.onDidDispose(() => {
      clearTimeout(timer);
      messages.dispose();
      visibility.dispose();
      edits.dispose();
    });
    const updateModelTags = showViewer(panel, document.uri);
    pair();
  }
  function showViewer(panel: vscode.WebviewPanel, uri: vscode.Uri, loading = "Opening model…", fitPage = false, shotPlan = false) {
    const colorKey = "seapowerIni.missingTextureColor";
    const hasProject = () => !!(vscode.workspace.workspaceFolders?.length || vscode.workspace.workspaceFile);
    const sendColor = () => panel.webview.postMessage({type:"missingTextureColor", project:hasProject(),
      value:(!hasProject() && looseColor) || vscode.workspace.getConfiguration(undefined, uri).get(colorKey, "grey")});
    const looseChanges = looseColorChanged.event(() => { if (!hasProject()) void sendColor(); });
    const editable = uri.scheme === "file" && /\.(obj|fbx|blend)$/i.test(uri.path);
    let roots: ModelNode[] = [], effective = meshFlagMatcher([]);
    let assignmentKey = "", materialRevision = 0;
    const sendFlags = () => {
      let entries = [], order:string[] = [], error = "";
      const rules = vscode.workspace.getConfiguration(undefined,uri).get(meshFlagSetting);
      try { if (editable) {
        const saved = readMeshOverrides(uri.fsPath);
        order = saved.order;
        const assignments = new Map(saved.materials);
        for (const node of flatten(roots)) {
          const material = saved.materials.get(node.mesh) ?? saved.materials.get(node.name);
          if (material) assignments.set(node.name,material);
        }
        const assignmentsList = [...assignments];
        const key = JSON.stringify(assignmentsList);
        if (key !== assignmentKey) {
          assignmentKey = key;
          const revision = ++materialRevision;
          Promise.resolve(assignmentsList.length ? resolveMaterials({uri:uri.toString(),entries:assignmentsList}) : []).then(maps=>{
            if (revision === materialRevision) void panel.webview.postMessage({type:"meshMaterials",maps});
          }).catch(e=>{ if (revision === materialRevision) { assignmentKey=""; void vscode.window.showErrorMessage(e.message); } });
        }
        const tags = modelTags(roots,uri.fsPath,saved.tags,rules);
        effective = meshFlagMatcher(rules,tags);
        entries = [...tags].map(([name, flags]) => [name, [...flags]]);
      } }
      catch (e) { error = e.message; }
      return panel.webview.postMessage({ type:"meshFlags", editable:editable && !referenceLocked(uri), entries, order, error, rules });
    };
    const watcher = editable && watchMeshTags(uri, sendFlags);
    const ready = panel.webview.onDidReceiveMessage(async message => {
      if (message.type === "ready") { void sendFlags(); void sendColor(); }
      if (message.type === "setMissingTextureColor" && isMissingTextureColor(message.value)) {
        if (hasProject()) {
          const target = vscode.workspace.getWorkspaceFolder(uri) ? vscode.ConfigurationTarget.WorkspaceFolder : vscode.ConfigurationTarget.Workspace;
          try { await vscode.workspace.getConfiguration(undefined, uri).update(colorKey, message.value, target); }
          catch (error) { void vscode.window.showErrorMessage(error.message); }
        } else { looseColor = message.value; looseColorChanged.fire(); }
        void sendColor();
      }
      if (editable && message.type === "editMeshTags" && Array.isArray(message.names) && message.names.length &&
          message.names.every(name => typeof name === "string" && name.length)) {
        try {
          const object = message.names.includes(message.objectName) ? message.objectName : message.names[0];
          await editMeshTags(uri, message.names,effective(...message.names).map(f => f.label),object);
          await sendFlags();
        }
        catch (error) { void vscode.window.showErrorMessage(error.message); }
      }
      if (editable && message.type === "moveMesh") {
        try { moveMeshInList(uri,message); await sendFlags(); }
        catch (error) { void vscode.window.showErrorMessage(error.message); }
      }
    });
    const changes = vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration(meshFlagSetting,uri) || event.affectsConfiguration("files.readonlyExclude",uri)) void sendFlags();
      if (event.affectsConfiguration(colorKey, uri)) void sendColor();
    });
    panel.onDidDispose(() => { ready.dispose(); changes.dispose(); looseChanges.dispose(); if (watcher) watcher.dispose(); });
    const nonce = randomBytes(18).toString("base64");
    const script = panel.webview.asWebviewUri(vscode.Uri.joinPath(dist, "obj-viewer.js"));
    const theme = panel.webview.asWebviewUri(vscode.Uri.joinPath(dist, "obj-viewer.css"));
    const entityView = /\.ini$/i.test(uri.path);
    const icons = panel.webview.asWebviewUri(vscode.Uri.joinPath(dist, "codicon.css"));
    panel.webview.html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; font-src ${panel.webview.cspSource}; connect-src ${panel.webview.cspSource}; img-src ${panel.webview.cspSource} blob: data:">
      <link nonce="${nonce}" rel="stylesheet" href="${icons}">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style nonce="${nonce}">
      body { margin:0; overflow:hidden; background:var(--vscode-editor-background); color:var(--vscode-editor-foreground); }
      canvas { display:block; width:100vw; height:100vh; touch-action:none; }
      canvas.source-link { cursor:pointer; }
      #part-tip { position:fixed; pointer-events:none; white-space:pre-line; overflow-wrap:anywhere; max-width:min(32rem,95vw);
        max-height:85vh; overflow-y:auto;
        color:var(--vscode-editorHoverWidget-foreground); background:var(--vscode-editorHoverWidget-background);
        border:1px solid var(--vscode-editorHoverWidget-border); padding:5px 8px; z-index:2; }
      aside { position:absolute; bottom:10px; left:12px; max-width:85%; background:var(--vscode-editor-background); }
      #outline { --branch-height:max(22px,1.55em); --check-size:13px; --branch-gap:5px;
        position:absolute; top:8px; left:8px; max-width:min(42vw,30rem); max-height:70vh; overflow:auto;
        padding:5px 8px; background:var(--vscode-sideBar-background,var(--vscode-editor-background)); border:1px solid var(--vscode-panel-border); }
      summary { cursor:pointer; }
      summary:focus-visible { outline:1px solid var(--vscode-focusBorder); }
      #outline ul { margin:2px 0; padding-left:1.1em; list-style:none; }
      #outline > ul { padding-left:0; }
      #outline li { line-height:1.55; white-space:nowrap; }
      #outline li > span { padding-left:1em; }
      .selected-object { background:var(--vscode-list-activeSelectionBackground); color:var(--vscode-list-activeSelectionForeground); }
      .connected-object:not(.selected-object) { background:color-mix(in srgb,var(--vscode-focusBorder) 17%,transparent); }
      #outline p { margin:4px 0; color:var(--vscode-descriptionForeground); }
      .row .edit-tags { padding:0 3px; background:transparent; color:inherit; opacity:0; }
      .row:hover .edit-tags, .row:focus-within .edit-tags { opacity:1; }
      .edit-tags[hidden] { display:none; }
      .moves{display:inline-flex;opacity:0}.row:hover .moves,.row:focus-within .moves{opacity:1}.moves button{padding:0 3px}
      #entity-pickers:not([hidden]) { display:grid; grid-template-columns:auto minmax(0,1fr); align-items:center; gap:4px 8px; margin:4px 0; }
      :is(#entity-pickers,#elevators) select { min-width:0; max-width:100%; }
      #entity-pickers details { grid-column:1 / -1; min-width:0; }
      :is(#entity-pickers,#elevators) li { margin:4px 0; white-space:normal; overflow-wrap:anywhere; }
      :is(#entity-pickers,#elevators) li label { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:8px; align-items:center; }
      #entity-warnings { max-width:28rem; white-space:normal; }
      #filters { display:grid; grid-template-columns:auto auto; align-items:center; gap:4px 8px; margin:6px 0; }
      #filters label, #aircraft-filter label, #particle-filter label, .row { display:inline-flex; align-items:center; gap:4px; }
      .aircraft-model-row { display:flex; align-items:center; gap:5px; }
      #aircraft-types > ul { padding-left:0; margin-top:5px; }
      .aircraft-model-row > button { display:inline-flex; align-items:center; justify-content:space-between; gap:4px;
        min-width:4em; max-width:10em; padding:1px 5px; font:inherit; color:var(--vscode-dropdown-foreground);
        background:var(--vscode-dropdown-background); border:1px solid var(--vscode-dropdown-border,var(--vscode-panel-border)); }
      .aircraft-model-row > button span { overflow:hidden; text-overflow:ellipsis; }
      .aircraft-model-row > button::after { content:""; flex:none; border:4px solid transparent; border-bottom:0; border-top-color:currentColor; }
      .aircraft-model-options { position:fixed; inset:auto; margin:0; box-sizing:border-box; overflow:auto; padding:3px;
        color:var(--vscode-dropdown-foreground); background:var(--vscode-dropdown-listBackground,var(--vscode-editor-background));
        border:1px solid var(--vscode-dropdown-border,var(--vscode-panel-border)); }
      #aircraft-filter .aircraft-model-options label { display:flex; padding:2px 5px; cursor:pointer; }
      #elevator-style { margin-left:auto; }
      .aircraft-model-options label:hover { background:var(--vscode-list-hoverBackground); }
      .check-disclosure:not([hidden]) { display:grid; grid-template-columns:var(--check-size) 1fr; align-items:start; column-gap:var(--branch-gap); }
      .check-disclosure > input[type=checkbox] { font-size:inherit; width:var(--check-size); height:var(--check-size); margin-top:calc((var(--branch-height) - var(--check-size)) / 2); }
      #outline > ul:has(> .render-branch) > li:not(.render-branch) > details > summary,
      #elevators > summary { padding-left:calc(var(--check-size) + var(--branch-gap)); }
      :is(.check-disclosure > details, #outline > ul:has(> .render-branch) > li > details, #elevators) > summary {
        display:flex; align-items:center; gap:var(--branch-gap); min-height:var(--branch-height);
        &::before { content:""; width:8px; height:8px; flex:none; background:currentColor; opacity:0.8; clip-path:polygon(18% 0,90% 50%,18% 100%); } }
      details[open] > summary::before { transform:rotate(90deg); }
      .render-controls:not([hidden]) { display:contents; }
      .render-branch > details, .render-branch > select { grid-area:1 / 2; }
      .render-branch > select { justify-self:end; font-size:inherit; width:8em; height:var(--branch-height); }
      .render-branch:has(> select) > details > summary { padding-right:8.5em; }
      input[type=checkbox] { margin:0; accent-color:var(--vscode-focusBorder); }
      #outline label:has(> input[type=checkbox]):not([hidden]) { display:inline-flex; align-items:center; gap:var(--branch-gap); }
      ${Object.entries(previewColors).map(([name,color])=>`.row.${name} { color:${color}; }`).join("\n")}
      select { color:var(--vscode-dropdown-foreground); background:var(--vscode-dropdown-background); }
      button { color:var(--vscode-button-foreground); background:var(--vscode-button-background); border:0; padding:5px 10px; cursor:pointer; }
      </style><link nonce="${nonce}" rel="stylesheet" href="${theme}"></head><body class="${entityView ? "entity loading" : ""}${shotPlan ? " shot-plan" : ""}">
      <canvas aria-label="3D model"></canvas><aside><div id="arc-values" hidden></div><div id="flight-activity" hidden></div><button hidden><i class="codicon codicon-screen-full" aria-hidden="true"></i>Fit model</button>${entityView && !fitPage ? '<button id="open-collider-fit"><i class="codicon codicon-package" aria-hidden="true"></i>Collider fit</button> <button id="open-unit-card"><i class="codicon codicon-book" aria-hidden="true"></i>Unit Card</button>' : ""} <span role="status">${loading}</span></aside>
      ${fitPage ? `<section id="collider-fit" aria-label="Collider fit">
          <h2>Collider fit</h2>
          <strong id="fit-summary">Loading model…</strong>
          <label><input id="fit-hide-matches" type="checkbox" checked><span>Hide near-perfect matches from the list (1%)<span id="fit-match-count"></span></span></label>
          <label>Volume tolerance <input type="range" id="fit-tolerance" min="0" max="20" value="2" step="0.5"><span id="fit-limit">2%</span></label>
          <output></output>
          <div id="fit-controls" hidden>
            <label>Mesh collider<select id="fit-target"></select></label>
            <label>Approximation<select id="fit-mode">
              <option value="single">Best single primitive</option>
              <option value="1">Oriented box</option>
              <option value="2">Up to 2 boxes</option>
              <option value="3">Up to 3 boxes</option>
              <option value="4">Up to 4 boxes</option>
              <option value="6">Up to 6 boxes</option>
              <option value="8">Up to 8 boxes</option>
            </select></label>
            <strong id="fit-change"></strong>
            <div id="fit-proposals" hidden></div>
            <div class="fit-buttons">
              <label><input id="fit-source" type="checkbox" checked>Original</label>
              <label><input id="fit-result" type="checkbox" checked>Fit</label>
              <button id="fit-frame">Frame</button>
              <button id="fit-open">Open INI</button>
            </div>
            <textarea readonly rows="5" aria-label="Primitive collider INI draft"></textarea>
            <button id="fit-copy">Copy primitive sections</button>
            <div id="fit-note"></div>
          </div>
      </section>` : ""}
      ${entityView && !fitPage ? `<div id="model-tools"><section id="transform" hidden aria-label="Transform editor">
        <button id="edit-part" aria-pressed="false"><i class="codicon codicon-edit"></i>Edit parts</button>
        <div id="edit-panel" hidden>
          <select id="edit-target" aria-label="Submodel or collider"></select>
          <div id="edit-camera">
            <button id="edit-view" aria-keyshortcuts="Q" title="Navigate without handles (Q)" aria-pressed="false">View <kbd>Q</kbd></button>
            <button id="edit-frame" aria-keyshortcuts="F" title="Frame selected part (F)">Frame <kbd>F</kbd></button>
          </div>
          <div id="edit-tools">
            <button data-tool="translate" aria-pressed="true" aria-keyshortcuts="W">Move <kbd>W</kbd></button>
            <button data-tool="rotate" aria-pressed="false" aria-keyshortcuts="E">Rotate <kbd>E</kbd></button>
            <button data-tool="scale" aria-pressed="false" aria-keyshortcuts="R">Scale <kbd>R</kbd></button>
          </div>
          <div id="edit-values"></div>
          <div id="edit-color" hidden>
            <div><label for="part-tint">Color</label><input type="color" id="part-tint"><input type="text" id="part-hex" aria-label="Hex color" maxlength="7" pattern="#?[0-9a-fA-F]{6}" required spellcheck="false"></div>
            <small></small>
          </div>
          <div id="mirror-controls"><select id="mirror-axis" aria-label="Mirror across parent-local plane">
            <option value="">Mirror preview…</option><option value="0">X · YZ plane</option>
            <option value="1">Y · XZ plane</option><option value="2">Z · XY plane</option>
          </select><button id="mirror-copy" disabled>Create copy</button></div>
          <div id="edit-note" aria-live="polite"></div>
          <div id="edit-actions">
            <button id="undo-part" title="Undo (Ctrl+Z)" aria-label="Undo"><i class="codicon codicon-discard"></i></button>
            <button id="redo-part" title="Redo (Ctrl+Y or Ctrl+Shift+Z)" aria-label="Redo"><i class="codicon codicon-redo"></i></button>
            <button id="reset-part">Reset</button><button id="apply-part">Apply to INI</button></div>
        </div>
      </section>
      <section id="my-kit" hidden aria-label="My kit">
        <header><button id="kit-toggle" aria-expanded="true" aria-controls="kit-body"><i class="codicon codicon-chevron-down"></i><span>My kit</span></button>
          <button id="kit-add" aria-label="Open Kitbash Mesh Browser" title="Open Kitbash Mesh Browser"><i class="codicon codicon-add"></i></button></header>
        <div id="kit-body">
          <label><i class="codicon codicon-search"></i><input id="kit-search" type="search" placeholder="Search kit and browser…" aria-label="Search kit and browser" maxlength="120"></label>
          <div id="kit-options">
            <label for="kit-mode">Place</label><select id="kit-mode">
              <option value="surface">On surface</option><option value="center">Center</option>
            </select>
            <label class="kit-snapping"><input type="checkbox" id="kit-snap" aria-controls="kit-targets">Snapping</label>
            <div id="kit-targets" role="group" aria-label="Snap targets" hidden>
              <label><input type="checkbox" value="vertex" checked>Vertices</label>
              <label><input type="checkbox" value="edge" checked>Edge midpoints</label>
              <label><input type="checkbox" value="face" checked>Face centers</label>
              <label><input type="checkbox" value="hole" checked>Hole centers</label>
              <label title="Centers of adjacent triangle pairs and the whole connected flat surface"><input type="checkbox" value="coplanar" checked>Coplanar face centers</label>
            </div>
          </div>
          <div id="kit-saved"></div>
          <section id="kit-matches" hidden><h4>Mesh Browser</h4><div></div></section>
          <small role="status"></small>
        </div>
      </section></div>` : ""}
      <div id="part-tip" role="tooltip" hidden></div>
      <details id="outline" ${fitPage ? "hidden" : "open"}><summary>Model hierarchy</summary>
      <div id="entity-pickers" hidden>

      <label for="entity">Entity</label><select id="entity"></select>
      <label for="loadout" id="loadout-label" hidden>Loadout</label><select id="loadout" hidden></select>
      <label for="appearance" id="appearance-label" hidden>Appearance</label><select id="appearance" hidden></select>
      <label for="entity-mode">Mode</label><select id="entity-mode">${entityModes.map(mode => `<option>${mode}</option>`).join("")}</select>
      <details id="model-sources" hidden><summary>Model sources</summary><ul></ul><button id="export-unit-obj" hidden title="Copy loose source geometry, materials and base-color images to a new folder">Export OBJ with materials…</button></details></div>
      <details id="display-options" ${entityView ? "" : "open"}><summary>Display options</summary><div id="filters"><div class="render-controls"><label><input id="meshes" aria-label="Meshes" type="checkbox" checked>Meshes</label>
      <select id="meshWireframe" aria-label="Mesh render mode"><option value="shaded">Shaded</option><option value="wireframe">Wireframe</option>${/\.ini$/i.test(uri.path) ? '<option value="colored" selected>Colored</option>' : ""}</select></div>
      <div class="render-controls"><label><input id="colliders" aria-label="Colliders" type="checkbox" checked>Colliders</label>
      <select id="colliderWireframe" aria-label="Collider render mode"><option value="shaded">Shaded</option><option value="wireframe" selected>Wireframe</option></select></div>
      <label for="missing-texture">Missing texture</label><select id="missing-texture"><option value="black">Black</option><option value="magenta">Magenta</option><option value="grey" selected>Grey</option></select>
      <div class="render-controls" hidden><label><input id="objects" type="checkbox" aria-label="Show object markers" checked>Object markers</label></div>
      <div id="camera-filter" hidden><label><input id="show-cameras" type="checkbox" checked>Show cameras</label></div>
      <div id="arc-filter" hidden><label><input id="arcs" type="checkbox" checked>System arcs</label></div>
      <div id="deckZones-filter" hidden><label><input id="deckZones" type="checkbox" checked>Deck zones</label></div>
      <div id="taxiPaths-filter" hidden><label><input id="taxiPaths" type="checkbox" checked>Deck taxi paths</label></div>
      <div id="airPaths-filter" hidden><label><input id="airPaths" type="checkbox">Airborne paths</label></div>
      <div id="animation-filter" hidden><label><input id="animations" type="checkbox">Animations</label></div></div></details>
      ${entityView ? `<details id="inspection"><summary>Inspect model</summary>
        <label><input id="contrast" type="checkbox" checked>Highlight selected surface</label>
        <div id="water-controls" hidden><label><input id="water" type="checkbox">Estimated waterline</label>
          <div id="water-inputs" hidden>
            <label>Speed (kn) <input type="number" min="0" value="0" id="knots"></label>
            <label>Sea state <input type="number" min="0" max="9" value="0" id="sea-state"></label>
            <output id="lift"></output>
          </div>
        </div>
        <div id="clips">
          <details id="clip-picker">
            <summary>Animations</summary>
            <div id="clip" role="group" aria-label="Animation clips"></div>
          </details>
          <div id="timeline" hidden>
            <div class="clip-options">
              <label><input type="checkbox" id="clip-loop" checked>Loop</label>
              <label id="clip-sync-row" hidden><input type="checkbox" id="clip-sync">Finish together</label>
            </div>
            <input type="range" id="scrub" aria-label="Animation position" min="0" step="any" value="0">
            <button id="clip-play">Play</button> <button id="clip-reset">Reset</button> <output id="clip-time"></output>
          </div>
        </div>
        <button id="present">Presentation mode · Esc to exit</button>
      </details>` : ""}
      <p></p><p id="sidecar-error" role="status" hidden></p><details id="entity-warnings" hidden><summary></summary><div></div></details>
      ${entityView ? '<label class="tree-search"><i class="codicon codicon-search" aria-hidden="true"></i><input id="tree-search" type="search" placeholder="Filter hierarchy…" aria-label="Filter hierarchy"></label>' : ""}
      <ul></ul>
      <div id="particle-filter" class="check-disclosure render-branch" hidden>
        <input id="particles" type="checkbox" aria-label="Show particles">
        <details><summary>Particles</summary><ul></ul></details>
        <select id="particle-mode" aria-label="Particle render mode"><option value="debug" title="Emission points, bounds and mean velocity over one second">Widget</option>
          <option value="particles">Particles</option></select>
      </div>
      <details id="elevators" hidden><summary>Elevators<select id="elevator-style" aria-label="Elevator render mode"><option value="colored">Colored</option><option value="wireframe">Wireframe</option><option value="shaded">Shaded</option></select></summary><ul></ul></details>
      <div id="aircraft-filter" class="check-disclosure" hidden><input id="aircraft" aria-label="Simulate aircraft" type="checkbox"><details><summary>Aircraft</summary>
      <ul><li><label><input data-flight-phase="launch" type="checkbox">Launch</label></li>
      <li><label><input data-flight-phase="recovery" type="checkbox">Recovery</label></li>
      <li><label><input data-flight-phase="holding" type="checkbox">Holding pattern</label></li>
      <li id="aircraft-types" hidden><ul aria-label="Aircraft types"></ul></li></ul></details></div>
      </details>
      <script nonce="${nonce}" src="${script}"></script></body></html>`;
    return (next: ModelNode[]) => { roots = next; return sendFlags(); };
  }
  const blendType = "seapower-ini.blend";
  const openBlend = vscode.commands.registerCommand("seapower-ini.previewBlend", (uri?: vscode.Uri) => {
    if (uri?.scheme === "file" && /\.blend$/i.test(uri.path)) return vscode.commands.executeCommand("vscode.openWith", uri, blendType);
  });
  function modelProvider(blend: boolean) {
    return vscode.window.registerCustomEditorProvider(blend ? blendType : "seapower-ini.fbx", {
      openCustomDocument(uri) { return { uri, dispose() {} }; },
      resolveCustomEditor(document, panel) {
        const folder = vscode.Uri.joinPath(document.uri, "..");
        const workspace = vscode.workspace.getWorkspaceFolder(document.uri);
        panel.webview.options = { enableScripts: true, localResourceRoots: [dist, workspace?.uri ?? folder] };
        let revision = 0;
        let conversion: AbortController | undefined;
        const send = async (fallback = false) => {
          const current = ++revision;
          conversion?.abort();
          const message = { type: "fbx", sourceUri:document.uri.toString(), uri: blend ? undefined : document.uri.toString(), url: panel.webview.asWebviewUri(document.uri).toString() };
          try {
            if (blend && document.uri.scheme !== "file") throw Error("Open a local .blend file to preview it with Blender.");
            if (blend) conversion = new AbortController();
            const bytes = blend
              ? await readBlendPreview(document.uri.fsPath, vscode.workspace.getConfiguration("seapowerIni").get<string>("blenderPath"), conversion.signal)
              : await vscode.workspace.fs.readFile(document.uri);
            if (revision !== current) return;
            const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const scene = blend || fallback || needsFbxReader(file) ? readFbx(file) : undefined;
            const roots = sceneHierarchy(scene ?? readFbx(file,"counts"));
            await panel.webview.postMessage({ ...message, revision: current, scene, nodes:fbxOutline(roots) });
            if (revision === current) {
              void updateModelTags(roots);
            }
          } catch (error) {
            if (revision === current) await panel.webview.postMessage({ ...message, error: String(error), revision: current });
          }
        };
        const messages = panel.webview.onDidReceiveMessage(message => {
          if (message.type === "ready") void send();
          if (!blend && message.type === "fbxFallback" && message.revision === revision) void send(true);
        });
        const watcher = watchModelFile(document.uri,reloadModels,() => {
          revision++;
          conversion?.abort();
          void panel.webview.postMessage({type:"modelInvalidated"});
        },()=>void send());
        panel.onDidDispose(() => { revision++; conversion?.abort(); watcher.dispose(); messages.dispose(); });
        const updateModelTags = showViewer(panel, document.uri, blend ? "Opening scene in Blender…" : undefined);
      }
    }, {webviewOptions:{retainContextWhenHidden:blend}});
  }
  const entityType = "seapower-ini.entity";
  const openEntity = vscode.commands.registerCommand("seapower-ini.previewEntity", resource => {
    const input=vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    const uri=resource ?? (input instanceof vscode.TabInputCustom ? input.uri : vscode.window.activeTextEditor?.document.uri);
    if (uri && /\.(ini|mat)$/i.test(uri.path)) return vscode.commands.executeCommand("vscode.openWith",uri,entityType,vscode.ViewColumn.Beside);
  });
  const flightTarget=new Map<string,string>(), renderedPanels=new Map<string,vscode.WebviewPanel>();
  const fitPageType="seapower-ini.colliderFit";
  const compareTarget=new Map<string,string[]>(), fitPagePanels=new Map<string,vscode.WebviewPanel>();
  const fitTargets=new Map<string,string>();
  const openColliderFit=vscode.commands.registerCommand("seapower-ini.openColliderFit",(resource?:vscode.Uri)=>{
    const input=vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    const uri=resource ?? (input instanceof vscode.TabInputCustom ? input.uri : vscode.window.activeTextEditor?.document.uri);
    if (!uri || !/\.ini$/i.test(uri.path)) return;
    const panel=fitPagePanels.get(uri.toString());
    if (panel) return panel.reveal(panel.viewColumn);
    const viewColumn=input instanceof vscode.TabInputCustom ? vscode.ViewColumn.Active : vscode.ViewColumn.Beside;
    return vscode.commands.executeCommand("vscode.openWith",uri,fitPageType,{viewColumn,preview:false});
  });
  const reviewFit=vscode.commands.registerCommand("seapower-ini.reviewColliderFit",async (uri:string,version:number,id:string)=>{
    const doc=vscode.window.activeTextEditor?.document;
    if (!doc || doc.uri.toString()!==uri || doc.version!==version || typeof id!=="string") return;
    const panel=fitPagePanels.get(uri);
    if (panel?.visible) {
      panel.reveal(panel.viewColumn);
      if (await panel.webview.postMessage({type:"focusCollider",id})) return;
    }
    fitTargets.set(uri,id);
    try {await vscode.commands.executeCommand("seapower-ini.openColliderFit",doc.uri);}
    catch(error) {fitTargets.delete(uri);throw error;}
  });
  const compareMeshes=vscode.commands.registerCommand("seapower-ini.compareMeshes",async (source,ids:string[])=>{
    const doc=vscode.window.activeTextEditor?.document;
    if (!doc || doc.uri.toString()!==source.uri || doc.version!==source.version || !Array.isArray(ids) || !ids.every(id=>typeof id==="string")) return;
    const panel=renderedPanels.get(source.uri);
    if (panel) {
      panel.reveal(panel.viewColumn);
      if (await panel.webview.postMessage({type:"compareMeshes",ids})) return;
    }
    compareTarget.set(source.uri,ids);
    try {await vscode.commands.executeCommand("seapower-ini.previewEntity",doc.uri);}
    catch(error) {compareTarget.delete(source.uri);throw error;}
  });
  const openFlight=vscode.commands.registerCommand("seapower-ini.openFlightSection",async (source:string,id:string)=>{
    const document=vscode.window.activeTextEditor?.document;
    if (!document || document.uri.scheme!=="file" || typeof source!=="string" ||
        vscode.Uri.parse(source).toString()!==document.uri.toString() || !/\.ini$/i.test(document.uri.path) ||
        !/^(?:flightdeck|(?:elevator|launchpoint|recoverypoint|taxipath|taxipoint)\d+)$/.test(id)) return;
    const key=document.uri.toString(),panel=renderedPanels.get(key);
    if (panel) {
      panel.reveal(panel.viewColumn);
      if(await panel.webview.postMessage({type:"focusFlight",id})) return;
    }
    flightTarget.set(key,id);
    try {await vscode.commands.executeCommand("vscode.openWith",document.uri,entityType,vscode.ViewColumn.Beside);}
    catch(error) {flightTarget.delete(key);throw error;}
  });
  // Both editors follow the same document, asset watches and streamed scene updates.
  const entityProvider=(fitPage:boolean)=>vscode.window.registerCustomEditorProvider(fitPage ? fitPageType : entityType, {
    resolveCustomTextEditor(document,panel) {
      if (!fitPage && (isScenarioPreview(document.uri.path,document.getText())||isPoiFile(document.uri.path,document.getText()))) {
        return showScenarioEditor(document,panel,context,onIndexChanged,entityRequest,serverRequest);
      }
      if (!fitPage && isMaterialPreview(document.uri.path,document.getText())) {
        return showMaterialPreview(document,panel,onIndexChanged,(params,token)=>serverRequest("seapower/materialPreview",params,token));
      }
      panel.webview.options = {enableScripts:true,localResourceRoots:[dist]};
      const panels=fitPage ? fitPagePanels : renderedPanels;
      let pending: vscode.CancellationTokenSource, timer, entity: string, appearance: string, loadout:string;
      let modelSources:Record<string,string> = {};
      let shotPlan:{views:ShotView[];standalone:boolean}={views:[],standalone:false};
      let historyBusy=false;
      let resolvedParts:EntityScene["parts"]=[];
      let target:ReturnType<typeof kitTarget>;
      let editVersion=-1, editable=new Map<string,IniSource>(),canStartDeck=false,canEditHifr=false;
      let serial=0, sources = new Map<string,IniSource>();
      const lodSetting="seapowerIni.entityPreview.checkLods";
      let knownAssets:string[] = [];
      const watched=new Map<string,()=>void>();
      let quickEdit:ReturnType<typeof transformLines>;
      let renderedVersion=-1;
      function schedule() { quickEdit=undefined; cancel(); timer=setTimeout(update,180); }
      function syncWatches(uris:string[]) {
        const keep=new Set(uris);
        for (const [uri,stop] of watched) if (!keep.has(uri)) { stop(); watched.delete(uri); }
        for (const uri of keep) watchDependency(uri);
      }
      function watchDependency(uri:string) {
        if (watched.has(uri) || uri===document.uri.toString() || !uri.startsWith("file:")) return;
        const file=vscode.Uri.parse(uri).fsPath;
        const change=(a:Stats,b:Stats)=>{if (a.mtimeMs!==b.mtimeMs || a.ctimeMs!==b.ctimeMs || a.size!==b.size) schedule();};
        watchFile(file,{persistent:false,interval:750},change);
        watched.set(uri,()=>unwatchFile(file,change));
      }
      const stagedSources=new Map<number,Map<string,IniSource>>();
      function cancel() { pending?.cancel(); pending?.dispose(); pending = undefined; clearTimeout(timer); timer=undefined; }
      async function reveal(id: string) {
        const source=sources.get(id);
        if (!source) return;
        const uri=vscode.Uri.parse(source.uri);
        const doc=await vscode.workspace.openTextDocument(uri);
        const range=previewSourceRange(doc.getText(),source);
        if (!range) {
          const label=source.property ? source.property.name+" in ["+source.header+"]" : "["+source.header+"]";
          void vscode.window.showInformationMessage("Could not find "+label+" in the current file.");
          return;
        }
        const selection=new vscode.Range(range.line,range.start,range.line,range.start+range.length);
        const column=vscode.window.visibleTextEditors.find(e=>e.document.uri.toString()===uri.toString())?.viewColumn ||
          vscode.window.tabGroups.all.find(g=>g.viewColumn!==panel.viewColumn)?.viewColumn || vscode.ViewColumn.Beside;
        await vscode.window.showTextDocument(doc,{selection,viewColumn:column,preview:true});
      }
      async function update() {
        awaitingMaterialIndex=false;
        quickEdit=undefined;
        cancel();
        const source = pending = new vscode.CancellationTokenSource();
        const token = source.token;
        const version=++serial, documentVersion=document.version;
        editable.clear();
        const checkLods=vscode.workspace.getConfiguration(undefined,document.uri).get<boolean>(lodSetting,false);
        const text=document.getText();
        const previous=unitCameras(shotPlan.views,entity)[0];
        shotPlan=screenshotViews(fitPage ? "" : text);
        const units=shotUnits(shotPlan.views);
        const unit=units.find(id=>id===entity) ?? units[0];
        const views=shotPlan.standalone ? unitCameras(shotPlan.views,unit) : shotPlan.views;
        const shot=views[0];
        if (shotPlan.standalone && previous && (previous.unit!==shot?.unit || previous.variant!==shot?.variant)) appearance=undefined;
        const request = {uri:document.uri.toString(),text,entity,appearance,loadout,modelSources,
          shotUnit:shotPlan.standalone ? shot?.unit : undefined,shotVariant:shot?.variant,
          render:true,streamChoices:true,knownAssets,checkLods};
        // Only an acknowledged render can supply assets for the next request.
        knownAssets=[];
        try {
          const parts=!resolvedParts.length ? localColliderParts(request.text) : undefined;
          await panel.webview.postMessage({type:"entityLoading",version,parts});
          if (shotPlan.standalone && !shot) throw Error("Set Unit and valid camera values in a [Screenshot.name] section.");
          if (token.isCancellationRequested) return;
          let posted = Promise.resolve();
          const {kitTarget:destination,...scene}:EntityScene & {kitTarget?:ReturnType<typeof kitTarget>} = await entityRequest(request,token,(chunk:import("./entity-model").EntityProgress)=>{
            if (token.isCancellationRequested) return;
            if (chunk.kind==="watch") { watchDependency(chunk.uri); return; }
            posted = posted.then(async()=>{
              if (token.isCancellationRequested) return;
              if (chunk.kind==="choices") {
                const {choices}=chunk;
                loadoutIds=choices.loadouts?.map(c=>c.id) ?? [];
                entity=choices.entity; appearance=choices.appearance; loadout=choices.loadout;
                modelSources=Object.fromEntries(choices.modelSources.filter(c=>c.selected).map(c=>[c.key,c.selected]));
                const menu=shotPlan.standalone ? {entities:units.map(id=>({id,label:id}))} : {};
                await panel.webview.postMessage({type:"entityChoices",...choices,...menu,version});
              } else if (chunk.kind==="resolving") {
                await panel.webview.postMessage({type:"entityResolving",version,message:chunk.message});
              } else await panel.webview.postMessage({type:"entityChunk",version,entity,chunk});
            });
          });
          await posted;
          if (token.isCancellationRequested) return;
          const next=new Map<string,IniSource>();
          syncWatches(scene.dependencies ?? []);
          for (const part of [...scene.parts,...(scene.objects || []),...(scene.particles || [])]) if (part.source) next.set(part.id,part.source);
          scene.notes?.forEach((note,i)=>note.links.forEach((link,j)=>next.set("note:"+i+":"+j,link.source)));
          stagedSources.set(version,next);
          const parsed=fitPage || shotPlan.standalone || referenceLocked(document.uri) ? undefined : parse(request.text);
          editable=parsed ? editableSections(parsed,request.uri,scene.parts) : new Map();
          const root=scene.parts.find(p=>p.id==="models" && p.paint && p.source?.uri===request.uri);
          if (parsed && root && root.source.header.toLowerCase()==="models" &&
              parsed.sections.filter(s=>/^models$/i.test(s.name)).length===1) editable.set(root.id,root.source);
          if (parsed && editable.size && !loadout && !checkLods) quickEdit=transformLines(parsed,scene,editable);
          target=parsed ? destination : undefined;
          resolvedParts=scene.parts;
          editVersion=documentVersion;
          let taxi:ReturnType<typeof taxiLayout>,taxiError:string;
          canStartDeck=!!parsed && !scene.flightDeck && !parsed.modifiers.length &&
            /\/(land_units|vessels)\//i.test(document.uri.path) && !parsed.sections.some(s=>/^flightdeck$/i.test(s.name));
          canEditHifr=!!parsed&&!parsed.modifiers.length&&!parsed.sections.some(s=>/^flightdeck$/i.test(s.name))&&/\/aircraft\//i.test(document.uri.path)&&
            parsed.sections.some(s=>/^hifr$/i.test(s.name));
          if (parsed && (canStartDeck||canEditHifr||parsed.sections.some(s=>/^flightdeck$/i.test(s.name)))) {
            try {
              taxi=taxiLayout(parsed)??(canStartDeck?emptyDeck():undefined);
              if(taxi&&canEditHifr)taxi.helicopter=true;
            }
            catch (error) {taxiError=error.message;}
          }
          if (!await panel.webview.postMessage({type:"entityScene",scene,entity,version,documentUri:request.uri,
            taxi,taxiError,shots:views,editable:[...editable.keys()]})) stagedSources.delete(version);
        } catch (error) {
          if (!token.isCancellationRequested) await panel.webview.postMessage({type:"entityError",version,message:error.message});
        }
      }
      let inserted:string;
      let libraryMatches=new Map<string,KitHit>(),search:vscode.CancellationTokenSource;
      let prepared:{id:string;references:PlacedMember[]};
      const previews=new vscode.CancellationTokenSource();
      let placement:vscode.CancellationTokenSource;
      const row=(hit:KitHit)=>({id:hit.id,mesh:hit.mesh,donor:hit.donor,count:"count" in hit?hit.count:undefined});
      const partById=(id:string)=>kitPalette(context).find(p=>p.id===id) ?? libraryMatches.get(id);
      function canPlace() {
        return !!target && !document.isClosed && !shotPlan.standalone && !referenceLocked(document.uri);
      }
      function sendPalette() {
        const items=kitPalette(context).map(({id,mesh,donor})=>({id,mesh,donor}));
        const enabled=canPlace();
        void panel.webview.postMessage({type:"kitPalette",enabled,items,missing:context.workspaceState.get<string[]>(savedKey,[]).length-items.length});
      }
      let loadoutIds:string[]=[];
      const previewId=String(++nextPreview);
      const ready=()=>panel.visible && !timer && renderedVersion===serial && editVersion===document.version;
      const queries=previewQueries(panel.webview,()=>serial,ready);
      if(!fitPage) live.set(previewId,{
        info:()=>({file:vscode.workspace.asRelativePath(document.uri,true),visible:panel.visible,
          ready:ready(),entity,loadout,loadouts:loadoutIds}),
        async run(action) {
          if(!ready()) throw Error("Wait for the preview to finish rendering.");
          if(action.type==="parts")
            return resolvedParts.filter(p=>p.geometry!==undefined && !p.collider)
              .map(({id,name,parent,meshName,position,rotation,scale})=>({id,name,parent,meshName,position,rotation,scale}));
          if(action.type==="select"){
            if(!loadoutIds.includes(action.loadout)) throw Error("Unknown loadout. Check list_previews.");
            if(loadout!==action.loadout) {
              loadout=action.loadout;
              void update();
            }
            return {loadout,ready:ready()};
          }
          return queries.run(action);
        }
      });
      const kitSubscription=fitPage ? undefined : kitChanged.event(sendPalette);
      const messages = panel.webview.onDidReceiveMessage(async message => {
        if(message.type==="previewResult") {queries.receive(message);return;}
        if (!fitPage && message.type==="exportUnitObj") {
          if(!vscode.workspace.isTrusted)return vscode.window.showWarningMessage("Trust the workspace to export loose model files.");
          const [folder]=await vscode.window.showOpenDialog({canSelectFolders:true,canSelectFiles:false,canSelectMany:false,
            title:"Choose a parent folder for a new OBJ bundle",openLabel:"Export a copy"});
          if(!folder||folder.scheme!=="file")return;
          try {
            const result=await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:"Exporting loose OBJ and base colors…"},async(_,token)=>{
              const plan=await serverRequest<UnitObjPlan>("seapower/entityPreview",{
                uri:document.uri.toString(),text:document.getText(),entity,appearance,loadout,modelSources,render:true,objBundle:true
              },token);
              return exportUnitObj(plan,folder.fsPath);
            });
            const status="Exported "+result.files.length+" OBJ, "+result.textures+" images. "+result.notes.length+" notes.";
            const action=await vscode.window.showInformationMessage(status,"Open folder","View report");
            if(action==="Open folder")await vscode.env.openExternal(vscode.Uri.file(result.folder));
            if(action==="View report")await vscode.window.showTextDocument(vscode.Uri.file(result.report));
          } catch(error) {void vscode.window.showErrorMessage("OBJ export: "+error.message);}
          return;
        }
        if (!fitPage && message.type==="openUnitCard") {
          void vscode.commands.executeCommand("seapower-ini.previewUnitCard",document.uri,{entity,appearance});
          return;
        }
        if (!fitPage && message.type==="openColliderFit") {
          void vscode.commands.executeCommand("seapower-ini.openColliderFit",document.uri);
          return;
        }
        if (fitPage && !["entityRendered","openEntityPart","ready","selectEntity"].includes(message.type)) return;
        if (message.type==="applyTaxi") {
          try {
            if (!panel.active || !ready() || message.version!==serial || document.isClosed ||
                shotPlan.standalone || referenceLocked(document.uri) || message.layout?.newDeck && !canStartDeck && !canEditHifr)
              throw Error("Preview changed. Close the flight deck editor and reopen it on the current INI.");
            const layout=canEditHifr?{...emptyDeck(),hifr:message.layout.hifr}:message.layout;
            const changes=taxiEdits(document.getText(),layout);
            const edit=new vscode.WorkspaceEdit();
            for (const c of changes)
              edit.replace(document.uri,new vscode.Range(c.line,c.start,c.line,c.start+c.length),c.value);
            if (changes.length) {
              quickEdit=undefined;
              if (!await vscode.workspace.applyEdit(edit)) throw Error("VS Code could not apply the taxiway changes.");
            }
            void panel.webview.postMessage({type:"taxiResult"});
          } catch (error) {void panel.webview.postMessage({type:"taxiResult",error:error.message});}
          return;
        }
        if (message.type==="kitBrowse") {
          void vscode.commands.executeCommand("seapower-ini.openMeshBrowser");return;
        }
        if (message.type==="kitSearch") {
          search?.cancel();search?.dispose();libraryMatches.clear();
          const query=String(message.query??"").trim().slice(0,120);
          if (!query) return;
          const task=search=new vscode.CancellationTokenSource();
          const saved=kitPalette(context).map(p=>p.id);
          void (async()=>{
            for (const inventory of [false,true]) {
              const parts=await serverRequest<KitHit[]>("seapower/kitSearch",{query,saved,inventory,locale:vscode.env.language},task.token);
              if (task!==search || task.token.isCancellationRequested) return;
              // Keep first-pass hits valid while the inventory completes during a drag.
              for (const p of parts) libraryMatches.set(p.id,p);
              const more=!inventory && query.length>=2 && (parts.length<12 || !parts.some(p=>"count" in p));
              void panel.webview.postMessage({type:"kitResults",ticket:message.ticket,items:parts.map(row),more});
              if (!more) break;
            }
          })().catch(()=>{if (task===search && !task.token.isCancellationRequested)
            void panel.webview.postMessage({type:"kitResults",ticket:message.ticket,items:[...libraryMatches.values()].map(row),error:true});});
          return;
        }
        if (message.type==="kitPlacement") {
          placement?.cancel();placement?.dispose();
          const part=message.id && partById(message.id);
          if (!part) return;
          prepared=undefined;
          const task=placement=new vscode.CancellationTokenSource();
          void serverRequest<KitAsset & {references?:PlacedMember[]}>("seapower/kitPreview",{...row(part),placement:true},task.token)
            .catch(()=>undefined).then(data=>{
              if (task!==placement || task.token.isCancellationRequested) return;
              if (data?.references) prepared={id:part.id,references:data.references};
              void panel.webview.postMessage({type:"kitPlacement",ticket:message.ticket,id:part.id,
                geometry:data?.geometry,scale:data?.scale,explicitScale:"scale" in part && !!part.scale});
            });
          return;
        }
        if (message.type==="kitThumb") {
          const part=partById(message.id);
          const image=part && serverRequest<string>("seapower/kitPreview",row(part),previews.token);
          void Promise.resolve(image).catch(()=>null).then(image=>{
            if (!previews.token.isCancellationRequested) void panel.webview.postMessage({type:"kitThumb",id:message.id,image});
          });
          return;
        }
        if (message.type==="insertKit") {
          const fail=(message:string)=>{inserted=undefined;sendPalette();void vscode.window.showWarningMessage(message);};
          const hit=partById(message.id);
          const part=!hit ? undefined : "count" in hit ? (prepared?.id===hit.id ? prepared.references : undefined) : hit;
          if (!part || !panel.active || !canPlace() || message.version!==serial ||
              renderedVersion!==serial || editVersion!==document.version) {
            fail("Wait for the current writable model preview to finish loading.");return;
          }
          try {
            const eol=document.eol===vscode.EndOfLine.CRLF ? "\r\n" : "\n";
            const {name,changes}=kitInsertion(document.getText(),part,message.point,eol,target);
            const edit=new vscode.WorkspaceEdit();
            for(const c of changes) edit.replace(document.uri,new vscode.Range(c.line,c.start,c.line,c.start+c.length),c.text);
            inserted=name.toLowerCase();editVersion=-1;quickEdit=undefined;
            void vscode.workspace.applyEdit(edit).then(ok=>{
              if (!ok) {fail("Could not add this part.");void update();}
            },error=>{fail(error.message);void update();});
          } catch(error) {fail(error.message);}
          return;
        }
        if (message.type==="transformHistory") {
          if (!panel.active || message.version!==serial || !editable.size || editVersion!==document.version ||
              document.isClosed || referenceLocked(document.uri) || typeof message.redo!=="boolean" || historyBusy) return;
          historyBusy=true;
          // Target the matching text editor explicitly. The focused webview has its own browser history.
          const column=vscode.window.visibleTextEditors.find(e=>e.document===document)?.viewColumn ?? vscode.ViewColumn.Beside;
          void (async()=>{
            try {
              const editor=await vscode.window.showTextDocument(document,{viewColumn:column,preserveFocus:false});
              if (vscode.window.activeTextEditor!==editor || editor.document!==document || document.version!==editVersion) return;
              await vscode.commands.executeCommand(message.redo?"redo":"undo");
              if (vscode.window.activeTextEditor===editor) panel.reveal(panel.viewColumn);
            } catch(error) {
              void panel.webview.postMessage({type:"transformError",message:error.message});
            } finally {historyBusy=false;}
          })();
          return;
        }
        if (message.type==="editTransform") {
          const source=editable.get(message.id);
          const fail=(message:string)=>void panel.webview.postMessage({type:"transformError",message});
          if (!source || message.version!==serial || document.version!==editVersion || document.isClosed || referenceLocked(document.uri)) {
            fail("The INI changed. Wait for the preview to refresh.");
            return;
          }
          try {
            const eol=document.eol===vscode.EndOfLine.CRLF ? "\r\n" : "\n";
            if (message.id==="models" && (message.mirrorAxis!==undefined || Object.keys(message.patch).length))
              throw Error("The root model only supports color edits.");
            const changes=message.mirrorAxis===undefined ? transformEdits(document.getText(),source,message.patch,eol) :
              mirrorEdits(document.getText(),source,resolvedParts.find(p=>p.id===message.id),message.mirrorAxis,eol,resolvedParts.map(p=>p.id));
            if (!changes.length && !message.color) { void update(); return; }
            const edit=new vscode.WorkspaceEdit();
            if (message.color) {
              const part=resolvedParts.find(p=>p.id===message.id);
              if (!part?.paint || part.collider || message.mirrorAxis!==undefined || typeof message.color!=="string")
                throw Error("No editable material for this part.");
              const created=await addMaterialEdit(edit,document,part,message.color);
              if (message.version!==serial || document.version!==editVersion || document.isClosed || !editable.has(message.id))
                throw Error("The preview changed. Select the part again.");
              awaitingMaterialIndex=created;
            }
            for (const change of changes) edit.replace(document.uri,
              new vscode.Range(change.line,change.start,change.line,change.start+change.length),change.text);
            editVersion=-1;
            void vscode.workspace.applyEdit(edit).then(ok=>{
              if (!ok) { fail("VS Code could not apply the edit."); void update(); }
            },error=>{fail(error.message);void update();});
          } catch(error) {fail(error.message);}
          return;
        }
        if (message.type==="transformResync") {
          if (message.version===serial) void update();
          return;
        }
        if (message.type === "entityRendered") {
          const next=stagedSources.get(message.version);
          if (message.applied && next && message.version===serial) {
            renderedVersion=serial;
            if (!fitPage) sendPalette();
            if (inserted) {void panel.webview.postMessage({type:"kitSelected",id:inserted});inserted=undefined;}
            knownAssets=message.digests ?? [];
            sources=next;
            const key=document.uri.toString();
            panels.set(key,panel);
            if (fitPage && fitTargets.has(key)) {
              void panel.webview.postMessage({type:"focusCollider",id:fitTargets.get(key)});
              fitTargets.delete(key);
            } else if (!fitPage) {
              const id=flightTarget.get(key),ids=compareTarget.get(key);
              if (id) {flightTarget.delete(key);void panel.webview.postMessage({type:"focusFlight",id});}
              if (ids) {compareTarget.delete(key);void panel.webview.postMessage({type:"compareMeshes",ids});}
            }
          }
          stagedSources.delete(message.version);
          return;
        }
        if (message.type === "openEntityPart") {
          if (typeof message.id==="string") void reveal(message.id).catch(e=>vscode.window.showErrorMessage(e.message));
          return;
        }
        if (message.type !== "ready" && message.type !== "selectEntity") return;
        if (message.type==="ready") knownAssets=[];
        entity = message.entity; appearance = message.appearance; loadout=message.loadout; modelSources = message.modelSources ?? {};
        void update();
      });
      let awaitingMaterialIndex=false;
      const edits = vscode.workspace.onDidChangeTextDocument(event=>{
        if (event.document !== document || !event.contentChanges.length) return;
        // A camera edit in a standalone plan doesn't change the model or its textures.
        if (shotPlan.standalone && renderedVersion===serial && !timer) {
          const next=screenshotViews(document.getText());
          const views=unitCameras(next.views,entity);
          if (next.standalone && views.length && views[0].variant===unitCameras(shotPlan.views,entity)[0]?.variant &&
              JSON.stringify(shotUnits(next.views))===JSON.stringify(shotUnits(shotPlan.views))) {
            shotPlan=next;
            editVersion=document.version;
            void panel.webview.postMessage({type:"shotUpdate",version:serial,shots:views});
            return;
          }
        }
        cancel();
        if (quickEdit && renderedVersion===serial && !referenceLocked(document.uri)) {
          const changes=quickEdit(document.getText());
          if (changes) {
            const previous=serial,version=++serial;
            resolvedParts=updatedParts(resolvedParts,changes);
            editVersion=document.version;
            renderedVersion=version;
            void panel.webview.postMessage({type:"entityTransforms",previous,version,changes,
              documentUri:document.uri.toString(),editable:[...editable.keys()]}).then(delivered=>{
              if (!delivered && serial===version) void update();
            });
            return;
          }
        }
        // Let the new material enter the index before replacing the live tint.
        timer=setTimeout(update,awaitingMaterialIndex ? 5000 : 350);
        awaitingMaterialIndex=false;
      });
      const indexed = onIndexChanged(()=>void update());
      const lodChanges=vscode.workspace.onDidChangeConfiguration(event=>{
        if (event.affectsConfiguration(lodSetting,document.uri)) void update();
      });
      panel.onDidDispose(()=>{
        live.delete(previewId);
        queries.dispose();
        search?.cancel();search?.dispose();previews.cancel();previews.dispose();
        placement?.cancel();placement?.dispose();
        lodChanges.dispose();kitSubscription?.dispose();
        const key=document.uri.toString();
        if(panels.get(key)===panel) panels.delete(key);
        if (fitPage) fitTargets.delete(key);
        else {flightTarget.delete(key);compareTarget.delete(key);}
        cancel();watched.forEach(stop=>stop());messages.dispose();edits.dispose();indexed.dispose();});
      showViewer(panel, document.uri, undefined, fitPage, !fitPage && screenshotViews(document.getText()).standalone);
    }
  });
  return vscode.Disposable.from(command, openSource, openBlend, modelProvider(false), modelProvider(true), openEntity, openFlight,
    compareMeshes, openColliderFit, reviewFit, entityProvider(false), entityProvider(true),
    vscode.window.registerCustomEditorProvider(viewType, { resolveCustomTextEditor }));
}

export { registerObjPreview };
