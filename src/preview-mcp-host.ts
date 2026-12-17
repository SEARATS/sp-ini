import * as vscode from "vscode";
import type {LivePreview,listen} from "./preview-mcp";

export function registerPreviewMcp(context:vscode.ExtensionContext,previews:Map<string,LivePreview>) {
  let session:ReturnType<typeof listen> | undefined;
  function stop() {
    void session?.then(s=>s.dispose(),()=>{});
    session=undefined;
  }
  return vscode.Disposable.from({dispose:stop},
    vscode.commands.registerCommand("seapower-ini.stopPreviewMcp",stop),
    vscode.commands.registerCommand("seapower-ini.startPreviewMcp",async()=>{
      if(!vscode.workspace.isTrusted || vscode.env.remoteName)
        throw Error("Preview MCP requires a trusted local window.");
      // Don't expose this command to other tools via a return value.
      const action="Copy configuration";
      const choice=await vscode.window.showInformationMessage(
        "Allow a local MCP client to inspect open entity previews, capture images, measure clearances and change the displayed loadout?",
        {modal:true,detail:"The clipboard configuration contains a private session key. Stop Preview MCP or close this window to revoke it."},action);
      if(choice!==action) return;
      const pending=session ??= import("./preview-mcp").then(m=>m.listen(previews));
      try {
        const {token}=await pending;
        if(session!==pending) return;
        const config={command:"node",args:[context.asAbsolutePath("dist/preview-stdio.js")],env:{SP_INI_SESSION:token}};
        await vscode.env.clipboard.writeText(JSON.stringify({mcpServers:{"sp-ini-preview":config}},null,2));
        void vscode.window.showInformationMessage("Preview MCP configuration copied. Keep this window open and the session key private.");
      } catch(error) {
        if(session===pending) stop();
        throw error;
      }
    }));
}
