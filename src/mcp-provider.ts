import * as vscode from "vscode";

// Keep the existing 1.82 extension baseline. Newer hosts provide this API at runtime.
interface McpHost {
  lm?:{
    registerMcpServerDefinitionProvider(id:string,provider:{
      onDidChangeMcpServerDefinitions:vscode.Event<void>;
      provideMcpServerDefinitions():unknown[];
    }):vscode.Disposable;
  };
  McpStdioServerDefinition?:new(label:string,command:string,args:string[],env:Record<string,string>,version:string)=>unknown;
}

export function registerMcp(context:vscode.ExtensionContext) {
  const {lm,McpStdioServerDefinition}=vscode as McpHost;
  if (!lm?.registerMcpServerDefinitionProvider || !McpStdioServerDefinition) return;
  const changes=new vscode.EventEmitter<void>();
  context.subscriptions.push(changes,
    vscode.workspace.onDidChangeConfiguration(e=>{
      if (e.affectsConfiguration("seapowerIni.mcp.enabled")) changes.fire();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(()=>changes.fire()),
    vscode.workspace.onDidGrantWorkspaceTrust(()=>changes.fire()),
    lm.registerMcpServerDefinitionProvider("seapower-ini.language",{
      onDidChangeMcpServerDefinitions:changes.event,
      provideMcpServerDefinitions(){
        if (!vscode.workspace.isTrusted || !vscode.workspace.getConfiguration("seapowerIni").get("mcp.enabled",true)) return [];
        return (vscode.workspace.workspaceFolders ?? []).filter(f=>f.uri.scheme==="file").map(folder=>
          new McpStdioServerDefinition("Sea Power INI · "+folder.name,process.execPath,
            [context.asAbsolutePath("dist/mcp.js"),folder.uri.fsPath],{ELECTRON_RUN_AS_NODE:"1"},context.extension.packageJSON.version));
      }
    }));
}
