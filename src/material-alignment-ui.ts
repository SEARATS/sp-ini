import * as vscode from "vscode";
import {basename,dirname,extname,join,relative} from "node:path";
import {materialDifferences,mtlMaterials,type MaterialDifference,type MaterialEdit} from "./material-alignment";
import {referenceLocked} from "./reference-access";

type Side = "ini"|"mtl";
interface Pair {
  id:number; ini:vscode.Uri; mtl:vscode.Uri; iniText:string; mtlText:string;
  diff:MaterialDifference;
}
const code="material-alignment";
const cmd="seapower-ini.applyMaterialAlignment";
const relevant=(uri:vscode.Uri)=>uri.scheme==="file" && /\.(ini|mtl)$/i.test(uri.fsPath);
const asRange=(s:{line:number;start:number;end:number})=>new vscode.Range(s.line,s.start,s.line,s.end);

async function materialDirectory(folder:string) {
  // Sea Power texture paths start at the mod root; Wavefront paths start beside the MTL.
  for (let current=folder;;current=dirname(current)) {
    try {
      await vscode.workspace.fs.stat(vscode.Uri.file(join(current,"_info.ini")));
      return relative(current,folder).replace(/\\/g,"/");
    } catch { if (dirname(current)===current) return ""; }
  }
}
async function source(uri:vscode.Uri) {
  const open=vscode.workspace.textDocuments.find(doc=>doc.uri.toString()===uri.toString());
  if (open) return open.getText();
  try {return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("utf8");} catch {return undefined;}
}

export function registerMaterialAlignment() {
  const diagnostics=vscode.languages.createDiagnosticCollection(code);
  const pairs=new Map<string,Pair[]>();
  let serial=0;
  const updateMenu=()=>void vscode.commands.executeCommand("setContext","seapowerIni.hasMaterialMismatch",
    !!pairs.get(vscode.window.activeTextEditor?.document.uri.toString())?.length);
  const jobs=new Map<string,{timer:ReturnType<typeof setTimeout>}>();
  async function scan(folder:string,job:{timer:ReturnType<typeof setTimeout>}) {
    const docs=vscode.workspace.textDocuments.filter(doc=>relevant(doc.uri) && dirname(doc.uri.fsPath)===folder);
    const found:Pair[]=[];
    if (docs.some(doc=>/\.mtl$/i.test(doc.fileName) || /^\s*\[(Shader|Textures|Properties)\]/im.test(doc.getText()))) {
      const entries=await vscode.workspace.fs.readDirectory(vscode.Uri.file(folder)).then(a=>a,()=>[]);
      const files=entries.filter(([,type])=>!!(type & vscode.FileType.File)).map(([name])=>name);
      const inis=new Map(files.filter(n=>/\.ini$/i.test(n)).map(n=>[basename(n,extname(n)).toLowerCase(),n]));
      const open=new Set(docs.map(doc=>basename(doc.fileName)));
      const cache=new Map<string,Promise<string>>(),dir=await materialDirectory(folder);
      for (const name of files.filter(n=>/\.mtl$/i.test(n))) {
        if (jobs.get(folder)!==job) return;
        const mtlUri=vscode.Uri.file(join(folder,name)),mtlText=await source(mtlUri);
        if (mtlText===undefined) continue;
        const mtl=mtlMaterials(mtlText),names=new Set<string>(),ambiguous=new Set<string>();
        for (const block of mtl.blocks) {
          const key=block.name.toLowerCase();
          if (names.has(key)) ambiguous.add(key);
          names.add(key);
        }
        for (const block of mtl.blocks) {
          const key=block.name.toLowerCase(),iniName=inis.get(key);
          if (!iniName || ambiguous.has(key) || !(open.has(name)||open.has(iniName))) continue;
          const uri=vscode.Uri.file(join(folder,iniName));
          if (!cache.has(iniName)) cache.set(iniName,source(uri));
          const iniText=await cache.get(iniName);
          if (iniText===undefined) continue;
          for (const diff of materialDifferences(mtl,block,iniText,dir)) found.push({id:++serial,ini:uri,mtl:mtlUri,iniText,mtlText,diff});
        }
      }
    }
    if (jobs.get(folder)!==job) return;
    jobs.delete(folder);
    for (const doc of docs) {
      const side:Side=/\.ini$/i.test(doc.fileName)?"ini":"mtl";
      const matches=found.filter(pair=>pair[side].toString()===doc.uri.toString());
      pairs.set(doc.uri.toString(),matches);
      diagnostics.set(doc.uri,matches.map(pair=>{
        const other=side==="ini"?"mtl":"ini";
        const d=new vscode.Diagnostic(asRange(pair.diff[side]),pair.diff.message,vscode.DiagnosticSeverity.Warning);
        d.source="Sea Power INI";d.code=code;
        d.relatedInformation=[new vscode.DiagnosticRelatedInformation(new vscode.Location(pair[other],asRange(pair.diff[other])),basename(pair[other].fsPath))];
        return d;
      }));
    }
    updateMenu();
  }
  function schedule(uri:vscode.Uri) {
    if (!relevant(uri)) return;
    const folder=dirname(uri.fsPath);
    clearTimeout(jobs.get(folder)?.timer);
    const job={timer:setTimeout(()=>void scan(folder,job),150)};
    jobs.set(folder,job);
  }
  const actions=(doc:vscode.TextDocument,range:vscode.Range)=>{
    const side:Side=/\.ini$/i.test(doc.fileName)?"ini":"mtl";
    const result:vscode.CodeAction[]=[];
    for (const pair of pairs.get(doc.uri.toString())??[]) {
      if (pair.diff[side].line<range.start.line || pair.diff[side].line>range.end.line) continue;
      const preferred=pair.diff.preferredTarget;
      const destinations:Side[]=[preferred,preferred==="mtl"?"ini":"mtl"];
      for (const dest of destinations) {
        if (referenceLocked(pair[dest])) continue;
        const sourceName=dest==="ini"?"MTL":"INI",file=basename(pair[dest].fsPath);
        const change=dest==="ini"?pair.diff.toIni:pair.diff.toMtl;
        const title=change.text==="" ? "Clear "+pair.diff.field+" in "+file+" to match "+sourceName :
          "Use "+sourceName+" "+pair.diff.field+" in "+file;
        const action=new vscode.CodeAction(title,vscode.CodeActionKind.QuickFix);
        action.isPreferred=dest===preferred;
        action.diagnostics=diagnostics.get(doc.uri)?.filter(d=>d.message===pair.diff.message);
        action.command={command:cmd,title,arguments:[doc.uri.toString(),pair.id,dest]};
        result.push(action);
      }
    }
    return result;
  };
  const apply=vscode.commands.registerCommand(cmd,async (uri:string,id:number,dest:Side)=>{
    const pair=pairs.get(uri)?.find(p=>p.id===id);
    if (!pair || !["ini","mtl"].includes(dest) || referenceLocked(pair[dest])) return false;
    const doc=await vscode.workspace.openTextDocument(pair[dest]);
    const other=dest==="ini"?"mtl":"ini";
    if (await source(pair[other])!==pair[other+"Text"] || doc.getText()!==pair[dest+"Text"]) {
      schedule(doc.uri);
      void vscode.window.showInformationMessage("The material changed. Choose the Quick Fix again.");
      return false;
    }
    const fix:MaterialEdit=dest==="ini"?pair.diff.toIni:pair.diff.toMtl;
    const edit=new vscode.WorkspaceEdit();
    edit.replace(doc.uri,asRange(fix),fix.text);
    return vscode.workspace.applyEdit(edit);
  });
  const menu=vscode.commands.registerTextEditorCommand("seapower-ini.fixMaterialAlignment",async editor=>{
    const fixes=actions(editor.document,editor.document.lineAt(editor.selection.active.line).range);
    if (!fixes.length) {void vscode.window.showInformationMessage("No editable material mismatch on this line.");return;}
    const item=await vscode.window.showQuickPick(fixes.map(fix=>({label:fix.title,description:fix.isPreferred?"Recommended":undefined,
      command:fix.command})),{title:"Fix material mismatch"});
    if (item) await vscode.commands.executeCommand(cmd,...item.command.arguments);
  });
  const provider=vscode.languages.registerCodeActionsProvider({scheme:"file",pattern:"**/*.{[iI][nN][iI],[mM][tT][lL]}"},{
    provideCodeActions:(doc,range)=>actions(doc,range)
  },{providedCodeActionKinds:[vscode.CodeActionKind.QuickFix]});
  const watcher=vscode.workspace.createFileSystemWatcher("**/*.{[iI][nN][iI],[mM][tT][lL]}");
  const onFile=(uri:vscode.Uri)=>{
    if(vscode.workspace.textDocuments.some(d=>relevant(d.uri) && dirname(d.fileName)===dirname(uri.fsPath))) schedule(uri);
  };
  watcher.onDidChange(onFile);watcher.onDidCreate(onFile);watcher.onDidDelete(onFile);
  for (const doc of vscode.workspace.textDocuments) schedule(doc.uri);
  return vscode.Disposable.from(diagnostics,provider,apply,menu,watcher,
    vscode.window.onDidChangeActiveTextEditor(updateMenu),
    vscode.workspace.onDidOpenTextDocument(doc=>schedule(doc.uri)),
    vscode.workspace.onDidChangeTextDocument(e=>schedule(e.document.uri)),
    vscode.workspace.onDidCloseTextDocument(doc=>{pairs.delete(doc.uri.toString());diagnostics.delete(doc.uri);schedule(doc.uri);}),
    {dispose:()=>{for(const job of jobs.values()) clearTimeout(job.timer);jobs.clear();}});
}
