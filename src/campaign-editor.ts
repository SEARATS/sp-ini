import * as vscode from "vscode";
import {randomUUID} from "node:crypto";
import {basename} from "node:path";
import {parse} from "./ini";
import {graphData,graphEdit,type GraphAction} from "./campaign-graph";
import {referenceLocked} from "./reference-access";
import {revealSourceDefinition} from "./source-navigation";

const view="seapower-ini.campaign";
export async function campaignReadOnly(document:vscode.TextDocument) {
  const uri=document.uri,files=vscode.workspace.getConfiguration("files",uri);
  const matches=(key:string)=>Object.entries(files.get<Record<string,boolean>>(key,{}))
    .some(([pattern,on])=>on && vscode.languages.match({pattern},document)>0);
  if (referenceLocked(uri) || vscode.workspace.fs.isWritableFileSystem(uri.scheme)===false ||
    (matches("readonlyInclude") && !matches("readonlyExclude"))) return true;
  return vscode.workspace.fs.stat(uri).then(stat=>!!(stat.permissions & vscode.FilePermission.Readonly),()=>true);
}

export function registerCampaignEditor(context:vscode.ExtensionContext) {
  const dist=vscode.Uri.joinPath(context.extensionUri,"dist");
  const open=vscode.commands.registerCommand("seapower-ini.openCampaign",(resource?:vscode.Uri)=>{
    const uri=resource ?? vscode.window.activeTextEditor?.document.uri;
    if (uri && /\/campaign\.ini$/i.test(uri.path)) return vscode.commands.executeCommand("vscode.openWith",uri,view);
    void vscode.window.showInformationMessage("Open a campaign.ini file to view the campaign graph.");
  });
  const provider=vscode.window.registerCustomEditorProvider(view,{
    resolveCustomTextEditor(document,panel) {
      if (revealSourceDefinition(document,panel)) return;
      const {uri}=document,web=panel.webview;
      web.options={enableScripts:true,localResourceRoots:[dist]};
      const dir=vscode.Uri.joinPath(uri,".."),base="campaigns/"+basename(dir.path);
      const preference="campaign.nodeDetails";
      let busy=false;
      async function update(error="",focus?:number,details?:string[]) {
        const locked=await campaignReadOnly(document);
        const data=graphData(parse(document.getText()));
        await web.postMessage({data,base,details,locked:locked || !!data.notice,version:document.version,error,focus});
      }
      const changes=vscode.workspace.onDidChangeTextDocument(e=>{
        if (e.document===document && e.contentChanges.length && !busy) void update();
      });
      const configs=vscode.workspace.onDidChangeConfiguration(e=>{
        if (e.affectsConfiguration("files",uri) || e.affectsConfiguration("seapowerIni",uri)) void update();
      });
      const messages=web.onDidReceiveMessage(async msg=>{
        if (msg.type==="ready") return update("",undefined,context.globalState.get<string[]>(preference));
        if (msg.type==="details" && Array.isArray(msg.keys)) return context.globalState.update(preference,msg.keys);
        if (msg.type==="browse") {
          const page=msg.entryType==="FreeEvent";
          const [file]=await vscode.window.showOpenDialog({defaultUri:dir,canSelectMany:false,
            title:page ? "Select story page" : "Select mission",
            filters:page ? {"Story pages":["xml","xaml"]} : {"Missions":["ini"]}}) ?? [];
          if (!file) return;
          const valid=file.path.startsWith(dir.path+"/") && file.path!==uri.path;
          return web.postMessage({type:"picked",request:msg.request,file:valid ? base+file.path.slice(dir.path.length) : "",
            error:valid ? "" : "Choose a file in this campaign folder."});
        }
        if (busy) return;
        busy=true;
        let error="",focus:number;
        try {
          const current=()=>{
            if (msg.version!==document.version || document.isClosed) throw Error("The INI changed. Review the updated graph and retry.");
          };
          current();
          const doc=parse(document.getText()),data=graphData(doc);
          if (msg.type==="source" || msg.type==="file") {
            const node=data.entries.find(n=>n.id===msg.id);
            if (msg.type==="source") {
              await vscode.window.showTextDocument(document,{viewColumn:vscode.ViewColumn.Beside,
                selection:document.lineAt(node?.line ?? 0).range,preview:true});
            } else {
              const key=doc.sections.find(s=>s.line===node?.line)?.keys.find(k=>/^(missionfile|filepath_\w+)$/i.test(k.name) && k.value===node.file);
              if (!key || !/\.(ini|xml|xaml)$/i.test(key.value)) throw Error("No mission or page file is configured.");
              const refs=await vscode.commands.executeCommand<vscode.Location[]>("vscode.executeDefinitionProvider",uri,new vscode.Position(key.line,key.valueStart));
              current();
              if (!refs?.length) throw Error("Could not resolve "+key.value+" in the content index.");
              const target=refs[0].uri.with({fragment:""});
              if (/\.x(?:a)?ml$/i.test(target.path))
                await vscode.commands.executeCommand("vscode.openWith",target,"seapower-ini.eventPage",{viewColumn:vscode.ViewColumn.Beside,preview:false});
              else await vscode.window.showTextDocument(target,{viewColumn:vscode.ViewColumn.Beside,preview:true});
            }
            return;
          }
          if (msg.type!=="edit") return;
          const action:GraphAction=msg.action;
          if (action.kind==="append") focus=data.entries.length+1;
          if (action.kind==="update") focus=action.id;
          if (await campaignReadOnly(document)) throw Error("This campaign is read-only.");
          current();
          const edit=new vscode.WorkspaceEdit();
          for (const p of graphEdit(doc,action,document.eol===vscode.EndOfLine.CRLF ? "\r\n" : "\n",base))
            edit.replace(uri,new vscode.Range(p.line,p.start,p.endLine,p.end),p.text);
          if (edit.size && !await vscode.workspace.applyEdit(edit)) throw Error("VS Code could not apply the edit.");
        } catch (e) { error=e.message;focus=undefined; }
        finally {busy=false;await update(error,focus);}
      });
      panel.onDidDispose(()=>{messages.dispose();changes.dispose();configs.dispose();});
      const nonce=randomUUID(),asset=(name:string)=>web.asWebviewUri(vscode.Uri.joinPath(dist,name));
      web.html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource}; script-src 'nonce-${nonce}'; font-src ${web.cspSource};">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <link rel="stylesheet" href="${asset("codicon.css")}"><link rel="stylesheet" href="${asset("campaign-viewer.css")}"></head>
        <body><script nonce="${nonce}" src="${asset("campaign-viewer.js")}"></script></body></html>`;
    }
  });
  return vscode.Disposable.from(open,provider);
}
