import * as vscode from "vscode";

export function editorLineContext(key:string, matches:(doc:vscode.TextDocument,line:number)=>boolean) {
  let previous:boolean;
  function refresh() {
    const editor=vscode.window.activeTextEditor;
    const enabled=!!editor && editor.document.languageId==="seapower-ini" && editor.selections.length===1 &&
      editor.selection.isSingleLine && matches(editor.document,editor.selection.active.line);
    if (enabled!==previous) {
      previous=enabled;
      void vscode.commands.executeCommand("setContext",key,enabled);
    }
  }
  refresh();
  return vscode.Disposable.from(vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.window.onDidChangeTextEditorSelection(e=>{if(e.textEditor===vscode.window.activeTextEditor) refresh();}),
    vscode.workspace.onDidChangeTextDocument(e=>{if(e.document===vscode.window.activeTextEditor?.document) refresh();}),
    vscode.languages.onDidChangeDiagnostics(e=>{
      if(e.uris.some(uri=>uri.toString()===vscode.window.activeTextEditor?.document.uri.toString())) refresh();
    }));
}
