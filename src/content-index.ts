import * as vscode from "vscode";
import type {LanguageClient} from "vscode-languageclient/node";

export type IndexStatus =
  | {stage:"working"; label:string; done?:number; total?:number}
  | {stage:"ready"; files:number; units:number; skipped:number; reused:number; duration:number; sources:[string,number][]}
  | {stage:"failed"; error:string};

export function registerContentIndex(context:vscode.ExtensionContext,client:LanguageClient) {
  const command="seapower-ini.showContentIndex";
  const item=vscode.window.createStatusBarItem(command,vscode.StatusBarAlignment.Left,2);
  item.name="Sea Power content index";
  item.command=command;
  let current:IndexStatus={stage:"working",label:"Finding content"};
  let picker:vscode.QuickPick<Entry> | undefined;
  let hide:ReturnType<typeof setTimeout>;
  type Entry=vscode.QuickPickItem & {source?:string;command?:string};
  function describe(status:IndexStatus) {
    if(status.stage==="failed")return status.error;
    if(status.stage==="working")return status.label+(status.total ? " · "+status.done+" / "+status.total : "");
    return status.files+" INIs · "+status.units+" unit IDs · "+status.reused+" reused · "+(status.duration/1000).toFixed(1)+" s"+
      (status.skipped?" · "+status.skipped+" unreadable":"");
  }
  function updatePicker() {
    if(!picker)return;
    const status=current,items:Entry[]=[];
    picker.busy=status.stage==="working";
    picker.placeholder=picker.busy ? "Sources will appear when indexing finishes" : "Select a source to browse its INIs";
    picker.title="Content index · "+describe(status);
    if(status.stage==="ready"){
      for(const [source,n] of status.sources)items.push({label:"$(folder) "+source,description:n+" INIs",source});
    }
    if(items.length)items.push({kind:vscode.QuickPickItemKind.Separator,label:""});
    if(vscode.workspace.workspaceFolders?.length)items.push({label:"$(references) Adjust Imports",command:"seapower-ini.adjustImports"});
    if(!picker.busy)items.push({label:"$(refresh) Rebuild Content Index",command:"seapower-ini.refresh"});
    picker.items=items;
  }
  function update(status:IndexStatus) {
    current=status;
    clearTimeout(hide);
    updatePicker();
    item.tooltip=describe(status)+"\nShow content index";
    if(status.stage==="working")item.text="$(sync~spin) SP.ini "+(status.total ? status.done+"/"+status.total : "indexing");
    else if(status.stage==="failed")item.text="$(warning) SP.ini index failed";
    else {
      item.text=(status.skipped?"$(warning) ":"$(check) ")+"SP.ini "+status.files+" INIs";
      hide=setTimeout(()=>item.hide(),status.skipped?12000:4000);
    }
    item.show();
  }
  async function browse(source:string) {
    const files=await client.sendRequest<{rel:string;uri:string}[]>("seapower/indexFiles",source);
    const seen=new Set<string>(),duplicates=new Set<string>();
    for(const {rel} of files) {
      if(seen.has(rel))duplicates.add(rel);
      seen.add(rel);
    }
    const choices=files.map(({rel,uri})=>({
      label:rel.slice(rel.lastIndexOf("/")+1),description:rel,
      detail:duplicates.has(rel)?vscode.Uri.parse(uri).fsPath:undefined,uri
    }));
    const file=await vscode.window.showQuickPick(choices,
      {title:source+" · Indexed INIs",placeHolder:"Find an INI by name or path",matchOnDescription:true});
    if(file)await vscode.window.showTextDocument(vscode.Uri.parse(file.uri),{preview:true});
  }
  function show() {
    if(picker){picker.show();return;}
    const list=picker=vscode.window.createQuickPick<Entry>();
    list.onDidAccept(()=>{
      const entry=list.selectedItems[0];
      if(!entry)return;
      list.hide();
      if(entry.source)void browse(entry.source).catch(e=>vscode.window.showErrorMessage(e.message));
      else if(entry.command)void vscode.commands.executeCommand(entry.command);
    });
    list.onDidHide(()=>{picker=undefined;list.dispose();});
    updatePicker();
    list.show();
  }
  context.subscriptions.push(item,vscode.commands.registerCommand(command,show),client.onNotification("seapower/indexStatus",update),
    {dispose(){clearTimeout(hide);picker?.dispose();}});
}
