import {revealSourceDefinition} from "./source-navigation";
import {randomUUID} from "node:crypto";
import * as path from "node:path";
import * as vscode from "vscode";
import type {FormValueRequest} from "./ini-form-values";
import {unitHints} from "./unit-hints";
import {MissingEntries,type MissingSettings} from "./missing-entries";
import {family} from "./catalog";
import {parse} from "./ini";
import {formEdits,formSections,type FormAction,type FormSuggestion} from "./ini-form";

export function registerIniForm(context:vscode.ExtensionContext,referenceFiles:()=>Promise<{dir:string}[]>,
  suggest:(params:{uri:string;text:string;line?:number})=>Promise<FormSuggestion[]>,
  values:(params:FormValueRequest)=>Promise<string[]>) {
  const view="seapower-ini.form",dist=vscode.Uri.joinPath(context.extensionUri,"dist");
  const open=vscode.commands.registerCommand("seapower-ini.editForm",(resource?:vscode.Uri)=>{
    const uri=resource ?? vscode.window.activeTextEditor?.document.uri;
    if (uri) return vscode.commands.executeCommand("vscode.openWith",uri,view);
  });
  const panels=new Set<vscode.WebviewPanel>();
  const promote=vscode.commands.registerCommand("seapower-ini.promoteFormHeader",info=>{
    const panel=[...panels].find(p=>p.active);
    if (panel && info?.spIniFormHeading) return panel.webview.postMessage({
      promoteLine:info.spIniFormLine,name:info.spIniFormHeading,version:info.spIniFormVersion});
  });
  const provider=vscode.window.registerCustomEditorProvider(view,{
    async resolveCustomTextEditor(document,panel) {
      if (revealSourceDefinition(document,panel)) return;
      panels.add(panel);
      const web=panel.webview, uri=document.uri;
      web.options={enableScripts:true,localResourceRoots:[dist]};
      const readRules=()=>new MissingEntries(vscode.workspace.getConfiguration("seapowerIni",uri).get<MissingSettings>("missingEntries"));
      let missing=readRules(),references=await referenceFiles();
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
        const version=document.version,text=document.getText(),doc=parse(text),units=new Map<number,string>();
        if (vscode.workspace.getConfiguration("seapowerIni",uri).get("unitHints.enabled",true)) {
          const hints=await unitHints(doc,uri.toString(),{start:{line:0,character:0},end:{line:doc.lines.length,character:0}});
          for (const hint of hints) {
            const line=hint.position.line;
            units.set(line,[units.get(line),hint.label].filter(Boolean).join(", "));
          }
        }
        const warnings=[...missing.check(family(uri.toString(),doc),doc)].map(({section,level,message,fix})=>({line:section.line,level,message,fix}));
        await web.postMessage({version,warnings,sections:formSections(doc,uri.toString(),units),locked,...extra});
      }
      const changes=vscode.workspace.onDidChangeTextDocument(e=>{
        if (!writing && e.document===document && e.contentChanges.length) void snapshot();
      });
      const configs=vscode.workspace.onDidChangeConfiguration(async e=>{
        if (e.affectsConfiguration("seapowerIni.missingEntries",uri)) missing=readRules();
        if (e.affectsConfiguration("seapowerIni.search",uri) || e.affectsConfiguration("seapowerIni.searchPaths",uri) ||
            ["gameDirectory","localModDirectories","workshopDirectories"].some(key=>e.affectsConfiguration("seapowerIni."+key,uri))) references=await referenceFiles();
        if (e.affectsConfiguration("seapowerIni",uri) || e.affectsConfiguration("files",uri)) await snapshot();
      });
      let writing=false;
      const messages=web.onDidReceiveMessage(async msg=>{
        if (msg.type==="save") {await document.save();return;}
        if (msg.type==="ready") {await snapshot();return;}
        if (msg.type==="values") {
          const labels=await values({uri:uri.toString(),text:document.getText(),sectionLine:msg.sectionLine,key:msg.key,prefix:msg.prefix,column:msg.column}).catch(()=>[]);
          await web.postMessage({completion:msg.request,labels});
          return;
        }
        if (msg.type==="suggest") {
          try {
            const items=await suggest({uri:uri.toString(),text:document.getText(),line:msg.line});
            await web.postMessage({request:msg.request,items});
          } catch {await web.postMessage({request:msg.request,items:[],unavailable:true});}
          return;
        }
        if (msg.type!=="apply") return;
        if (writing) {await web.postMessage({error:"Another edit is being applied.",inline:msg.inline});return;}
        writing=true;
        try {
          if (await readOnly()) throw Error("This INI is read-only.");
          if (msg.version!==document.version) throw Error("The INI changed. Reopen the field to edit the latest version.");
          const action:FormAction=msg.action,doc=parse(document.getText());
          if (msg.inline) {
            const current=doc.entries.find(k=>k.line===action.line);
            if (action.kind!=="editProperty" || current?.name!==action.name || current?.value!==msg.original ||
                (current?.section?.line ?? -1)!==msg.sectionLine)
              throw Error("This property changed. Review its current value and edit again.");
          }
          const edit=new vscode.WorkspaceEdit();
          const edits=formEdits(doc,action,document.eol===vscode.EndOfLine.CRLF ? "\r\n" : "\n");
          for (const p of edits)
            edit.replace(uri,new vscode.Range(p.line,p.start,p.endLine,p.end),p.text);
          if (edit.size && !await vscode.workspace.applyEdit(edit)) throw Error("VS Code could not apply the edit.");
          const inserted=edits[0];
          const selected=action.kind==="addSection" || action.kind==="addCategory" || action.kind==="addSubcategory"
            ? inserted.line+inserted.text.split(/\r?\n/).findIndex(line=>line.startsWith("[")) : undefined;
          await snapshot({applied:true,selected,inline:msg.inline});
        } catch(error) {await snapshot({error:error.message,inline:msg.inline});}
        finally {writing=false;}
      });
      panel.onDidDispose(()=>{panels.delete(panel);messages.dispose();changes.dispose();configs.dispose();});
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
      nav details{margin:3px 0}nav details details{margin-left:12px}nav summary{cursor:pointer;font-weight:600;padding:4px 0}nav details button{padding-left:1.4rem}
      .category h2{font-size:1.3em}.category{border-bottom:1px solid var(--vscode-panel-border)}.property-group{font-weight:600}
      nav button[aria-current=true]{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
      .section{margin-bottom:22px}.section table{width:100%;border-collapse:collapse;table-layout:fixed}.section col:first-child{width:39%}.section col:last-child{width:2.5rem}
      .field{display:flex;align-items:center;gap:4px}.field input,.field select{width:0;flex:1;font-family:var(--vscode-editor-font-family)}
      .value-menu{position:fixed;z-index:10;max-height:9rem;overflow:auto;background:var(--vscode-editorSuggestWidget-background,var(--vscode-editor-background));border:1px solid var(--vscode-widget-border,var(--vscode-panel-border))}.value-menu [role=option]{padding:3px 6px;cursor:pointer}.value-menu [aria-selected=true]{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
      .collider-row{border-bottom:1px solid var(--vscode-panel-border);padding:3px 0}.collider-row summary{cursor:pointer}.collider-row summary small{color:var(--vscode-descriptionForeground);margin-left:1em}.collider-row .actions{justify-content:flex-start;margin:5px 0}.remove{width:1.8rem;padding:2px}.tuple-cell{display:flex;flex:1;min-width:0;flex-direction:column}.tuple-cell input{width:100%;flex:auto}.tuple-cell span{font:var(--vscode-font-size) var(--vscode-font-family);color:var(--vscode-descriptionForeground)}
      .collection{flex:1;min-width:0}.collection-row{display:flex;align-items:center;gap:3px}.collection-row+.collection-row{margin-top:3px}.collection-row button{padding:2px 4px}.collection-row input{min-width:2em}
      .unit{color:var(--vscode-descriptionForeground);white-space:nowrap}.step{padding:2px 6px}.key{background:transparent;text-align:left;color:inherit;padding:0;overflow-wrap:anywhere}
      .warnings{color:var(--vscode-editorWarning-foreground);margin:4px 0 10px;padding-left:1.4em}.warnings .error{color:var(--vscode-editorError-foreground)}.warnings .information{color:var(--vscode-editorInfo-foreground)}.warnings .hint{color:var(--vscode-descriptionForeground)}
      #notice{position:sticky;top:0;background:var(--vscode-editorWidget-background);color:var(--vscode-errorForeground);padding:6px;z-index:1}
      td{text-align:left;padding:7px 6px;border-bottom:1px solid var(--vscode-panel-border);overflow-wrap:anywhere}
      td:nth-child(2){font-family:var(--vscode-editor-font-family);white-space:pre-wrap}td:last-child{width:1%;white-space:nowrap}
      dialog{width:min(28rem,94vw);color:inherit;background:var(--vscode-editorWidget-background);border:1px solid var(--vscode-widget-border,var(--vscode-panel-border));padding:16px}
      dialog::backdrop{background:#0006}form{display:grid;gap:12px}label{display:grid;gap:4px}.actions{justify-content:flex-end}
      #suggestions{max-height:22vh;overflow:auto}#suggestions button{display:block;width:100%;text-align:left}
      .primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}[hidden]{display:none!important}
      #error{color:var(--vscode-errorForeground);margin:0}#access{color:var(--vscode-descriptionForeground)}
      @media(max-width:540px){.layout{grid-template-columns:1fr;grid-template-rows:minmax(5rem,25vh) 1fr}aside{border-bottom:1px solid var(--vscode-panel-border)}}
      </style></head><body><div class="layout"><aside><header><h2>Sections</h2><div class="actions"><button id="add-category">Add category</button><button id="add-section">Add section</button></div></header>
      <input id="search" type="search" aria-label="Filter sections" placeholder="Filter sections"><nav aria-label="INI sections"></nav></aside>
      <main><p id="access" hidden>Read-only</p><p id="notice" role="alert" hidden></p><div id="sections"></div></main></div>
      <dialog><form><h2 id="dialog-title"></h2><p id="confirm" hidden></p><label id="name-field">Name<input id="name" required></label>
      <div id="suggestions" aria-label="Suggestions" hidden></div>
      <label id="value-field">Value<input id="value"></label><label id="group-field" hidden>Property group (optional)<input id="group-name" list="group-names"><datalist id="group-names"></datalist></label><p id="error" role="alert" hidden></p><div class="actions"><button id="cancel" type="button">Cancel</button><button id="apply" class="primary">Apply</button></div></form></dialog>
      <script nonce="${nonce}" src="${web.asWebviewUri(vscode.Uri.joinPath(dist,"ini-form-viewer.js"))}"></script></body></html>`;
    }
  },{supportsMultipleEditorsPerDocument:true});
  return vscode.Disposable.from(open,promote,provider);
}
