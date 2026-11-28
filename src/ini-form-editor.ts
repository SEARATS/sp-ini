import {randomUUID} from "node:crypto";
import * as path from "node:path";
import * as vscode from "vscode";
import {parse} from "./ini";
import {formEdits,formSections,type FormAction,type FormSuggestion} from "./ini-form";

export function registerIniForm(context:vscode.ExtensionContext,referenceFiles:()=>Promise<{dir:string}[]>,
  suggest:(params:{uri:string;text:string;line?:number})=>Promise<FormSuggestion[]>) {
  const view="seapower-ini.form",dist=vscode.Uri.joinPath(context.extensionUri,"dist");
  const open=vscode.commands.registerCommand("seapower-ini.editForm",(resource?:vscode.Uri)=>{
    const uri=resource ?? vscode.window.activeTextEditor?.document.uri;
    if (uri) return vscode.commands.executeCommand("vscode.openWith",uri,view);
  });
  const provider=vscode.window.registerCustomEditorProvider(view,{
    async resolveCustomTextEditor(document,panel) {
      const web=panel.webview, uri=document.uri;
      web.options={enableScripts:true,localResourceRoots:[dist]};
      let references=await referenceFiles();
      const matches=(patterns:Record<string,boolean>)=>Object.entries(patterns).some(([pattern,on])=>on && vscode.languages.match({pattern},document)>0);
      async function readOnly() {
        const files=vscode.workspace.getConfiguration("files",uri);
        const fromReference=uri.scheme==="file" && references.some(root=>{
          const rel=path.relative(root.dir,uri.fsPath);
          return !path.isAbsolute(rel) && rel!==".." && !rel.startsWith(".."+path.sep);
        });
        if (fromReference || vscode.workspace.fs.isWritableFileSystem(uri.scheme)===false ||
            (matches(files.get("readonlyInclude",{})) && !matches(files.get("readonlyExclude",{})))) return true;
        if (uri.scheme==="untitled") return false;
        return vscode.workspace.fs.stat(uri).then(stat=>!!(stat.permissions & vscode.FilePermission.Readonly),()=>true);
      }
      async function snapshot(extra={}) {
        const locked=await readOnly();
        await web.postMessage({version:document.version,sections:formSections(parse(document.getText())),locked,...extra});
      }
      const changes=vscode.workspace.onDidChangeTextDocument(e=>{
        if (e.document===document && e.contentChanges.length) void snapshot();
      });
      const configs=vscode.workspace.onDidChangeConfiguration(async e=>{
        if (e.affectsConfiguration("seapowerIni",uri)) references=await referenceFiles();
        if (e.affectsConfiguration("seapowerIni",uri) || e.affectsConfiguration("files",uri)) await snapshot();
      });
      let writing=false;
      const messages=web.onDidReceiveMessage(async msg=>{
        if (msg.type==="ready") {await snapshot();return;}
        if (msg.type==="suggest") {
          try {
            const items=await suggest({uri:uri.toString(),text:document.getText(),line:msg.line});
            await web.postMessage({request:msg.request,items});
          } catch {await web.postMessage({request:msg.request,items:[],unavailable:true});}
          return;
        }
        if (msg.type!=="apply" || writing) return;
        writing=true;
        try {
          if (await readOnly()) throw Error("This INI is read-only.");
          if (msg.version!==document.version) throw Error("The INI changed. Reopen the field to edit the latest version.");
          const action:FormAction=msg.action,doc=parse(document.getText());
          const edit=new vscode.WorkspaceEdit();
          for (const p of formEdits(doc,action,document.eol===vscode.EndOfLine.CRLF ? "\r\n" : "\n"))
            edit.replace(uri,new vscode.Range(p.line,p.start,p.endLine,p.end),p.text);
          if (edit.size && !await vscode.workspace.applyEdit(edit)) throw Error("VS Code could not apply the edit.");
          const selected=action.kind==="addSection" ? parse(document.getText()).sections.at(-1)?.line : undefined;
          await snapshot({applied:true,selected});
        } catch(error) {await web.postMessage({error:error.message});}
        finally {writing=false;}
      });
      panel.onDidDispose(()=>{messages.dispose();changes.dispose();configs.dispose();});
      const nonce=randomUUID();
      web.html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}';">
      <meta name="viewport" content="width=device-width,initial-scale=1"><style nonce="${nonce}">
      *{box-sizing:border-box}body{padding:0;margin:0;color:var(--vscode-editor-foreground);background:var(--vscode-editor-background);font:var(--vscode-font-size) var(--vscode-font-family)}
      .layout{display:grid;grid-template-columns:minmax(11rem,24%) 1fr;height:100vh}aside,main{overflow:auto;padding:16px;min-width:0}
      aside{background:var(--vscode-sideBar-background);border-right:1px solid var(--vscode-panel-border)}
      header,.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header{justify-content:space-between;margin-bottom:12px}
      h1,h2{margin:0;font-weight:600;overflow-wrap:anywhere}h1{font-size:1.35em}h2{font-size:1.05em}
      button,input,select{font:inherit;color:inherit}button{cursor:pointer;border:1px solid transparent;padding:4px 8px;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
      button:disabled{cursor:default;opacity:.55}button:hover:enabled{background:var(--vscode-button-secondaryHoverBackground)}
      button:focus-visible,input:focus-visible,select:focus-visible{outline:1px solid var(--vscode-focusBorder)}
      input,select{background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,transparent);padding:5px;min-width:0}
      #search{width:100%;margin-bottom:8px}nav button{display:block;text-align:left;width:100%;background:transparent;color:inherit;overflow:hidden;text-overflow:ellipsis}
      nav button[aria-current=true]{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
      #properties{width:100%;border-collapse:collapse}th,td{text-align:left;padding:7px 6px;border-bottom:1px solid var(--vscode-panel-border);overflow-wrap:anywhere}th{color:var(--vscode-descriptionForeground);font-weight:500}
      td:nth-child(2){font-family:var(--vscode-editor-font-family);white-space:pre-wrap}td:last-child{width:1%;white-space:nowrap}
      dialog{width:min(28rem,94vw);color:inherit;background:var(--vscode-editorWidget-background);border:1px solid var(--vscode-widget-border,var(--vscode-panel-border));padding:16px}
      dialog::backdrop{background:#0006}form{display:grid;gap:12px}label{display:grid;gap:4px}.actions{justify-content:flex-end}
      #suggestions{max-height:22vh;overflow:auto}#suggestions button{display:block;width:100%;text-align:left}
      .primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}[hidden]{display:none!important}
      #error{color:var(--vscode-errorForeground);margin:0}#access{color:var(--vscode-descriptionForeground)}
      @media(max-width:540px){.layout{display:block;height:auto}aside{max-height:35vh;border-bottom:1px solid var(--vscode-panel-border)}}
      </style></head><body><div class="layout"><aside><header><h2>Sections</h2><button id="add-section">Add section</button></header>
      <input id="search" type="search" aria-label="Filter sections" placeholder="Filter sections"><nav aria-label="INI sections"></nav></aside>
      <main><header><h1 id="heading">Properties</h1><div class="actions"><button id="rename">Rename section</button><button id="remove">Remove section</button><button id="add-property" class="primary">+ Add property</button></div></header>
      <p id="access" hidden>Read-only</p><table id="properties"><thead><tr><th>Property</th><th>Value</th><th></th></tr></thead><tbody></tbody></table><p id="empty" hidden>No properties in this section.</p></main></div>
      <dialog><form><h2 id="dialog-title"></h2><p id="confirm" hidden></p><label id="name-field">Name<input id="name" required></label>
      <div id="suggestions" aria-label="Suggestions" hidden></div>
      <label id="value-field">Value<input id="value"></label><p id="error" role="alert" hidden></p><div class="actions"><button id="cancel" type="button">Cancel</button><button id="apply" class="primary">Apply</button></div></form></dialog>
      <script nonce="${nonce}" src="${web.asWebviewUri(vscode.Uri.joinPath(dist,"ini-form-viewer.js"))}"></script></body></html>`;
    }
  },{supportsMultipleEditorsPerDocument:true});
  return vscode.Disposable.from(open,provider);
}
