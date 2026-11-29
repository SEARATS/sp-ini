import * as vscode from "vscode";

// VS Code can ask a custom editor to open a definition. Forward that navigation
// to a text tab in the requested column and leave ordinary custom-editor opens alone.
export function revealSourceDefinition(document:vscode.TextDocument,panel:vscode.WebviewPanel) {
  const target=/^sp-ini-source=(\d+),(\d+),(\d+)$/.exec(document.uri.fragment);
  if (!target) return false;
  const [,line,start,end]=target.map(Number),viewColumn=panel.viewColumn;
  setImmediate(async ()=>{
    try {
      const source=await vscode.workspace.openTextDocument(document.uri.with({fragment:""}));
      await vscode.window.showTextDocument(source,{viewColumn,selection:new vscode.Range(line,start,line,end),preview:true});
    } catch(error) {
      void vscode.window.showErrorMessage("Could not open source: "+error.message);
    } finally {panel.dispose();}
  });
  return true;
}
