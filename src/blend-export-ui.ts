import * as vscode from "vscode";
import {requireWritableImport} from "./reference-access";
import { basename, dirname, extname } from "node:path";
import { blendScales, exportBlend, findBlender, materialPath, outputStat, type ExportFormat } from "./blend-export";
import { exportReferencedMeshes, referencedMeshNames } from "./referenced-mesh-export";

async function projectMeshNames(source:vscode.Uri, token:vscode.CancellationToken) {
  const folder = vscode.workspace.getWorkspaceFolder(source);
  const roots = folder ? [folder.uri] : vscode.workspace.workspaceFolders?.map(f=>f.uri) ?? [vscode.Uri.file(dirname(source.fsPath))];
  const dirty = new Map(vscode.workspace.textDocuments.filter(doc=>doc.isDirty).map(doc=>[doc.uri.toString(),doc]));
  const names = new Set<string>();
  for (const root of roots) {
    const files = await vscode.workspace.findFiles(new vscode.RelativePattern(root, "**/*.[iI][nN][iI]"),
      "**/{.git,node_modules,Library}/**", undefined, token);
    for (let i=0; i<files.length && !token.isCancellationRequested; i+=16) {
      await Promise.all(files.slice(i,i+16).map(async uri=>{
        const text = dirty.get(uri.toString())?.getText() ?? Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("utf8");
        for (const name of referencedMeshNames(text)) names.add(name);
      }));
    }
  }
  return names;
}

async function exportProjectMeshes(context:vscode.ExtensionContext, target?:vscode.Uri | {spIniExportUri?:string}) {
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  const source = target && "fsPath" in target ? target :
    target && "spIniExportUri" in target && target.spIniExportUri ? vscode.Uri.parse(target.spIniExportUri) :
    tab instanceof vscode.TabInputCustom || tab instanceof vscode.TabInputText ? tab.uri : undefined;
  if (source?.scheme !== "file" || !/\.blend$/i.test(source.path)) return;
  const config = vscode.workspace.getConfiguration("seapowerIni",source);
  const formats = config.get<string>("referencedMeshExportFormat","obj") === "blend" ? ["BLEND","OBJ"] : ["OBJ","BLEND"];
  const format = await vscode.window.showQuickPick(formats, {title:"Export referenced meshes", placeHolder:"Choose the combined file format"});
  if (!format) return;
  const extension = format === "OBJ" ? "obj" : "blend";
  const targetFile = await vscode.window.showSaveDialog({title:"Export referenced meshes as "+format, saveLabel:"Export meshes",
    defaultUri:source.with({path:source.path.slice(0,-6)+"_referenced."+extension}), filters:{[format]:[extension]}});
  if (!targetFile) return;
  try {
    if (targetFile.scheme !== "file") throw Error("Choose a local destination for the exported model.");
    requireWritableImport(targetFile);
    if (extension === "obj" && !await confirmMaterialReplacement(targetFile)) return;
    const blender = await findBlender(config.get<string>("blenderPath"));
    await vscode.window.withProgress({location:vscode.ProgressLocation.Notification, title:"Exporting referenced meshes", cancellable:true}, async (progress,token)=>{
      const controller = new AbortController();
      const listener = token.onCancellationRequested(()=>controller.abort());
      try {
        progress.report({message:"Reading project INIs…"});
        const names = await projectMeshNames(source, token);
        if (token.isCancellationRequested) return;
        if (!names.size) throw Error("No mesh references found in the project INIs.");
        progress.report({message:basename(source.fsPath)});
        await exportReferencedMeshes(blender, source.fsPath, targetFile.fsPath, extension, names,
          context.asAbsolutePath("dist/export_referenced_meshes.py"), controller.signal);
        void vscode.window.showInformationMessage("Exported " + basename(targetFile.fsPath));
      } finally { listener.dispose(); }
    });
  } catch (error) {
    if (error.name !== "AbortError") void vscode.window.showErrorMessage("Blender export: " + error.message);
  }
}

async function confirmMaterialReplacement(target:vscode.Uri) {
  const mtl = materialPath(target.fsPath);
  return !await outputStat(mtl) || await vscode.window.showWarningMessage(
    "Replace the existing material library " + basename(mtl) + "?", {modal:true}, "Replace") === "Replace";
}

export function registerBlendExport(context: vscode.ExtensionContext) {
  context.subscriptions.push(vscode.commands.registerCommand("seapower-ini.exportReferencedBlendMeshes", target=>exportProjectMeshes(context,target)));
  for (const format of Object.keys(blendScales) as ExportFormat[]) {
    const label = format.toUpperCase();
    context.subscriptions.push(vscode.commands.registerCommand("seapower-ini.exportBlend" + label, async (source?: vscode.Uri) => {
      if (source?.scheme !== "file" || extname(source.fsPath).toLowerCase() !== ".blend") return;
      try {
        const blender = await findBlender(vscode.workspace.getConfiguration("seapowerIni").get<string>("blenderPath"));
        const target = await vscode.window.showSaveDialog({
          title: "Export Blender scene as " + label, saveLabel: "Export " + label,
          defaultUri: source.with({path:source.path.slice(0,-6) + "." + format}), filters:{[label]:[format]}
        });
        if (!target) return;
        if (target.scheme !== "file") throw Error("Choose a local destination for the exported model.");
        requireWritableImport(target);
        if (format === "obj" && !await confirmMaterialReplacement(target)) return;
        await vscode.window.withProgress({location:vscode.ProgressLocation.Notification, title:"Exporting " + basename(source.fsPath) + " as " + label},
          () => exportBlend(blender, source.fsPath, target.fsPath, format));
        void vscode.window.showInformationMessage("Exported " + basename(target.fsPath));
      } catch (error) { void vscode.window.showErrorMessage("Blender export: " + error.message); }
    }));
  }
}
