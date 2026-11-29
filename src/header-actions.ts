import * as vscode from "vscode";
import {referenceLocked} from "./reference-access";
import {promotedDivider} from "./ini-categories";

export function registerHeaderActions() {
  // The gutter menu supplies the clicked line, even if the caret is elsewhere.
  function refresh() {
    const doc=vscode.window.activeTextEditor?.document;
    const lines:number[]=[];
    if (doc?.languageId==="seapower-ini") for (let i=0;i<doc.lineCount;i++)
      if (promotedDivider(doc.lineAt(i).text)!==undefined) lines.push(i+1);
    void vscode.commands.executeCommand("setContext","seapowerIni.promotableLines",lines);
  }
  refresh();
  const command=vscode.commands.registerTextEditorCommand("seapower-ini.promoteHeader",(editor,edit,clicked)=>{
    const doc=editor.document,n=clicked?.lineNumber;
    if (referenceLocked(doc.uri) || doc.languageId!=="seapower-ini" || clicked?.uri?.toString()!==doc.uri.toString() ||
      !Number.isInteger(n) || n<1 || n>doc.lineCount) return;
    const line=doc.lineAt(n-1),text=promotedDivider(line.text);
    if (text!==undefined) edit.replace(line.range,text);
  });
  const kind=vscode.CodeActionKind.RefactorRewrite;
  const provider=vscode.languages.registerCodeActionsProvider("seapower-ini",{
    provideCodeActions(doc,range) {
      if (!range.isSingleLine || referenceLocked(doc.uri)) return [];
      const line=doc.lineAt(range.start.line),text=promotedDivider(line.text);
      if (text===undefined) return [];
      const action=new vscode.CodeAction("Increase Header Priority",kind);
      action.edit=new vscode.WorkspaceEdit();
      action.edit.replace(doc.uri,line.range,text);
      return [action];
    }
  },{providedCodeActionKinds:[kind]});
  return vscode.Disposable.from(command,provider,vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.workspace.onDidChangeTextDocument(e=>{if (e.contentChanges.length && e.document===vscode.window.activeTextEditor?.document) refresh();}));
}
