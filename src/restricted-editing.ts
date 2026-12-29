import * as vscode from "vscode";
import type {DocumentSymbol,Range} from "vscode-languageserver";
import {parse} from "./ini";
import {diagnostics,symbols} from "./features";
import {iniFolds} from "./folding";
import {formatIni} from "./ini-editor-tools";

const range=({start,end}:Range)=>new vscode.Range(start.line,start.character,end.line,end.character);
function outline(item:DocumentSymbol) {
  // LSP enum values start at one, VS Code's start at zero.
  const symbol=new vscode.DocumentSymbol(item.name,item.detail??"",item.kind-1,range(item.range),range(item.selectionRange));
  symbol.children=item.children?.map(outline)??[];
  return symbol;
}

// Stay in the extension host. No workspace search, import resolution, server,
// game integration or executable paths from the folder's settings.
export function registerRestrictedEditing() {
  const language="seapower-ini";
  const problems=vscode.languages.createDiagnosticCollection(language);
  const cache=new WeakMap<vscode.TextDocument,{version:number;doc:ReturnType<typeof parse>}>();
  const parsed=(document:vscode.TextDocument)=>{
    const saved=cache.get(document);
    if(saved?.version===document.version)return saved.doc;
    const doc=parse(document.getText());
    cache.set(document,{version:document.version,doc});
    return doc;
  };
  const pending=new Map<vscode.TextDocument,ReturnType<typeof setTimeout>>();
  function cancel(doc:vscode.TextDocument) {
    clearTimeout(pending.get(doc));
    pending.delete(doc);
  }
  function check(doc:vscode.TextDocument) {
    if(doc.languageId!==language)return;
    cancel(doc);
    pending.set(doc,setTimeout(()=>{
      pending.delete(doc);
      if(doc.isClosed||doc.languageId!==language)return;
      const issues=diagnostics(parsed(doc),undefined,doc.uri.toString());
      problems.set(doc.uri,issues.map(issue=>{
        const diagnostic=new vscode.Diagnostic(range(issue.range),issue.message,issue.severity-1);
        diagnostic.source=issue.source;
        diagnostic.code=issue.code;
        return diagnostic;
      }));
    },200));
  }
  const format=(document:vscode.TextDocument,selection?:vscode.Range)=>
    formatIni(parsed(document),selection).map(edit=>vscode.TextEdit.replace(range(edit.range),edit.newText));
  vscode.workspace.textDocuments.forEach(check);
  return vscode.Disposable.from(
    problems,new vscode.Disposable(()=>{for(const doc of pending.keys())cancel(doc);}),
    vscode.workspace.onDidOpenTextDocument(check),
    vscode.workspace.onDidChangeTextDocument(e=>check(e.document)),
    vscode.workspace.onDidCloseTextDocument(doc=>{cancel(doc);problems.delete(doc.uri);}),
    vscode.languages.registerDocumentSymbolProvider(language,{
      provideDocumentSymbols:doc=>symbols(parsed(doc)).map(outline)
    }),
    vscode.languages.registerFoldingRangeProvider(language,{
      provideFoldingRanges(doc) {
        const ini=parsed(doc);
        return iniFolds(ini.lines,ini).map(r=>new vscode.FoldingRange(r.startLine,r.endLine));
      }
    }),
    vscode.languages.registerDocumentFormattingEditProvider(language,{provideDocumentFormattingEdits:doc=>format(doc)}),
    vscode.languages.registerDocumentRangeFormattingEditProvider(language,{provideDocumentRangeFormattingEdits:format})
  );
}
