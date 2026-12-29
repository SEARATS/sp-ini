// Pass this module to an isolated VS Code extension host with --extensionTestsPath.
import assert from "node:assert/strict";
import * as vscode from "vscode";

export const run = async () => {
  if (!vscode.workspace.isTrusted) {
    const local=await vscode.workspace.openTextDocument({language:"seapower-ini",content:"[General]\nValue = 1\nValue=2"});
    await vscode.window.showTextDocument(local);
    await vscode.extensions.getExtension("searats.seapower-ini").activate();
    const outline=await vscode.commands.executeCommand<vscode.DocumentSymbol[]>("vscode.executeDocumentSymbolProvider",local.uri);
    assert.equal(outline[0].name,"General");
    const conflict=()=>vscode.languages.getDiagnostics(local.uri).some(d=>d.code==="conflicting-duplicate-key");
    for(let i=0;i<30&&!conflict();i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.ok(conflict());
    const commands=await vscode.commands.getCommands();
    assert.ok(commands.includes("seapower-ini.openManual"));
    for(const command of ["refresh","openInGame","startPreviewMcp","exportBlendFBX","openCampaign"])
      assert.ok(!commands.includes("seapower-ini."+command),command);
    return;
  }
  const file = vscode.Uri.file(process.env.SEAPOWER_TEST_MISSION);
  const doc = await vscode.workspace.openTextDocument(file);
  assert.equal(doc.languageId, "seapower-ini", "stock missions should select Sea Power INI automatically");
  const editor = await vscode.window.showTextDocument(doc);
  const sample = await vscode.workspace.openTextDocument({ language: "seapower-ini",
    content: "[Mission]\n[Taskforce1Vessel1]\nType=" + process.env.SEAPOWER_TEST_UNIT + "\n" });
  await vscode.window.showTextDocument(sample);
  const extension = vscode.extensions.getExtension("searats.seapower-ini");
  await extension.activate();
  const request = <T>(name: string, ...args: unknown[]) => vscode.commands.executeCommand<T>("vscode.execute" + name + "Provider", sample.uri, ...args);
  const pos = new vscode.Position(2, sample.lineAt(2).text.length);
  const completion = await request<vscode.CompletionList>("CompletionItem", pos);
  assert.ok(completion.items.some(i => i.label === process.env.SEAPOWER_TEST_UNIT), "unit completion");
  const definitions = await request<(vscode.Location | vscode.LocationLink)[]>("Definition", pos.translate(0, -1));
  assert.ok(definitions.some(d => ("uri" in d ? d.uri : d.targetUri).fsPath.toLowerCase().endsWith(process.env.SEAPOWER_TEST_UNIT.toLowerCase() + ".ini")), "unit definition");
  assert.ok((await request<vscode.Hover[]>("Hover", pos.translate(0, -1))).length, "unit hover");
  assert.equal((await request<vscode.DocumentSymbol[]>("DocumentSymbol")).length, 2);
  const links=await request<vscode.DocumentLink[]>("Link");
  const source=links.find(link=>link.target?.scheme==="command" && link.target.path==="seapower-ini.openSource");
  assert.ok(source,"unit link opens text source");
  const args=JSON.parse(source.target.query);
  await vscode.commands.executeCommand(source.target.path,...args);
  const opened=vscode.window.activeTextEditor;
  assert.equal(opened.document.uri.toString(),args[0]);
  assert.equal(opened.selection.active.line,args[1]);
  assert.ok(vscode.window.tabGroups.activeTabGroup.activeTab.input instanceof vscode.TabInputText);
  const origin=await vscode.window.showTextDocument(sample);
  origin.selection=new vscode.Selection(pos.translate(0,-1),pos.translate(0,-1));
  await vscode.commands.executeCommand("editor.action.revealDefinition");
  for (let i=0;i<40 && vscode.window.activeTextEditor?.document.uri.toString()!==args[0];i++)
    await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(vscode.window.activeTextEditor?.document.uri.toString(),args[0],"Go to Definition opens text");
  const vessel = await vscode.workspace.openTextDocument({ language: "seapower-ini",
    content: "[General]\nUnitType=Vessel\nArmorType=Heavyd\n[SensorSystem1]\nSystemName=SPS-48" });
  await vscode.window.showTextDocument(vessel);
  const checkArmor = async invalid => {
    for (let i = 0; i < 80; i++) {
      const issues = vscode.languages.getDiagnostics(vessel.uri);
      if (issues.some(d => d.severity === vscode.DiagnosticSeverity.Error && d.message.includes("Heavyd")) === invalid) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail("Expected armor error present=" + invalid);
  };
  await checkArmor(true);
  const quickFix=(line:number)=>vscode.commands.executeCommand<vscode.CodeAction[]>("vscode.executeCodeActionProvider",
    vessel.uri,vessel.lineAt(line).range,vscode.CodeActionKind.QuickFix.value);
  const missing=(a:vscode.CodeAction)=>a.command?.command==="seapower-ini.applyMissingEntry";
  const headerFixes=await quickFix(0);
  const add=headerFixes.find(a=>missing(a) && a.title==="Add [AI]");
  assert.ok(add,"a missing section has a targeted Quick Fix");
  assert.ok(headerFixes.some(a=>missing(a) && a.title.startsWith("Set ") && a.title.includes(" in [General]")));
  assert.ok(!(await quickFix(1)).some(missing),"an unrelated line has no missing-entry fix");
  assert.ok(!(await vscode.commands.getCommands()).includes("seapower-ini.fixMissingEntry"),"no standalone missing-entry command");
  await vscode.commands.executeCommand(add.command.command,...add.command.arguments);
  assert.ok(vessel.getText().includes("[AI]"));
  const sensors = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>("vscode.executeDefinitionProvider", vessel.uri, new vscode.Position(4, 13));
  assert.ok(sensors.some(d => ("uri" in d ? d.uri : d.targetUri).fsPath.endsWith("sensors.ini")));
  const edit = new vscode.WorkspaceEdit();
  edit.replace(vessel.uri, new vscode.Range(2, 10, 2, 16), "Heavy");
  assert.ok(await vscode.workspace.applyEdit(edit));
  await checkArmor(false);
  const query="vscode.execute";
  const types=await request<(vscode.Location|vscode.LocationLink)[]>("TypeDefinition",new vscode.Position(1,2));
  assert.ok(types.some(d=>("uri" in d?d.uri:d.targetUri).fsPath.toLowerCase().endsWith(process.env.SEAPOWER_TEST_UNIT+".ini")));
  const workspaceSymbols=await vscode.commands.executeCommand<vscode.SymbolInformation[]>(query+"WorkspaceSymbolProvider",process.env.SEAPOWER_TEST_UNIT);
  assert.ok(workspaceSymbols.some(s=>s.name===process.env.SEAPOWER_TEST_UNIT));
  const rig=await vscode.workspace.openTextDocument({language:"seapower-ini",content:
    "[--- Rig ---]\n[Submodels]\nSubmodel1=TestPart\n[TestPart]\nMesh=TestPart\nPosition  =  1,2,3\n[SensorSystem1]\nMount=TestPart\n[Properties]\n_Tint=Color,{*}F0A8"});
  await vscode.window.showTextDocument(rig);
  const part=new vscode.Position(3,2);
  const exec=<T>(name:string,...args:unknown[])=>vscode.commands.executeCommand<T>(query+name+"Provider",rig.uri,...args);
  assert.equal((await exec<vscode.DocumentSymbol[]>("DocumentSymbol"))[0].name,"Rig");
  const hits=await exec<vscode.Location[]>("Reference",part);
  assert.deepEqual(hits.filter(h=>h.uri.toString()===rig.uri.toString()).map(h=>h.range.start.line).sort(),[2,3,7]);
  assert.equal((await vscode.commands.executeCommand<vscode.DocumentHighlight[]>("vscode.executeDocumentHighlights",rig.uri,part)).length,3);
  const rename=await exec<vscode.WorkspaceEdit>("DocumentRename",part,"NewPart");
  assert.deepEqual(rename.get(rig.uri).map(e=>e.range.start.line).sort(),[2,3,7]);
  const lens=(await exec<vscode.CodeLens[]>("CodeLens")).find(l=>l.command?.command==="seapower-ini.showReferences");
  assert.equal(lens.command.title,"2 references");
  assert.deepEqual(lens.command.arguments[2].map(hit=>hit.range.start.line),[2,7]);
  await vscode.commands.executeCommand(lens.command.command,...lens.command.arguments);
  assert.equal(vscode.window.activeTextEditor?.document.uri.toString(),rig.uri.toString());
  await vscode.commands.executeCommand("closeReferenceSearch");
  assert.equal(vscode.workspace.getConfiguration("outline",rig).get("showProperties"),false);
  assert.equal((await exec<vscode.SignatureHelp>("SignatureHelp",new vscode.Position(5,15))).signatures[0].parameters.length,3);
  const colors=await exec<vscode.ColorInformation[]>("DocumentColor");
  assert.equal(colors.length,1);
  const presentations=await vscode.commands.executeCommand<vscode.ColorPresentation[]>(query+"ColorPresentationProvider",colors[0].color,{uri:rig.uri,range:colors[0].range});
  assert.equal(presentations[0].label,"{*}FF00AA88");
  assert.ok((await exec<vscode.SelectionRange[]>("SelectionRange",[new vscode.Position(5,15)]))[0].parent);
  const edits=await exec<vscode.TextEdit[]>("FormatDocument",{tabSize:4,insertSpaces:true});
  assert.ok(edits.length && edits.every(e=>e.range.start.line===5 && e.range.end.line===5));
  const selected=await exec<vscode.TextEdit[]>("FormatRange",rig.lineAt(5).range,{tabSize:4,insertSpaces:true});
  assert.ok(selected.length && selected.every(e=>e.range.start.line===5));
  const typed=await exec<vscode.TextEdit[]>("FormatOnType",new vscode.Position(6,0),"\n",{tabSize:4,insertSpaces:true});
  assert.ok(typed.length && typed.every(e=>e.range.start.line===5));
  const formatted=new vscode.WorkspaceEdit();
  formatted.set(rig.uri,edits);
  assert.ok(await vscode.workspace.applyEdit(formatted));
  assert.equal(rig.lineAt(5).text,"Position=1,2,3");
  const colliders=await vscode.workspace.openTextDocument({language:"seapower-ini",content:
    "[Colliders]\nMeshCollider1=DeckCol\n[DeckCol]\nCollider=DeckCol\n[FlightDeck]\nCollider=DeckCol"});
  const colliderRename=await vscode.commands.executeCommand<vscode.WorkspaceEdit>("vscode.executeDocumentRenameProvider",
    colliders.uri,new vscode.Position(5,11),"FlightDeckCol");
  assert.deepEqual(colliderRename.get(colliders.uri).map(e=>e.range.start.line).sort(),[1,2,5]);
  const ship=await vscode.workspace.openTextDocument({language:"seapower-ini",content:opened.document.getText()});
  const anglesLine=ship.getText().split(/\r?\n/).findIndex(s=>/^FiringArcs=70,-160/i.test(s));
  assert.ok(anglesLine>=0,"stock Tarawa aft mount");
  const arcHover=await vscode.commands.executeCommand<vscode.Hover[]>("vscode.executeHoverProvider",ship.uri,new vscode.Position(anglesLine,3));
  assert.ok(arcHover.some(h=>h.contents.some(c=>typeof c==="object" && "value" in c &&
    c.value.includes("180° bearing, 0° elevation") && c.value.includes("![Elevation"))));
  const radarLine=ship.getText().split(/\r?\n/).findIndex(s=>/^Collider=coll_sps52\s*$/i.test(s));
  assert.ok(radarLine>=0,"stock Tarawa radar collider");
  const referenceLines=await vscode.commands.executeCommand<vscode.Location[]>("vscode.executeReferenceProvider",
    ship.uri,ship.lineAt(radarLine).range.end);
  assert.equal(referenceLines.length,3,"Tarawa collider references at the end of its system binding");
  assert.ok(referenceLines.every(r=>r.uri.toString()===ship.uri.toString()));
  const header=referenceLines.find(r=>ship.lineAt(r.range.start.line).text.startsWith("["));
  const lenses=await vscode.commands.executeCommand<vscode.CodeLens[]>("vscode.executeCodeLensProvider",ship.uri);
  assert.ok(lenses.some(l=>l.range.start.line===header.range.start.line && l.command?.command==="seapower-ini.showReferences"));
  const shipRename=await vscode.commands.executeCommand<vscode.WorkspaceEdit>("vscode.executeDocumentRenameProvider",
    ship.uri,new vscode.Position(radarLine,12),"test_radar_collider");
  assert.deepEqual(shipRename.get(ship.uri).map(e=>ship.lineAt(e.range.start.line).text.trim()).sort(),
    ["Collider=coll_sps52","[coll_sps52]",ship.getText().match(/^Collider\d+=coll_sps52\s*$/im)[0].trim()].sort());
  const nested=await vscode.workspace.openTextDocument({language:"seapower-ini",content:"[ === Flight === ]\n[ --- Taxi --- ]\n[TaxiPoint1]\nPosition=1,2,3"});
  const promoteAt=(line:number)=>vscode.commands.executeCommand<vscode.CodeAction[]>(query+"CodeActionProvider",
    nested.uri,nested.lineAt(line).range,vscode.CodeActionKind.RefactorRewrite.value);
  assert.ok(!(await promoteAt(2)).some(a=>a.title==="Increase Header Priority"));
  const promote=(await promoteAt(1)).find(a=>a.title==="Increase Header Priority");
  assert.ok(promote?.edit && await vscode.workspace.applyEdit(promote.edit));
  assert.equal(nested.lineAt(1).text,"[ === Taxi === ]");
  const inlineDoc=await vscode.workspace.openTextDocument({language:"seapower-ini",content:"[General]\nUnitType=Vessel\nArmorType=Heav"});
  const inlineEditor=await vscode.window.showTextDocument(inlineDoc);
  const end=inlineDoc.lineAt(2).range.end;
  inlineEditor.selection=new vscode.Selection(end,end);
  await vscode.commands.executeCommand("editor.action.inlineSuggest.trigger");
  for (let attempt=0;attempt<20 && inlineDoc.lineAt(2).text!=="ArmorType=Heavy";attempt++) {
    await new Promise(r=>setTimeout(r,100));
    await vscode.commands.executeCommand("editor.action.inlineSuggest.commit");
  }
  assert.equal(inlineDoc.lineAt(2).text,"ArmorType=Heavy");
  await vscode.window.showTextDocument(editor.document);
  console.log("Sea Power INI navigation and editing smoke checks passed.");
};
