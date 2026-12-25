import * as vscode from "vscode";
import type {Action,LivePreview,listen} from "./preview-mcp";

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
        const visible=[...previews.values()].map(p=>p.info()).filter(p=>p.visible);
        const ready=visible.filter(p=>p.ready).length;
        void vscode.window.showInformationMessage(
          "Preview MCP (local stdio) · "+(vscode.workspace.name || "this window")+" · "+ready+" of "+visible.length+
          " visible previews ready. Configuration copied. Keep the session key private.","Stop Preview MCP"
        ).then(choice=>{if (choice && session===pending) stop();});
      } catch(error) {
        if(session===pending) stop();
        throw error;
      }
    }));
}

// Each panel can service one GPU query at a time. A delayed response must
// never settle a newer query after a timeout, document change or tab close.
export function previewQueries(web:vscode.Webview,current:()=>number,ready:()=>boolean) {
  let sequence=0;
  let reply:(message:{id:number;error?:string;result?:unknown})=>void;
  return {
    receive(message:Parameters<typeof reply>[0]) {reply?.(message);},
    dispose() {reply?.({id:sequence,error:"Preview closed."});},
    run(action:Action) {
      if(reply) throw Error("Preview busy. Retry when the current capture or clearance check finishes.");
      const version=current(),id=++sequence;
      return new Promise((resolve,reject)=>{
        const fail=(error:string)=>reply?.({id,error});
        const timeout=setTimeout(()=>fail("Preview timed out."),15000);
        reply=message=>{
          if(message.id!==id) return;
          clearTimeout(timeout);
          reply=undefined;
          if(message.error) reject(Error(message.error));
          else if(version!==current() || !ready()) reject(Error("Preview changed. Retry."));
          else resolve(message.result);
        };
        void web.postMessage({type:"previewQuery",action,version,id})
          .then(ok=>{if(!ok) fail("Preview is hidden.");},()=>fail("Preview closed."));
      });
    }
  };
}
