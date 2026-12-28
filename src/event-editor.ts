import * as vscode from "vscode";
import {randomUUID} from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import {parse,field} from "./ini";
import {roots,within,type SearchOptions} from "./roots";
import {campaignResource,pageEdits,pageElements,raster} from "./event-xml";
import {campaignReadOnly} from "./campaign-editor";
import {revealSourceDefinition} from "./source-navigation";

const view="seapower-ini.eventPage";
const page=/\.x(?:a)?ml$/i;

async function pageResources(uri:vscode.Uri,options:SearchOptions) {
  const folder=path.dirname(uri.fsPath),match=/^(.*)[\\/]campaigns[\\/]([^\\/]+)[\\/]/i.exec(uri.fsPath);
  const files=new Map<string,string>(),dirs=new Set<string>();
  const search:string[]=[];
  async function collect(dir:string) {
    if (dirs.has(dir)) return;
    dirs.add(dir);
    const entries=await fs.readdir(dir,{withFileTypes:true}).catch(()=>[]);
    for (const f of entries) if (f.isFile() && raster.test(f.name)) {
      const key=f.name.replace(raster,"");
      if (!files.has(key)) files.set(key,path.join(dir,f.name));
    }
  }
  if (match) {
    const [,base,campaign]=match;
    const folders=vscode.workspace.workspaceFolders?.map(f=>({uri:f.uri.toString()}));
    const content=await roots(options,folders);
    const candidates=[...new Set(content.map(r=>r.dir))];
    const available=await Promise.all(candidates.map(async root=>
      (await fs.stat(path.join(root,"campaigns")).catch(()=>undefined))?.isDirectory() ? root : undefined));
    search.push(...new Set([base,...available.filter(Boolean)]));
    const ini=path.join(base,"campaigns",campaign,"campaign.ini");
    const doc=vscode.workspace.textDocuments.find(d=>d.uri.fsPath===ini);
    const source=doc?.getText() ?? await fs.readFile(ini,"utf8").catch(()=>"");
    const rel=path.relative(base,uri.fsPath).replaceAll("\\","/").toLowerCase();
    const specific=new Set<string>(),shared=new Set<string>();
    for (const section of parse(source).sections) {
      if (!/^Mission\d+$/i.test(section.name)) continue;
      for (const k of section.keys) {
        const locale=/^AssetsPath_(\w+)$/i.exec(k.name)?.[1];
        if (!locale) continue;
        const dir=campaignResource(k.value);
        if (!dir) continue;
        const file=field(section,"filepath_"+locale.toLowerCase())?.value;
        if (file?.replaceAll("\\","/").toLowerCase()===rel) specific.add(dir);
        else shared.add(dir);
      }
    }
    // Linked slides may have no entry of their own. Prefer explicit bindings,
    // then sibling images, then the campaign's other configured art folders.
    const load=async (dir:string)=>{
      for (const root of search) {
        const full=path.resolve(root,dir);
        if (within(root,full)) await collect(full);
      }
    };
    for (const dir of specific) await load(dir);
    await collect(folder);
    const own=campaignResource(path.relative(base,folder));
    if (own) await load(own);
    for (const dir of shared) await load(dir);
  } else await collect(folder);
  return {files,search};
}

export function registerEventEditor(context:vscode.ExtensionContext,options:()=>SearchOptions,indexed:vscode.Event<void>) {
  const dist=vscode.Uri.joinPath(context.extensionUri,"dist");
  const open=vscode.commands.registerCommand("seapower-ini.openEventPage",(resource?:vscode.Uri)=>{
    const uri=resource ?? vscode.window.activeTextEditor?.document.uri;
    if (uri?.scheme==="file" && page.test(uri.path)) return vscode.commands.executeCommand("vscode.openWith",uri,view);
    void vscode.window.showInformationMessage("Open a campaign event XML or XAML file.");
  });
  const editor=vscode.window.registerCustomEditorProvider(view,{
    async resolveCustomTextEditor(document,panel) {
      if (revealSourceDefinition(document,panel)) return;
      const {uri}=document,web=panel.webview;
      if (uri.scheme!=="file" || !page.test(uri.path)) throw Error("Open a local event XML or XAML file.");
      let images:string[][]=[],search:string[]=[],revision=0;
      async function resources() {
        const current=++revision;
        const {files,search:roots}=await pageResources(uri,options());
        if (current!==revision) return;
        search=roots;
        images=[...files].map(([key,file])=>[key,web.asWebviewUri(vscode.Uri.file(file)).with({query:"v="+current}).toString()]);
        const dirs=new Set([...files.values()].map(file=>path.dirname(file)));
        web.options={enableScripts:true,localResourceRoots:[dist,...[...dirs].map(dir=>vscode.Uri.file(dir))]};
      }
      await resources();
      let busy=false;
      async function update(error="",applied=false) {
        const locked=await campaignReadOnly(document);
        await web.postMessage({xml:document.getText(),name:path.basename(uri.path),version:document.version,images,locked,error,applied});
      }
      const refresh=()=>resources().then(()=>update(),err=>update(err.message));
      const reindex=indexed(()=>void refresh());
      const changes=vscode.workspace.onDidChangeTextDocument(e=>{
        if (e.document===document && e.contentChanges.length && !busy) void update();
      });
      const saved=vscode.workspace.onDidSaveTextDocument(d=>{
        if (path.basename(d.uri.path).toLowerCase()==="campaign.ini") void refresh();
      });
      const config=vscode.workspace.onDidChangeConfiguration(e=>{
        if (e.affectsConfiguration("files",uri) || e.affectsConfiguration("seapowerIni",uri)) void refresh();
      });
      const messages=web.onDidReceiveMessage(async msg=>{
        if (msg.type==="ready") return update();
        if (busy) return;
        try {
          const check=()=>{
            if (document.isClosed || document.version!==msg.version) throw Error("The page changed. Review the latest version before editing.");
          };
          check();
          if (msg.type==="source") {
            const span=Number.isInteger(msg.index) ? pageElements(document.getText())[msg.index] : undefined;
            await vscode.window.showTextDocument(document,{viewColumn:vscode.ViewColumn.Beside,preview:true,
              selection:span && new vscode.Range(document.positionAt(span.start),document.positionAt(span.end))});
            return;
          }
          if (msg.type==="link") {
            const rel=campaignResource(msg.path);
            if (!rel || !page.test(rel)) throw Error("Choose a campaign XML or XAML page.");
            for (const root of search) {
              const file=path.resolve(root,rel);
              if (within(root,file) && (await fs.stat(file).catch(()=>undefined))?.isFile()) {
                return await vscode.commands.executeCommand("vscode.openWith",vscode.Uri.file(file),view);
              }
            }
            throw Error("Page not found in this campaign or its imports.");
          }
          if (msg.type!=="apply") return;
          busy=true;
          if (await campaignReadOnly(document)) throw Error("This page is read-only.");
          check();
          const edits=new vscode.WorkspaceEdit();
          for (const e of pageEdits(document.getText(),msg.changes))
            edits.replace(uri,new vscode.Range(document.positionAt(e.start),document.positionAt(e.end)),e.text);
          if (!await vscode.workspace.applyEdit(edits)) throw Error("Could not apply the event changes.");
          await update("",true);
        } catch (e) {await update(e.message);}
        finally {busy=false;}
      });
      panel.onDidDispose(()=>{revision++;reindex.dispose();saved.dispose();changes.dispose();config.dispose();messages.dispose();});
      const nonce=randomUUID(),asset=(name:string)=>web.asWebviewUri(vscode.Uri.joinPath(dist,name));
      web.html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${web.cspSource}; style-src ${web.cspSource}; font-src ${web.cspSource}; script-src 'nonce-${nonce}';">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <link rel="stylesheet" href="${asset("codicon.css")}"><link rel="stylesheet" href="${asset("event-viewer.css")}"></head>
        <body><script nonce="${nonce}" src="${asset("event-viewer.js")}"></script></body></html>`;
    }
  },{webviewOptions:{retainContextWhenHidden:true}});
  return vscode.Disposable.from(open,editor);
}
