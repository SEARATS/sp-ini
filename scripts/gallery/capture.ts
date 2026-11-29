import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import { camera, delay, waitFor } from "./camera";
import { renderedModel } from "./webview";
import { inspectSpruance } from "./entity";

const command = <T = void>(id: string, ...args: unknown[]) => vscode.commands.executeCommand<T>(id, ...args);
function select(editor, position) {
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(editor.selection, vscode.TextEditorRevealType.InCenter);
}

const stockIni = () => vscode.Uri.file(path.join(process.env.SP_GALLERY_GAME,"Sea Power_Data/StreamingAssets/original/vessels/usn_dd_spruance_vls.ini"));
async function radarAnimation(screen:Awaited<ReturnType<typeof camera>>) {
  await screen.resize(880,540);
  await command("workbench.action.closeSidebar");
  await command("workbench.action.closeAuxiliaryBar");
  await command("vscode.openWith",stockIni(),"seapower-ini.entity",vscode.ViewColumn.One);
  await renderedModel(Number(process.env.SP_GALLERY_PORT),()=>{
    const canvas = document.querySelector<HTMLCanvasElement>('canvas[aria-label*="spruance"]');
    const toggle = document.querySelector<HTMLInputElement>("#animations");
    if (!canvas || !toggle || document.getElementById("animation-filter").hidden || !document.querySelector('[data-part-id="sps_40"]')) return "waiting for radar";
    for (const id of ["objects","arcs","colliders"]) {
      const input = document.querySelector<HTMLInputElement>("#"+id);
      if (input.checked) input.click();
    }
    if (!toggle.checked) toggle.click();
    document.querySelector<HTMLDetailsElement>("#outline").open=false;
    document.querySelector<HTMLButtonElement>("aside button").click();
    canvas.dispatchEvent(new WheelEvent("wheel",{deltaY:-3400,cancelable:true}));
    return "verified controls";
  });
  await screen.gif("33-radar-animation.gif","Rotating search radars on the stock Spruance VLS");
}

async function tarawaAnimations(screen:Awaited<ReturnType<typeof camera>>) {
  await screen.resize(940,620);
  await command("workbench.action.closeSidebar");
  await command("workbench.action.closeAuxiliaryBar");
  const uri=vscode.Uri.joinPath(stockIni(),"../usn_lha_tarawa.ini");
  await command("vscode.openWith",uri,"seapower-ini.entity",vscode.ViewColumn.One);
  const port=Number(process.env.SP_GALLERY_PORT);
  type Gallery={ready():boolean;aim(close:boolean):void;seekTaxi():boolean;step(seconds:number):{riding:boolean;doorsClosed:boolean}};
  async function frame(input:{close:boolean;i:number;last?:boolean}) {
    const gallery=(window as Window & {flightGallery?:Gallery}).flightGallery;
    if (!gallery?.ready()) return "waiting for stock Tarawa";
    const get=<T extends HTMLElement>(selector:string)=>document.querySelector<T>(selector);
    const checkbox=(selector:string,on:boolean)=>{
      const el=get<HTMLInputElement>(selector);
      if (el.checked!==on) el.click();
    };
    const recovery=get<HTMLElement>('[data-part-id="object:recoverypoint1"]');
    const outline=get<HTMLDetailsElement>("#outline");
    if (input.i===0) {
      const mode=get<HTMLSelectElement>("#entity-mode");
      mode.value="Flight";mode.dispatchEvent(new Event("change"));
      checkbox("#colliders",false);
      checkbox("#arcs",false);
      checkbox("#objects",!input.close);
      checkbox("#taxiPaths",!input.close);
      checkbox("#airPaths",!input.close);
      checkbox('[data-flight-phase="holding"]',false);
      outline.open=!input.close;
      if (input.close) {recovery.click();gallery.seekTaxi();}
      else {
        for (let el:HTMLElement=recovery;el;el=el.parentElement)
          if (el instanceof HTMLDetailsElement) el.open=true;
        recovery.scrollIntoView({block:"center"});
      }
      gallery.aim(input.close);
    }
    if (!input.close) {
      if (input.i===9) recovery.click();
      if (input.i===24) {
        get<HTMLDetailsElement>('details[data-branch="Objects"]').open=false;
        get<HTMLDetailsElement>("#aircraft-filter details").open=true;
        outline.scrollTop=outline.scrollHeight;
      }
      const button=get<HTMLButtonElement>('.aircraft-model-row button[aria-label^="Helo"]');
      if (input.i===32 || input.i===57) button.click();
      if (input.i===45) get<HTMLInputElement>('.aircraft-model-options:popover-open input').click();
    }
    const pose=gallery.step(input.close ? 0.30 : 0.12);
    if (pose.riding) document.body.dataset.galleryRide="true";
    if (input.last && (!document.body.dataset.galleryRide || !pose.doorsClosed))
      throw Error("Recovery capture ended before the aircraft rode the elevator and the hangar doors closed");
    return "verified controls";
  }
  await renderedModel(port,()=>document.querySelector("canvas") && (window as any).flightGallery?.ready() ? "verified controls" : document.querySelector("[role=status]")?.textContent);
  await screen.gif("34-flight-deck.gif","Tarawa recovery route and aircraft filters",66,i=>renderedModel(port,frame,{close:false,i}));
  const frames=112;
  await screen.gif("35-elevator-recovery.gif","Tarawa side elevator carrying a returning aircraft",frames,i=>renderedModel(port,frame,{close:true,i,last:i===frames-1}));
}

async function entityOverview(screen:Awaited<ReturnType<typeof camera>>) {
  await screen.resize(1160,625);
  await command("workbench.action.closeSidebar");
  await command("workbench.action.closeAuxiliaryBar");
  await command("vscode.openWith",stockIni(),"seapower-ini.entity",vscode.ViewColumn.One);
  const port=Number(process.env.SP_GALLERY_PORT);
  await renderedModel(port,inspectSpruance,"overview");
  await renderedModel(port,()=>{
    const outline=document.querySelector<HTMLDetailsElement>("#outline");
    outline.open=true;
    for (const branch of outline.querySelectorAll<HTMLDetailsElement>("details")) branch.open=false;
    outline.scrollTop=0;
    return document.querySelector<HTMLSelectElement>("#meshWireframe")?.value==="colored" ? "verified controls" : "waiting for Colored meshes";
  });
  await screen.pan(575,310,105,-90);
  await screen.capture("26-entity-preview","Spruance VLS with wireframe colliders and system arcs",{preview:true});
}

async function navigationGallery(screen:Awaited<ReturnType<typeof camera>>) {
  await screen.resize(1080,810);
  await command("workbench.action.closeAuxiliaryBar");
  const uri=vscode.Uri.joinPath(stockIni(),"../usn_lha_tarawa.ini");
  const doc=await vscode.workspace.openTextDocument(uri);
  const editor=await vscode.window.showTextDocument(doc);
  await vscode.extensions.getExtension("searats.seapower-ini").activate();
  const lines=doc.getText().split(/\r?\n/);
  const point=(prefix:string,from=0)=>{
    const line=lines.findIndex((text,i)=>i>=from && text.startsWith(prefix));
    assert.ok(line>=0,"Missing Tarawa line "+prefix);
    return new vscode.Position(line,2);
  };
  await command("vscode.executeDocumentSymbolProvider",uri);
  await command("outline.focus");
  await command("outline.followCursor");
  await vscode.window.showTextDocument(doc);
  const recovery=point("[RecoveryPoint2]");
  select(editor,recovery);
  // Align the source header with its selected Outline row near the bottom of the sidebar.
  const context=recovery.translate(-13);
  editor.revealRange(new vscode.Range(context,context),vscode.TextEditorRevealType.InCenter);
  await screen.capture("36-ini-outline","Tarawa recovery points in the Outline",{
    lines:["[RecoveryPoint2]"],after:4,outlineName:"RecoveryPoint2"
  });
  await command("workbench.action.closeSidebar");
  const system=point("[WeaponSystem3]");
  for (const [file,pos,alt] of [
    ["37-system-hover",system,"Close-up"],
    ["38-angle-hover",point("ElevationArc=",system.line),"Combined bearing, elevation and rest position"]
  ] as const) {
    await command("editor.action.hideHover");
    select(editor,pos);
    await command("vscode.executeHoverProvider",uri,pos);
    await command("editor.action.showHover");
    await screen.rendered(alt);
    await screen.capture(file,alt,{lines:[lines[pos.line].trim()],widget:".monaco-hover"});
  }
  await command("editor.action.hideHover");
}

async function capture(screen) {
  const workspace = vscode.workspace.workspaceFolders[0].uri;
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(workspace, "vessels/usn_dd_spruance_vls.ini"));
  let editor = await vscode.window.showTextDocument(doc);
  await vscode.extensions.getExtension("searats.seapower-ini").activate();
  await command("workbench.action.closeSidebar");
  await command("workbench.action.closeAuxiliaryBar");
  function position(text) {
    const lines = doc.getText().split(/\r\n|\r|\n/);
    const line = lines.findIndex(l => l.trim() === text);
    assert.ok(line >= 0, "Stock INI line missing: " + text);
    return new vscode.Position(line, Math.max(1, lines[line].indexOf("=") + 3));
  }
  async function hover(source, pos, file, title, expected, lineText) {
    await command("editor.action.hideHover");
    select(source, pos);
    await command("vscode.executeHoverProvider", source.document.uri, pos);
    await delay(180);
    for (let attempt = 0; ; attempt++) {
      await command("editor.action.showHover");
      try {
        for (const [alt, count] of Object.entries(expected)) await screen.rendered(alt, count);
        break;
      } catch (error) {
        if (attempt === 2) throw error;
        await command("editor.action.hideHover");
        await vscode.window.showTextDocument(source.document);
        select(source, pos);
      }
    }
    await screen.capture(file, title, { lines: [lineText], widget: ".monaco-hover" });
    await command("editor.action.hideHover");
  }

  const mesh = "Mesh=usn_dd_spruance_vls_deck", mat = "Material=usn_dd_spruance_vls_deck_mat.ini", header = "[Deck]";
  const p = position(mesh);
  const links = await command<vscode.DocumentLink[]>("vscode.executeLinkProvider", doc.uri);
  assert.ok(links.some(link => link.range.contains(p) && link.target));
  select(editor, p);
  await screen.capture("01-mesh-links", "Mesh and material links", { lines: [mesh, mat] });
  await hover(editor, p, "02-mesh-hover", "Wireframe and textured mesh", { "Object wireframe": 1, "Textured object": 1 }, mesh);
  await hover(editor, position(mat), "03-material-hover", "Lit material and texture maps", { "Lit material": 1, Texture: 3 }, mat);

  const collider = "Collider=usn_dd_spruance_vls_coll_hull_1";
  await hover(editor, position(collider), "04-mesh-collider", "Mesh collider geometry", { "Object wireframe": 1 }, collider);
  await hover(editor, position("[coll_rudder_port]"), "05-box-collider", "Box collider shape and dimensions", { "Collider shape": 1 }, "[coll_rudder_port]");
  const parts = ["ContainerBase=MK45_Gun_1", "Gun1=MK45_Barrel_1"];
  for (const part of parts) assert.ok(links.some(l => l.range.contains(position(part)) && l.target?.fragment.startsWith("L")), part);
  select(editor, position(parts[1]));
  await screen.capture("06-model-part-links", "Mount and barrel definitions", { lines: parts });
  await command("editor.action.revealDefinition");
  await waitFor(() => editor.selection.active.line === position("[MK45_Barrel_1]").line, "Gun definition");

  select(editor, p);
  await command("editor.action.revealDefinition");
  await waitFor(() => vscode.window.activeTextEditor?.document.uri.path.endsWith(".obj"), "OBJ source navigation");
  const source = vscode.window.activeTextEditor;
  const objectLine = "o usn_dd_spruance_vls_deck";
  await waitFor(() => source.document.lineAt(source.selection.active.line).text === objectLine, "OBJ object selection");
  const objPosition = new vscode.Position(source.selection.active.line, 6);
  await command("editor.unfold", { selectionLines: [objPosition.line], levels: 1 });
  await hover(source, objPosition, "07-obj-source-hover", "Object preview in OBJ source", { "Textured object": 1 }, objectLine);
  await command("editor.foldAll");
  await command("cursorTop");
  await screen.capture("08-obj-folding", "Collapsed OBJ objects", { lines: ["o usn_dd_spruance_vls", "o usn_dd_spruance_vls_coll_hull_1"] });
  await command("vscode.openWith", vscode.Uri.joinPath(workspace, "ships/usn_dd_spruance_vls/spruance_vls_exterior.obj"), "seapower-ini.obj", { preview: false });
  await delay(2200);
  await screen.capture("09-obj-preview", "Spruance VLS in the 3D preview", { canvas: true });

  editor = await vscode.window.showTextDocument(doc);
  const general = position("[General]");
  select(editor, general);
  await command("editor.fold", { selectionLines: [general.line], levels: 1, direction: "down" });
  await command("cursorDown");
  assert.ok(editor.selection.active.line > general.line + 1, "Expected a collapsed INI section");
  select(editor, general);
  await screen.capture("10-ini-folding", "Collapsed INI section", { lines: ["[General]"], after: 2 });
  await command("editor.unfold", { selectionLines: [general.line], levels: 1, direction: "down" });

  // All demonstration edits are made to the disposable stock INI copy.
  const armor = doc.getText().split(/\r\n|\r|\n/).findIndex(l => l.startsWith("ArmorType="));
  await editor.edit(edit => edit.replace(doc.lineAt(armor).range, "ArmorType=He"));
  select(editor, new vscode.Position(armor, 12));
  await command("editor.action.triggerSuggest");
  await screen.capture("11-completion", "Value completion", { lines: ["ArmorType=He"], widget: ".suggest-widget.visible" });
  await command("hideSuggestWidget");
  await editor.edit(edit => edit.replace(doc.lineAt(armor).range, "ArmorType=Heavy\nArmorType=Heavy\nArmorType=Minor"));
  select(editor, new vscode.Position(armor + 2, 3));
  await waitFor(() => vscode.languages.getDiagnostics(doc.uri).some(d => d.code === "conflicting-duplicate-key" &&
    d.range.start.line === armor + 2), "Conflicting duplicate diagnostic");
  await command("editor.action.showHover");
  await screen.capture("12-duplicate-diagnostics", "Duplicate warning and conflicting-value error", { lines: ["ArmorType=Heavy", "ArmorType=Minor"], widget: ".monaco-hover" });
  await command("editor.action.hideHover");
  await command("editor.action.codeAction", { kind: "quickfix", apply: "never" });
  await screen.capture("13-quick-fix", "Diagnostic quick fix", { lines: ["ArmorType=Minor"], widget: ".action-widget" });
  await screen.escape();
  await command("seapower-ini.suppress");
  await waitFor(() => doc.lineAt(armor + 2).text.endsWith("; sp-ini-ignore conflicting-duplicate-key"), "Inline suppression");
  await screen.capture("14-inline-suppression", "Same-line diagnostic suppression", { lines: ["ArmorType=Heavy", "ArmorType=Minor ; sp-ini-ignore"] });
  const section = position(header);
  select(editor, section);
  await command("seapower-ini.toggleSection");
  await waitFor(() => doc.lineAt(section.line).text.startsWith("; sp-ini-off"), "Comment section");
  await screen.capture("15-section-toggle", "Commented INI section", { lines: ["; sp-ini-off " + header, "; Mesh=usn_dd_spruance_vls_deck", "; Material=usn_dd_spruance_vls_deck_mat.ini"] });
  await command("seapower-ini.toggleSection");
  await doc.save();

  await command("seapower-ini.referencePreviews");
  const stock = stockIni();
  const ref = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(stock), { preview: true });
  select(ref, new vscode.Position(3, 1));
  await waitFor(() => vscode.window.tabGroups.activeTabGroup.activeTab?.isPreview, "Reference tab");
  await screen.capture("16-read-only-reference", "Read-only stock reference", { tab: true, lines: ["[General]", "UnitType=Vessel"] });
  const fbx = vscode.Uri.joinPath(workspace, "ships/usn_dd_spruance_vls/spruance_vls_exterior.fbx");
  if (await fs.stat(fbx.fsPath).then(() => true, () => false)) {
    await command("vscode.open", fbx);
    await waitFor(() => (vscode.window.tabGroups.activeTabGroup.activeTab?.input as vscode.TabInputCustom)?.viewType === "seapower-ini.fbx", "Default FBX viewer");
    await delay(2200);
    await screen.capture("17-fbx-preview", "Spruance VLS in the FBX viewer", { canvas: true });
  }
  await command("workbench.action.closeAllEditors");
  await screen.resize(920, 600);
  await command("vscode.openWith", stock, "seapower-ini.entity", vscode.ViewColumn.One);
  const port = Number(process.env.SP_GALLERY_PORT);
  await renderedModel(port, inspectSpruance, "mesh");
  await screen.capture("18-entity-mesh-hover", "Mesh tooltip on the assembled Spruance", { preview: [0,0.40,0.85,1] });
  await renderedModel(port, inspectSpruance, "trees");
  await screen.capture("22-entity-trees", "Meshes, colliders and system markers on the Spruance", { preview: [0,0,0.82,0.92] });
  await entityOverview(screen);
  await radarAnimation(screen);
  await screen.resize(920,600);
  await renderedModel(port,inspectSpruance,"overview");
  await renderedModel(port, inspectSpruance, "overlap");
  await screen.capture("23-collider-highlight", "Highlighted colliders with the weapon system first in the tooltip", { preview: [0,0.44,1,1] });
  await renderedModel(port, inspectSpruance, "sphere");
  await screen.capture("19-sphere-colliders", "Sphere collider wireframes and INI source tooltip", { preview: [0,0.40,0.95,1] });
  await renderedModel(port, inspectSpruance, "open");
  await waitFor(() => {
    const target = vscode.window.activeTextEditor;
    return target?.document.uri.toString() === stock.toString() && /^\[coll_/i.test(target.document.getText(target.selection))
      && target.document.lineAt(target.selection.start.line + 1).text.trim() === "Collider=Sphere";
  }, "Shift+click on the rendered sphere did not select its INI definition");
  const target = vscode.window.activeTextEditor;
  target.revealRange(target.selection, vscode.TextEditorRevealType.InCenter);
  await screen.capture("20-preview-definition", "Shift+click opens the collider definition beside the preview", { preview: true });
  await screen.resize(1180, 560);
  await renderedModel(port, inspectSpruance, "hierarchy");
  await waitFor(() => target.document.getText(target.selection) === "[VLS_Module_Fwd_{lr}_{rm}]", "Hierarchy link to repeat template");
  target.revealRange(target.selection, vscode.TextEditorRevealType.InCenter);
  await screen.capture("21-hierarchy-definition", "Repeated mesh and its source template", { preview: true });
  await command("workbench.action.closeAllEditors");
  await screen.resize(850,805);
  await command("vscode.openWith",stock,"seapower-ini.card",vscode.ViewColumn.One);
  await renderedModel(port,()=>{
    const profile=document.querySelector<HTMLImageElement>("#profile"), flag=document.querySelector<HTMLImageElement>("#flag");
    return profile?.getBoundingClientRect().height>0 && profile.naturalWidth && flag?.naturalWidth && document.querySelector("#reach-bars")?.textContent.includes("Anti-surface") && document.querySelector("#groups")?.textContent.includes("SPS-40") && document.querySelector("h1")?.textContent.includes("Spruance")
      ? "verified controls" : [document.querySelector("h1")?.textContent,profile?.naturalWidth,flag?.naturalWidth,document.querySelector("[role=status]")?.textContent].join(" / ");
  });
  await screen.capture("24-unit-card","Spruance VLS unit reference card",{preview:true});
  await screen.resize(720,435);
  await renderedModel(port,()=>{
    document.querySelector<HTMLButtonElement>("#tab-sensors")?.click();
    document.querySelector<HTMLButtonElement>('#sensors [data-topic="sensors/sps-40/"]')?.click();
    return document.querySelector<HTMLElement>("#entry-source")?.offsetHeight && document.querySelector("#entry-title")?.textContent==="SPS-40" ? "verified controls" : "waiting for sensor reference";
  });
  await screen.capture("27-sensor-card","Sensor reference linked from the Spruance unit card",{preview:true});
  await command("workbench.action.closeAllEditors");
  await screen.resize(940,460);
  const victor=await vscode.workspace.openTextDocument(vscode.Uri.joinPath(stock,"../../aircraft/raf_victor_k2.ini"));
  const text=await vscode.window.showTextDocument(victor);
  const line=victor.getText().split(/\r?\n/).findIndex(l=>l.startsWith("EmptyMass="));
  select(text,new vscode.Position(line,0));
  const hints=await command<vscode.InlayHint[]>("vscode.executeInlayHintProvider",victor.uri,new vscode.Range(line,0,line+5,0));
  assert.deepEqual(hints.map(h=>h.label),["kg","kg","N","Mach","nmi"]);
  await screen.capture("28-unit-hints","Unit hints on the stock Victor K2",{lines:["EmptyMass=51710","SpeedAndRange_Cruise=0.8"]});
  await navigationGallery(screen);
  await screen.finish();
}

export const run = async () => {
  const screen = await camera();
  try {
    if (process.env.SP_GALLERY_IMPORTS==="True") {
      await screen.resize(1050,702);
      await command("workbench.action.closeSidebar");
      await command("workbench.action.closeAuxiliaryBar");
      await command("seapower-ini.adjustImports");
      await renderedModel(Number(process.env.SP_GALLERY_PORT),()=>{
        if (!document.querySelector("#home")?.textContent) return "waiting for Adjust Imports";
        const home="D:/Modding/North Atlantic",base="D:/Sea Power/StreamingAssets/original",fleet="D:/Modding/Fleet Library";
        const paint="D:/Steam/workshop/content/1286220/100001",test="D:/Shared/Prototype",empty="D:/Modding/Tools";
        const items=[
          {name:"Base Game",dir:base,type:"Game",analysis:true,workspace:false,locked:true},
          {name:"Fleet Library",dir:fleet,type:"Local",analysis:true,workspace:true},
          {name:"Atlantic Liveries",dir:paint,type:"Workshop",analysis:true,workspace:false,locked:true},
          {name:"Prototype Assets",dir:test,type:"Misc",analysis:false,workspace:false},
          {name:"Mod Tools",dir:empty,type:"Local",analysis:true,workspace:false}
        ];
        for (const data of [{items,home},{available:[base,fleet,paint,test]},{used:{
          [fleet]:{direct:2,indirect:0,ambiguous:0,examples:["vessels/escort.ini · line 42 · frigate_hull","vessels/escort.ini · line 56 · radar_mast"]},
          [base]:{direct:1,indirect:1,ambiguous:0,examples:["vessels/escort.ini · line 18 · binocular_7x50"]}
        }}]) window.dispatchEvent(new MessageEvent("message",{data}));
        const rows=Array.from(document.querySelectorAll("tbody tr"));
        rows.find(row=>row.textContent.includes("Fleet Library")).querySelector("details").open=true;
        return rows.at(-1).matches(".empty") && rows.at(-1).textContent.includes("No importable data") ? "verified controls" : "unexpected order";
      });
      await screen.capture("39-adjust-imports","Adjust Imports with example projects",{preview:true});
    }
    else if (process.env.SP_GALLERY_FLIGHT_DECK==="True") await tarawaAnimations(screen);
    else if (process.env.SP_GALLERY_ENTITY_OVERVIEW==="True") await entityOverview(screen);
    else if (process.env.SP_GALLERY_NAVIGATION==="True") await navigationGallery(screen);
    else if (process.env.SP_GALLERY_ANIMATION_ONLY==="True") await radarAnimation(screen);
    else await capture(screen);
    await fs.writeFile(process.env.SP_GALLERY_RESULT, "ok");
  } catch (error) {
    await fs.writeFile(process.env.SP_GALLERY_RESULT, error.stack || error.message);
    throw error;
  } finally { screen.close(); }
};
