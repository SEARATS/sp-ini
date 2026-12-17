import * as vscode from "vscode";
import * as path from "node:path";
import {createHash} from "node:crypto";
import {lstat} from "node:fs/promises";
import {within} from "./roots";
import {materialSlot,paintedMaterial,stockTemplate} from "./material-paint";
import {referenceLocked} from "./reference-access";
import type {EntityPart} from "./entity-model";

// Keep generated files inside the workspace, including through junctions.
async function checkLocation(root:string,file:string) {
  if (!within(root,file)) throw Error("The material must be inside this workspace.");
  let current=root;
  for (const segment of path.relative(root,file).split(path.sep)) {
    current=path.join(current,segment);
    const info=await lstat(current).catch(error=>{if (error.code!=="ENOENT") throw error;});
    if (!info) break;
    if (info.isSymbolicLink()) throw Error("Choose a material folder without symbolic links.");
  }
}

// Only the color crosses from the webview. Resolve the material and destination from the rendered scene.
export async function addMaterialEdit(edit:vscode.WorkspaceEdit,document:vscode.TextDocument,part:EntityPart,color:string) {
  const {entry,folder}=materialSlot(document.getText(),part.source);
  const workspace=vscode.workspace.getWorkspaceFolder(document.uri);
  if (!workspace || document.uri.scheme!=="file") throw Error("Open the mod folder in VS Code to save colors.");
  let directory:vscode.Uri, template:string;
  if (part.paint.uri) {
    const material=vscode.Uri.parse(part.paint.uri);
    if (material.scheme!=="file" || !/\.ini$/i.test(material.path) || referenceLocked(material) ||
        vscode.workspace.getWorkspaceFolder(material)?.uri.toString()!==workspace.uri.toString())
      throw Error("To save this tint, use a material INI in the current mod.");
    await checkLocation(workspace.uri.fsPath,material.fsPath);
    const source=await vscode.workspace.openTextDocument(material);
    if (source.isDirty) throw Error("Save the source material before creating a tint.");
    template=source.getText();
    directory=vscode.Uri.joinPath(material,"..");
  } else if (part.paint.stock) {
    const root=path.dirname(document.uri.fsPath);
    let mod=root;
    while (mod!==workspace.uri.fsPath && within(workspace.uri.fsPath,mod)) {
      if (await lstat(path.join(mod,"_info.ini")).then(s=>s.isFile(),()=>false)) break;
      mod=path.dirname(mod);
    }
    const relative=folder.replace(/\\/g,"/");
    if (/^\/|[:\x00-\x1f]|(?:^|\/)\.\.(?:\/|$)/.test(relative)) throw Error("Choose a material folder inside the mod.");
    directory=vscode.Uri.file(path.join(mod,relative));
    template=stockTemplate(part.paint.stock);
  } else throw Error("This material cannot be edited.");
  const content=paintedMaterial(template,color);
  const name="tint_"+color.slice(1).toLowerCase()+"_"+createHash("sha256").update(content).digest("hex").slice(0,10)+".ini";
  const target=vscode.Uri.joinPath(directory,name);
  if (vscode.workspace.getWorkspaceFolder(target)?.uri.toString()!==workspace.uri.toString() || referenceLocked(target))
    throw Error("The destination must be writable and inside the mod.");
  await checkLocation(workspace.uri.fsPath,target.fsPath);
  if (vscode.workspace.textDocuments.some(d=>d.uri.toString()===target.toString() && d.isDirty))
    throw Error("Save the existing tint before reusing it.");
  let created=false;
  try {
    const bytes=await vscode.workspace.fs.readFile(target);
    if (Buffer.from(bytes).toString("utf8")!==content) throw Error("A different material already uses this name.");
  } catch (err) {
    if (err.code!=="FileNotFound") throw err;
    created=true;
    edit.createFile(target,{contents:Buffer.from(content),overwrite:false});
  }
  const prefix=part.paint.stock?"":entry.value.slice(0,Math.max(entry.value.lastIndexOf("/"),entry.value.lastIndexOf("\\"))+1);
  edit.replace(document.uri,new vscode.Range(entry.line,entry.valueStart,entry.line,entry.valueStart+entry.value.length),prefix+name);
  return created;
}
