// Run only in the disposable workspace created by test/preview.ps1.
import assert from "node:assert/strict";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as vscode from "vscode";

async function waitFor(check, attempts=100) {
  for (let i = 0; i < attempts; i++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail("Timed out waiting for editor state: " + JSON.stringify(vscode.window.tabGroups.all.map(g => g.tabs.map(t => [t.label, (t.input instanceof vscode.TabInputCustom && t.input.viewType)]))));
}

export const run = async () => {
  const root = vscode.workspace.workspaceFolders[0].uri;
  assert.ok(root.path.endsWith("/preview-fixture"));
  // Limit Steam discovery in this disposable host and its language server to the fixture.
  process.env.STEAM_DIR = path.resolve(process.env.SEA_POWER_DIR, "../../..");
  process.env["ProgramFiles(x86)"] = process.env.STEAM_DIR;
  const sonar = vscode.Uri.joinPath(root, "nested-mod/sonar.ini");
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(sonar));
  await waitFor(() => vscode.window.activeTextEditor?.document.languageId === "seapower-ini");
  await waitFor(() => vscode.extensions.getExtension("searats.seapower-ini").isActive);
  const outline = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>("vscode.executeDocumentSymbolProvider", sonar);
  assert.deepEqual(outline[0].children.map(key => key.name), ["BladesCount", "MinNoiseClassificationTreshold"]);
  const unrelated = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, "unrelated.ini")));
  assert.equal(unrelated.document.languageId, "ini");
  const first = vscode.Uri.joinPath(root, "first.obj");
  await vscode.workspace.fs.writeFile(first, Buffer.from("# sample\no Mesh\nv 0 0 0\n"));
  await vscode.commands.executeCommand("vscode.openWith", first, "default");
  await waitFor(() => vscode.extensions.getExtension("searats.seapower-ini").isActive);
  const firstRanges = await vscode.commands.executeCommand<vscode.FoldingRange[]>("vscode.executeFoldingRangeProvider", first);
  assert.ok(firstRanges.some(range => range.start === 1 && range.end === 2), "OBJ source alone must activate folding");
  await vscode.commands.executeCommand("seapower-ini.referencePreviews");
  const local = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, "missions/demo.ini"));
  await vscode.window.showTextDocument(local, { preview: false });
  for (const [line, id] of [[2, "stock_sample"], [4, "workshop_sample"]] as const) {
    const editor = await vscode.window.showTextDocument(local);
    editor.selection = new vscode.Selection(line, 7, line, 7);
    await vscode.commands.executeCommand("editor.action.revealDefinition");
    await waitFor(() => vscode.window.activeTextEditor?.document.uri.path.endsWith("/" + id + ".ini"));
    const target = vscode.window.activeTextEditor;
    assert.ok(target.document.uri.path.endsWith("/" + id + ".ini"), target.document.uri.path);
    assert.equal(vscode.window.tabGroups.activeTabGroup.activeTab.isPreview, true);
    const prior = target.document.getText();
    await vscode.commands.executeCommand("default:type", { text: "x" });
    assert.equal(target.document.getText(), prior, "Reference should reject typing");
  }
  const group = vscode.window.tabGroups.activeTabGroup;
  assert.equal(group.tabs.filter(t => t.input instanceof vscode.TabInputText && t.input.uri.path.endsWith("/stock_sample.ini")).length, 0);
  const settings = vscode.workspace.getConfiguration("seapowerIni");
  async function found(line: number) {
    const refs = await vscode.commands.executeCommand<vscode.Location[]>("vscode.executeDefinitionProvider",local.uri,new vscode.Position(line,7));
    return refs.length > 0;
  }
  for (const [key,line,other] of [["search.game",2,4],["search.workshop",4,2]] as const) {
    await settings.update(key,false,vscode.ConfigurationTarget.Workspace);
    await vscode.commands.executeCommand("seapower-ini.refresh");
    assert.equal(await found(line),false,key);
    assert.equal(await found(other),true,key);
    await settings.update(key,true,vscode.ConfigurationTarget.Workspace);
    await vscode.commands.executeCommand("seapower-ini.refresh");
    assert.equal(await found(line),true,key);
  }
  // The remaining tests only need the fixture, not the user's subscribed mods.
  await settings.update("search.workshop",false,vscode.ConfigurationTarget.Workspace);
  await vscode.commands.executeCommand("seapower-ini.refresh");
  const blank=vscode.Uri.joinPath(root,"campaigns/Blank/campaign.ini");
  const campaign=vscode.Uri.joinPath(root,"campaigns/Trial/campaign.ini");
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(blank));
  const starter=await vscode.commands.executeCommand<vscode.CompletionList>("vscode.executeCompletionItemProvider",blank,new vscode.Position(0,0));
  assert.ok(starter.items.some(item=>item.label==="Linear campaign"));
  const sequence=await vscode.workspace.openTextDocument(campaign);
  await vscode.window.showTextDocument(sequence);
  assert.equal(sequence.languageId,"seapower-ini");
  const missingMission=()=>vscode.languages.getDiagnostics(campaign).some(d=>d.code==="missing-reference" && d.range.start.line===10);
  await waitFor(missingMission);
  const parents=await vscode.commands.executeCommand<vscode.Location[]>("vscode.executeDefinitionProvider",campaign,new vscode.Position(9,8));
  assert.equal(parents[0]?.range.start.line,4);
  const mission=vscode.Uri.joinPath(root,"campaigns/Trial/missions/First action.ini");
  await fs.writeFile(mission.fsPath,"[Mission]\n");
  await waitFor(()=>!missingMission(),300);
  const battle=await vscode.commands.executeCommand<vscode.Location[]>("vscode.executeDefinitionProvider",campaign,new vscode.Position(10,20));
  assert.equal(battle[0]?.uri.fsPath,mission.fsPath);
  assert.equal(sequence.version,1);
  await vscode.commands.executeCommand("seapower-ini.openCampaign",campaign);
  await waitFor(()=>vscode.window.tabGroups.all.some(g=>g.tabs.some(t=>t.input instanceof vscode.TabInputCustom &&
    t.input.viewType==="seapower-ini.campaign" && t.input.uri.path===campaign.path)));
  await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
  // The installed mod is outside the workspace. Simulate an external modeller,
  // including a previously missing directory, object edits and a rename.
  const game=path.resolve(root.fsPath,"../steamapps/common/Sea Power");
  const folder="assets/models/land_units/wp_car_ural_4320/";
  const dir=path.join(game,"Sea Power_Data/StreamingAssets/Ural Replacement Pack",folder);
  const target=vscode.Uri.joinPath(root,"vessels/ural.ini");
  const ural=await vscode.workspace.openTextDocument(target);
  await vscode.window.showTextDocument(ural);
  const missing=(line:number,code="missing-reference")=>vscode.languages.getDiagnostics(target)
    .some(d=>d.range.start.line===line && d.code===code);
  const definition=async(line:number)=> (await vscode.commands.executeCommand<vscode.Location[]>(
    "vscode.executeDefinitionProvider",target,new vscode.Position(line,12)))?.[0]?.uri.fsPath;
  await waitFor(()=>missing(7) && missing(10) && missing(12));
  const model=path.join(dir,"cargo_bed_folded.obj"),material=path.join(dir,"bed_folded_material.ini");
  const mesh=(name:string)=>"o "+name+"\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
  await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(model,mesh("wrong"));
  await fs.writeFile(material,"[Material]\n");
  await fs.writeFile(path.join(dir,"paint.png"),Buffer.alloc(0));
  await waitFor(()=>!missing(7) && !missing(10) && !missing(12),300);
  assert.ok(missing(8,"missing-prefab-mesh"),"The wrong OBJ object should be flagged");
  assert.equal(path.relative(material,await definition(10)),"");
  await fs.writeFile(model,mesh("cargo_bed_folded"));
  await waitFor(()=>!missing(8,"missing-prefab-mesh"),300);
  await fs.rename(material,material+".old");
  await waitFor(()=>missing(10),300);
  await fs.rename(material+".old",material);
  await waitFor(()=>!missing(10),300);
  await fs.unlink(model);
  await waitFor(()=>missing(7),300);
  assert.equal(ural.version,1);
  const lookup = vscode.Uri.joinPath(root,"vessels/lookup.ini");
  await vscode.workspace.openTextDocument(lookup);
  const lookupPaths = async (line:number) => (await vscode.commands.executeCommand<vscode.Location[]>(
    "vscode.executeDefinitionProvider",lookup,new vscode.Position(line,line===2 ? 20 : 8))).map(r=>path.relative(root.fsPath,r.uri.fsPath).split(path.sep).join("/"));
  for (const tree of ["Assets","Export"]) {
    // Another folder inside the workspace also contains example data. Isolate the two project search origins.
    await settings.update("search.projectRoot",false,vscode.ConfigurationTarget.Workspace);
    await settings.update("searchPaths.directory",tree,vscode.ConfigurationTarget.Workspace);
    await vscode.commands.executeCommand("seapower-ini.refresh");
    assert.deepEqual(await lookupPaths(2),[tree+"/Resources/ships/paint.mat"]);
    assert.deepEqual(await lookupPaths(4),[tree+"/StreamingAssets/original/vessels/project_ship.ini"]);
  }
  for (const [key,line,other] of [["search.resources",2,4],["search.data",4,2]] as const) {
    await settings.update(key,false,vscode.ConfigurationTarget.Workspace);
    await vscode.commands.executeCommand("seapower-ini.refresh");
    assert.deepEqual(await lookupPaths(line),[]);
    assert.equal((await lookupPaths(other)).length,1);
    await settings.update(key,true,vscode.ConfigurationTarget.Workspace);
  }
  await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(root,"ships"));
  await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(root,"ships/paint.mat"),Buffer.from("Material:"));
  await settings.update("search.projectRoot",true,vscode.ConfigurationTarget.Workspace);
  await waitFor(async()=>(await lookupPaths(2))[0] === "ships/paint.mat");
  await settings.update("search.order",["resources","projectRoot"],vscode.ConfigurationTarget.Workspace);
  await waitFor(async()=>(await lookupPaths(2))[0] === "Export/Resources/ships/paint.mat");
  await vscode.commands.executeCommand("seapower-ini.refresh");
  await vscode.window.showTextDocument(local);
  await vscode.commands.executeCommand("default:type", { text: "x" });
  assert.ok(local.isDirty, "Local mod should accept typing");
  await vscode.commands.executeCommand("workbench.action.files.revert");
  const meshIni = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, "vessels/mesh.ini"));
  const meshEditor = await vscode.window.showTextDocument(meshIni);
  const hullLine = meshIni.getText().split(/\r?\n/).findIndex(line => line === "Mesh=Hull");
  const list = await vscode.commands.executeCommand<vscode.CompletionList>("vscode.executeCompletionItemProvider",meshIni.uri,new vscode.Position(hullLine,9));
  const hull = list.items.filter(i=>["Hull","Hull_Col"].includes(String(i.label))).sort((a,b)=>a.sortText.localeCompare(b.sortText));
  assert.deepEqual(hull.map(i=>i.label),["Hull_Col","Hull"]);
  meshEditor.selection = new vscode.Selection(4, 6, 4, 6);
  const definitions = await vscode.commands.executeCommand<vscode.Location[]>("vscode.executeDefinitionProvider", meshIni.uri, meshEditor.selection.active);
  assert.ok(definitions.some(d => d.uri?.path.endsWith("/mesh.obj") && d.range.start.line === 3), JSON.stringify(definitions));
  await vscode.commands.executeCommand("editor.action.revealDefinition");
  await waitFor(() => vscode.window.activeTextEditor?.document.uri.path.endsWith("/mesh.obj"));
  const meshSource = vscode.window.activeTextEditor;
  assert.ok(meshSource?.document.uri.path.endsWith("/mesh.obj"), "Mesh definition opened " + JSON.stringify(vscode.window.tabGroups.activeTabGroup.activeTab?.input));
  assert.equal(meshSource.selection.active.line, 3);
  for (const [uri, line, char] of [[meshSource.document.uri, 3, 3], [meshIni.uri, 4, 6]] as const) {
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>("vscode.executeHoverProvider", uri, new vscode.Position(line, char));
    assert.ok(hovers.some(h => h.contents.some(c => (typeof c === "object" && c.value)?.toString().includes("data:image/png;base64,"))), "Mesh hover should contain an image");
  }
  const editSource = await vscode.window.showTextDocument(meshIni);
  await waitFor(() => vscode.languages.getDiagnostics(meshIni.uri).some(d => d.code === "invalid-value"));
  const fixes = await vscode.commands.executeCommand<vscode.CodeAction[]>("vscode.executeCodeActionProvider", meshIni.uri, meshIni.lineAt(6).range);
  const suppress = fixes.find(f => f.title === "Suppress invalid-value on this line");
  assert.ok(suppress?.edit);
  await vscode.workspace.applyEdit(suppress.edit);
  assert.equal(meshIni.lineAt(6).text, "ArmorType=Typo ; sp-ini-ignore invalid-value");
  await waitFor(() => !vscode.languages.getDiagnostics(meshIni.uri).some(d => d.code === "invalid-value"));
  editSource.selection = new vscode.Selection(4, 0, 4, 0);
  await vscode.commands.executeCommand("seapower-ini.toggleSection");
  await waitFor(() => meshIni.lineAt(4).text === "; Mesh=Part");
  await vscode.commands.executeCommand("seapower-ini.toggleSection");
  await waitFor(() => meshIni.lineAt(4).text === "Mesh=Part");
  await meshIni.save();
  const iniRanges = await vscode.commands.executeCommand<vscode.FoldingRange[]>("vscode.executeFoldingRangeProvider", local.uri);
  assert.ok(iniRanges.some(range => range.start === 1 && range.end === 2));
  const obj = vscode.Uri.joinPath(root, "triangle.obj");
  await vscode.workspace.fs.writeFile(obj, Buffer.from("o Triangle\ng Face\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\no Second\nf 3 2 1\n"));
  const groups = () => vscode.window.tabGroups.all.map(g => g.activeTab?.input);
  await vscode.commands.executeCommand("vscode.open", obj);
  await waitFor(() => groups().some(t => t instanceof vscode.TabInputCustom && t.viewType === "seapower-ini.obj" && t.uri.path === obj.path));
  assert.equal(vscode.window.tabGroups.all.length, 1, "Opening an OBJ should keep a single group by default");
  assert.ok(!vscode.window.tabGroups.all.flatMap(g => g.tabs).some(({ input }) =>
    input instanceof vscode.TabInputText && input.uri.path === obj.path));
  await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
  await vscode.workspace.getConfiguration("seapowerIni").update("obj.openSourceBeside", true, vscode.ConfigurationTarget.Workspace);
  await vscode.commands.executeCommand("vscode.open", obj);
  await waitFor(() => groups().some(t => t instanceof vscode.TabInputCustom && t.viewType === "seapower-ini.obj" && t.uri.path === obj.path) &&
    groups().some(t => t instanceof vscode.TabInputText && t.uri.path === obj.path));
  const objRanges = await vscode.commands.executeCommand<vscode.FoldingRange[]>("vscode.executeFoldingRangeProvider", obj);
  assert.ok(objRanges.some(range => range.start === 0 && range.end === 5));
  assert.ok(objRanges.some(range => range.start === 1 && range.end === 5));
  await vscode.commands.executeCommand("workbench.action.closeAllEditors");
  await vscode.workspace.getConfiguration("workbench").update("editorAssociations", { "*.obj": "default" }, vscode.ConfigurationTarget.Workspace);
  await vscode.commands.executeCommand("vscode.open", obj);
  await waitFor(() => vscode.window.activeTextEditor?.document.uri.path === obj.path);
  assert.ok(!groups().some(t => t instanceof vscode.TabInputCustom && t.viewType === "seapower-ini.obj"));
  const source = vscode.window.activeTextEditor;
  await waitFor(() => source.visibleRanges.some(range => range.start.line === 6));
  source.selection = new vscode.Selection(0, 0, 0, 0);
  await vscode.commands.executeCommand("cursorDown");
  assert.equal(source.selection.active.line, 6, "First object's body should be folded");
  await vscode.commands.executeCommand("cursorDown");
  assert.equal(source.selection.active.line, 8, "Second object's body should be folded");
  await vscode.commands.executeCommand("editor.unfold", { selectionLines: [0], levels: 1 });
  source.selection = new vscode.Selection(0, 0, 0, 0);
  await vscode.commands.executeCommand("cursorDown");
  assert.equal(source.selection.active.line, 1, "Individual objects can be expanded");
  const file=vscode.Uri.joinPath(root,"missions/old.ini");
  const initial=["[Mission]","[Environment]","MapCenterLatitude=-54","MapCenterLongitude=-36","[Taskforce1Vessel1]","Type=stock_sample","RelativePositionInNM=60,0,-60","[Taskforce1Submarine1]","RelativePositionInNM=-60,Deep,0",""].join("\n");
  await vscode.workspace.fs.writeFile(file,Buffer.from(initial));
  const d=await vscode.workspace.openTextDocument(file);
  await vscode.window.showTextDocument(d);
  const actions=await vscode.commands.executeCommand<vscode.CodeAction[]>("vscode.executeCodeActionProvider",file,d.lineAt(6).range);
  const single=actions.find(a=>a.title==="Use GeoPosition for Taskforce1Vessel1");
  assert.ok(single,JSON.stringify(actions.map(a=>a.title)));
  const lenses=await vscode.commands.executeCommand<vscode.CodeLens[]>("vscode.executeCodeLensProvider",file,100);
  const bulk=lenses.find(l=>l.command?.title==="Convert 2 unit positions to GeoPosition");
  assert.ok(bulk);
  await vscode.commands.executeCommand(single.command.command,...single.command.arguments);
  await waitFor(()=>d.getText()===initial.replace("RelativePositionInNM=60,0,-60","GeoPosition=-55,-35,0"));
  await vscode.window.showTextDocument(d,{preview:false});
  await waitFor(()=>vscode.window.activeTextEditor?.document===d);
  await vscode.commands.executeCommand("undo");
  await waitFor(()=>d.getText()===initial);
  await vscode.commands.executeCommand("seapower-ini.convertCoordinates",file);
  await waitFor(()=>d.getText().includes("GeoPosition=-54,-37,Deep")&&!d.getText().includes("RelativePosition"));
  await vscode.window.showTextDocument(d,{preview:false});
  await waitFor(()=>vscode.window.activeTextEditor?.document===d);
  await vscode.commands.executeCommand("undo");
  await waitFor(()=>d.getText()===initial);
  await vscode.commands.executeCommand("seapower-ini.openScenario",file);
  await waitFor(()=>vscode.window.tabGroups.all.some(g=>g.tabs.some(t=>t.input instanceof vscode.TabInputCustom &&
    t.input.viewType==="seapower-ini.scenario" && t.input.uri.path===file.path)));
  await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(root, "preview-test-passed"), Buffer.from("ok"));
};
