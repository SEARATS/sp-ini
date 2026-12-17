import * as vscode from "vscode";
import {referenceLocked} from "./reference-access";
import {family} from "./catalog";
import {isSilhouetteArea,parse} from "./ini";
import type {AreaValues} from "./silhouette";
import {formEdits,type FormAction} from "./ini-form";
import {MissingEntries,type MissingSettings} from "./missing-entries";
import {registerHeaderActions} from "./header-actions";
import {replacementRegistration} from "./ini-form-colliders";
import { suppression, suppressProperty, sectionEdit } from "./ini-edits";

function workspaceEdit(document, edits) {
  const edit = new vscode.WorkspaceEdit();
  for (const { line, start, length = 0, text } of edits) {
    edit.replace(document.uri, new vscode.Range(line, start, line, start + length), text);
  }
  return edit;
}

function missingIssues(document:vscode.TextDocument) {
  const parsed=parse(document.getText());
  const settings=vscode.workspace.getConfiguration("seapowerIni",document.uri).get<MissingSettings>("missingEntries");
  return {parsed,issues:[...new MissingEntries(settings).check(family(document.uri.toString(),parsed),parsed)]};
}

function fixes(document, range, diagnostics) {
  const actions = [];
  let missing:ReturnType<typeof missingIssues>;
  for (const diagnostic of diagnostics) {
    if (diagnostic.source !== "Sea Power INI" || !diagnostic.range.intersection(range)) continue;
    const code = diagnostic.code?.value ?? diagnostic.code;
    if (typeof code !== "string") continue;
    const line = diagnostic.range.start.line;
    let title="Suppress " + code + " on this line";
    let change;
    if (code==="missing-common-property") {
      missing ??= missingIssues(document);
      const issue=missing.issues.find(i=>i.code===code && i.section.line===line && i.message===diagnostic.message);
      if (!issue) continue;
      change=suppressProperty(missing.parsed.lines,issue.section,issue.fix.name,document.eol===vscode.EndOfLine.CRLF ? "\r\n" : "\n");
      title="Suppress missing "+issue.fix.name+" in ["+issue.section.name+"]";
    } else change=suppression(document.lineAt(line).text, line, code);
    if (!change) continue;
    const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
    action.diagnostics = [diagnostic];
    action.edit = workspaceEdit(document, [change]);
    actions.push(action);
  }
  return actions;
}

type EstimateAreas=(uri:string,text:string,token:vscode.CancellationToken)=>Promise<AreaValues | null>;
async function missingFixes(doc:vscode.TextDocument,range:vscode.Range,diagnostics:readonly vscode.Diagnostic[],estimate:EstimateAreas,token:vscode.CancellationToken) {
  const active=diagnostics.filter(d=>d.source==="Sea Power INI" && d.range.intersection(range) &&
    /^missing-common-(section|property)$/.test(String(typeof d.code==="object" ? d.code.value : d.code)));
  if (!active.length) return [];
  const version=doc.version,text=doc.getText();
  const {issues}=missingIssues(doc);
  const actions:vscode.CodeAction[]=[];
  let areas:AreaValues | null | undefined;
  for (const issue of issues) {
    const diagnostic=active.find(d=>d.range.start.line===issue.section.line && d.message===issue.message);
    if (!diagnostic) continue;
    let {fix}=issue;
    let title=fix.kind==="addSection" ? "Add ["+fix.name+"]" : "Set "+fix.name+" in ["+issue.section.name+"]…";
    if (fix.kind==="addProperty" && isSilhouetteArea(issue.section.name,fix.name)) {
      if (areas===undefined) areas=await estimate(doc.uri.toString(),text,token).catch(()=>null);
      if (token.isCancellationRequested || doc.version!==version) return [];
      const value=areas?.[fix.name.toLowerCase()];
      if (value!==undefined) {
        fix={...fix,value};
        title="Set "+fix.name+" to "+value;
      }
    }
    const action=new vscode.CodeAction(title,vscode.CodeActionKind.QuickFix);
    action.diagnostics=[diagnostic];action.isPreferred=true;
    action.command={title,command:"seapower-ini.applyMissingEntry",arguments:[doc.uri,version,fix]};
    actions.push(action);
  }
  return actions;
}

function registerColliderReplacement() {
  let lines=new Set<number>(),available=false;
  function updateMenu() {
    const selection=vscode.window.activeTextEditor?.selection;
    const show=!!selection?.isSingleLine && lines.has(selection.active.line);
    if (show===available) return;
    available=show;
    void vscode.commands.executeCommand("setContext","seapowerIni.hasColliderFit",show);
  }
  function refresh() {
    lines.clear();
    const document=vscode.window.activeTextEditor?.document;
    if (document?.languageId==="seapower-ini" && !referenceLocked(document.uri)) {
      const matches=vscode.languages.getDiagnostics(document.uri).filter(d=>d.code==="primitive-collider-fit");
      if (matches.length) {
        const doc=parse(document.getText());
        const candidates=new Set(matches.map(d=>d.range.start.line));
        for (const k of doc.entries) if (candidates.has(k.line) && replacementRegistration(doc,k,"\n")) lines.add(k.line);
      }
    }
    updateMenu();
  }
  refresh();
  return vscode.Disposable.from(vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.window.onDidChangeTextEditorSelection(updateMenu),
    vscode.languages.onDidChangeDiagnostics(e=>{
      if (e.uris.some(uri=>uri.toString()===vscode.window.activeTextEditor?.document.uri.toString())) refresh();
    }),
    vscode.commands.registerCommand("seapower-ini.replaceCollider",()=>
      vscode.commands.executeCommand("editor.action.codeAction",{kind:"quickfix.seapower.replaceCollider",apply:"first"})));
}

function registerIniActions(estimate:EstimateAreas) {
  const applyMissing=vscode.commands.registerCommand("seapower-ini.applyMissingEntry",async (uri:vscode.Uri,version:number,fix:FormAction)=>{
    if (referenceLocked(uri)) return;
    const doc=await vscode.workspace.openTextDocument(uri);
    if (fix.kind!=="addSection" && fix.kind!=="addProperty") return;
    if (fix.kind==="addProperty" && !fix.value) {
      const value=await vscode.window.showInputBox({title:"Set "+fix.name,prompt:"Enter the INI value",
        validateInput:input=>input.trim() ? undefined : "Enter a value."});
      if (value===undefined) return;
      fix={...fix,value};
    }
    if (doc.version!==version) return vscode.window.showInformationMessage("The INI changed. Run the Quick Fix again.");
    try {
      const edits=formEdits(parse(doc.getText()),fix,doc.eol===vscode.EndOfLine.CRLF ? "\r\n" : "\n");
      const edit=new vscode.WorkspaceEdit();
      for (const p of edits) edit.replace(uri,new vscode.Range(p.line,p.start,p.endLine,p.end),p.text);
      return vscode.workspace.applyEdit(edit);
    } catch(e) {await vscode.window.showErrorMessage(e.message);}
  });
  const suppress = vscode.commands.registerTextEditorCommand("seapower-ini.suppress", async editor => {
    const doc = editor.document;
    const version = doc.version;
    const actions = fixes(doc, doc.lineAt(editor.selection.active.line).range, vscode.languages.getDiagnostics(doc.uri));
    if (!actions.length) return vscode.window.showInformationMessage("No Sea Power INI diagnostic on this line.");
    const choice = actions.length === 1 ? actions[0] : (await vscode.window.showQuickPick(actions.map(action => ({
      label: action.title, detail: action.diagnostics[0].message, action
    }))))?.action;
    if (choice && doc.version === version && !referenceLocked(doc.uri)) await vscode.workspace.applyEdit(choice.edit);
  });
  const toggle = vscode.commands.registerTextEditorCommand("seapower-ini.toggleSection", editor => {
    const doc = editor.document;
    const section = sectionEdit(doc.getText().split(/\r\n|\r|\n/), editor.selection.active.line);
    if (section && !referenceLocked(doc.uri)) return vscode.workspace.applyEdit(workspaceEdit(doc, section.edits));
  });
  const provider = vscode.languages.registerCodeActionsProvider("seapower-ini", {
    provideCodeActions: async (doc, range, context, token) => referenceLocked(doc.uri) ? [] : [
      ...await missingFixes(doc,range,context.diagnostics,estimate,token),...fixes(doc,range,context.diagnostics)]
  }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] });
  return vscode.Disposable.from(applyMissing, registerHeaderActions(), registerColliderReplacement(), suppress, toggle, provider);
}

export { registerIniActions };
