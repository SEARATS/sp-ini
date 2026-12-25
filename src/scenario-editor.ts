import * as vscode from "vscode";
import {randomUUID} from "node:crypto";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {isAbsolute} from "node:path";
import {campaignReadOnly} from "./campaign-editor";
import {parse} from "./ini";
import {gameCliPath} from "./open-in-game";
import {conversions,editScenario,removeUnit,find,starter,type Change} from "./scenario";

const view="seapower-ini.scenario",fix="seapower-ini.convertCoordinates";
const selector={scheme:"file",pattern:"**/*.[iI][nN][iI]"};
async function apply(doc:vscode.TextDocument,version:number,changes:Change[],remove?:string) {
  if(await campaignReadOnly(doc)) throw Error("This scenario is read-only. Make a local copy to edit it.");
  if(doc.version!==version || doc.isClosed) throw Error("Scenario changed. Review the latest version and retry.");
  const text=doc.getText(),next=remove?removeUnit(text,remove):editScenario(text,changes);
  if(next===text) return;
  const edit=new vscode.WorkspaceEdit();
  let start=0,end=text.length,last=next.length;
  while(text[start]===next[start]) start++;
  while(end>start && last>start && text[end-1]===next[last-1]) {end--;last--;}
  edit.replace(doc.uri,new vscode.Range(doc.positionAt(start),doc.positionAt(end)),next.slice(start,last));
  if(!await vscode.workspace.applyEdit(edit)) throw Error("VS Code could not apply these changes.");
}
function coordinateActions(doc:vscode.TextDocument,range?:vscode.Range) {
  const text=doc.getText();
  if(!/RelativePositionIn(?:NM|Km)\s*=/i.test(text)) return [];
  const data=parse(text),{changes}=conversions(data);
  if(!changes.length) return [];
  const command=(title:string,section?:string)=>({title,command:fix,arguments:[doc.uri,doc.version,section]});
  const items=[{range:doc.lineAt(find(data,"Mission").line).range,command:command("Convert "+changes.length+" unit positions to GeoPosition")}];
  for(const change of changes) {
    const s=find(data,change.section),line=s.keys.find(k=>k.name===change.key).line;
    if(!range || range.contains(new vscode.Position(line,0)) || range.start.line===line || s.line===range.start.line)
      items.push({range:doc.lineAt(line).range,command:command("Use GeoPosition for "+s.name,s.name)});
  }
  return items;
}
async function play(doc:vscode.TextDocument,context:vscode.ExtensionContext) {
  if(!vscode.workspace.isTrusted || doc.uri.scheme!=="file" || process.platform!=="win32" || !/\.ini$/i.test(doc.fileName))
    throw Error("Testing requires a trusted local Windows workspace.");
  if(doc.isDirty) throw Error("Save the scenario before testing.");
  const cli=gameCliPath(vscode.workspace.getConfiguration("seapowerIni").get<string>("gameCliPath"),
    context.extensionMode===vscode.ExtensionMode.Development?context.extensionPath:undefined);
  if(!cli || !isAbsolute(cli) || !/\.exe$/i.test(cli)) throw Error("Set seapowerIni.gameCliPath to seapower-cli.exe first.");
  if(await vscode.window.showWarningMessage("Launch this scenario in Sea Power? This can replace the current mission.",{modal:true},"Launch")!=="Launch") return;
  const {stdout}=await promisify(execFile)(cli,["launch","--scenario",doc.fileName,"--timeout","120","--format","json","--confirm"],{windowsHide:true,timeout:135000});
  if(JSON.parse(stdout).ok!==true) throw Error("Sea Power did not confirm the launch.");
}
export function registerScenarioEditor(context:vscode.ExtensionContext,catalog:()=>Promise<unknown>,indexed:vscode.Event<void>) {
  const dist=vscode.Uri.joinPath(context.extensionUri,"dist");
  const open=(uri?:vscode.Uri)=>vscode.commands.executeCommand("vscode.openWith",uri??vscode.window.activeTextEditor?.document.uri,view);
  return vscode.Disposable.from(
    vscode.commands.registerCommand("seapower-ini.openScenario",open),
    vscode.commands.registerCommand("seapower-ini.newScenario",async()=>{
      const uri=await vscode.window.showSaveDialog({title:"New Sea Power scenario",filters:{"Scenario":["ini"]}});
      if(!uri) return;
      const edit=new vscode.WorkspaceEdit();
      edit.createFile(uri,{contents:Buffer.from(starter),overwrite:false,ignoreIfExists:false});
      if(await vscode.workspace.applyEdit(edit)) await open(uri);
      else void vscode.window.showErrorMessage("Choose a new scenario filename.");
    }),
    vscode.commands.registerCommand(fix,async(uri?:vscode.Uri,version?:number,section?:string)=>{
      try {
        const doc=uri?await vscode.workspace.openTextDocument(uri):vscode.window.activeTextEditor?.document;
        if(!doc) return;
        const {changes,skipped}=conversions(parse(doc.getText()));
        const selected=section?changes.filter(c=>c.section===section):changes;
        if(selected.length) await apply(doc,version??doc.version,selected);
        if(!selected.length || (!section && skipped.length))
          void vscode.window.showInformationMessage("Converted "+selected.length+" unit positions. "+skipped.length+" need manual review.");
      } catch(e) { void vscode.window.showErrorMessage(e.message); }
    }),
    vscode.languages.registerCodeLensProvider(selector,{async provideCodeLenses(doc) {
      const items=coordinateActions(doc);
      if(!items.length || await campaignReadOnly(doc)) return [];
      return items.map(i=>new vscode.CodeLens(i.range,i.command));
    }}),
    vscode.languages.registerCodeActionsProvider(selector,{async provideCodeActions(doc,range) {
      const items=coordinateActions(doc,range);
      if(!items.length || await campaignReadOnly(doc)) return [];
      return items.reverse().map(({command})=>{
        const action=new vscode.CodeAction(command.title,vscode.CodeActionKind.QuickFix);
        action.command=command;
        return action;
      });
    }},{providedCodeActionKinds:[vscode.CodeActionKind.QuickFix]}),
    vscode.window.registerCustomEditorProvider(view,{
      async resolveCustomTextEditor(doc,panel) {
        const web=panel.webview;
        web.options={enableScripts:true,localResourceRoots:[dist]};
        const refresh=async(error="",focus?:string)=>{
          const locked=await campaignReadOnly(doc);
          await web.postMessage({text:doc.getText(),version:doc.version,locked,error,focus});
        };
        let applying=false;
        const update=vscode.workspace.onDidChangeTextDocument(e=>{
          if(!applying && e.document===doc && e.contentChanges.length) void refresh();
        });
        const config=vscode.workspace.onDidChangeConfiguration(e=>{
          if(e.affectsConfiguration("files") || e.affectsConfiguration("seapowerIni")) void refresh();
        });
        const names=()=>void catalog().then(data=>web.postMessage({catalog:data}),()=>undefined);
        const reload=indexed(names);
        const messages=web.onDidReceiveMessage(async msg=>{
          try {
            if(msg.type==="ready") {
              await refresh();
              names();
            } else if(msg.type==="source") {
              const line=find(parse(doc.getText()),msg.section)?.line??0;
              await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.Beside,selection:doc.lineAt(line).range});
            } else if(msg.type==="save") await doc.save();
            else if(msg.type==="play") await play(doc,context);
            else if(msg.type==="remove") {
              applying=true;
              await apply(doc,msg.version,[],msg.section);
              await refresh("","Mission");
            } else if(msg.type==="edit") {
              applying=true;
              await apply(doc,msg.version,msg.changes);
              await refresh("",msg.focus);
            }
          } catch(e) {await refresh(e.message);}
          finally {applying=false;}
        });
        panel.onDidDispose(()=>{messages.dispose();update.dispose();config.dispose();reload.dispose();});
        const nonce=randomUUID(),asset=(file:string)=>web.asWebviewUri(vscode.Uri.joinPath(dist,file));
        web.html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource}; script-src 'nonce-${nonce}'; font-src ${web.cspSource};">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <link rel="stylesheet" href="${asset("codicon.css")}"><link rel="stylesheet" href="${asset("scenario-viewer.css")}"></head>
        <body><script nonce="${nonce}" src="${asset("scenario-viewer.js")}"></script></body></html>`;
      }
    }));
}
