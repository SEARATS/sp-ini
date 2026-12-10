import * as vscode from "vscode";
import {writeFile, rename} from "node:fs/promises";
import {renderedModel} from "../scripts/gallery/webview";

function fixture(names: string[]) {
  const objects = names.map((name,i) => ` Model: ${2*i+2}, "Model::${name}", "Mesh" {
 }
 Geometry: ${2*i+3}, "Geometry::${name}", "Mesh" {
  Vertices: *9 { a: 0,0,0,1,0,0,0,1,0 }
  PolygonVertexIndex: *3 { a: 0,1,-3 }
 }`).join("\n");
  return `Objects: {
 Model: 1, "Model::Root", "Null" {
 }
${objects}
}
Connections: {
${names.map((_,i)=>` C: "OO",${2*i+3},${2*i+2}\n C: "OO",${2*i+2},1`).join("\n")}
}`;
}

export async function run() {
  const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri,"reload.fbx");
  const port = Number(process.env.SP_INI_CDP_PORT);
  const open = () => vscode.commands.executeCommand("seapower-ini.exportIniData",uri);
  const check = (names:string[], absent:string[], view = "export") => renderedModel(port, ({names,absent,view})=>{
    const elements = view === "export" ? ["#preview","#objects"] : ["#outline"];
    for (const selector of elements) {
      const value = document.querySelector(selector)?.textContent || "";
      if (!names.every(name=>value.includes(name)) || absent.some(name=>value.includes(name))) return selector+" pending";
    }
    if (view === "model" && !document.body.textContent.includes("Drag to orbit")) return "waiting for geometry";
    return "verified controls";
  }, {names,absent,view});
  try {
    await writeFile(uri.fsPath,fixture(["OldPart"]));
    await open();
    await check(["OldPart"],[]);
    await writeFile(uri.fsPath,fixture(["RenamedPart","AddedPart"]));
    const baseline = process.env.SP_INI_BASELINE === "1";
    if (baseline) await new Promise(resolve=>setTimeout(resolve,1500));
    if (baseline) await check(["OldPart"],["RenamedPart"]);
    else await check(["RenamedPart","AddedPart"],["OldPart"]);
    await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
    await open();
    await check(["RenamedPart","AddedPart"],["OldPart"]);
    if (!baseline) {
      await writeFile(uri.fsPath+".tmp",fixture(["Replacement"]));
      await rename(uri.fsPath+".tmp",uri.fsPath);
      await check(["Replacement"],["AddedPart","RenamedPart"]);
      await writeFile(uri.fsPath,Buffer.from([0,1,2,3]));
      await renderedModel(port,()=>document.querySelector("#status")?.textContent.includes("stale") &&
        (document.querySelector("#copy") as HTMLButtonElement)?.disabled ? "verified controls" : "waiting for stale notice");
      await writeFile(uri.fsPath,fixture(["Recovered"]));
      await check(["Recovered"],["Replacement"]);
      await vscode.commands.executeCommand("vscode.openWith",uri,"seapower-ini.fbx");
      await check(["Recovered"],[],"model");
      await writeFile(uri.fsPath,fixture(["FinalPart"]));
      await check(["FinalPart"],["Recovered"],"model");
      await writeFile(uri.fsPath,Buffer.from([0,1,2,3]));
      await renderedModel(port,()=>document.querySelector("#outline")?.textContent.includes("FinalPart") &&
        document.body.textContent.includes("Preview is stale") ? "verified controls" : "waiting for retained preview");
      await writeFile(uri.fsPath,fixture(["Transient"]));
      await writeFile(uri.fsPath,fixture(["NewestPart"]));
      await vscode.commands.executeCommand("seapower-ini.refresh");
      await check(["NewestPart"],["Transient","FinalPart"],"model");
    }
    await writeFile(process.env.SP_INI_TEST_RESULT,"passed");
  } catch (error) {
    await writeFile(process.env.SP_INI_TEST_RESULT,String(error));
    throw error;
  }
}
