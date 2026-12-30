import {BrowserCache} from "./kitbash-cache";
import {assemblyMembers,meshAssembly} from "./kitbash-assemblies";
import {assemblyHit} from "./kit-assembly-search";
import {pinAssembly,pinnedAssemblies,kitChanged,savedKey,syncPalette} from "./kit-palette";
import type {ThumbnailNotice} from "./thumbnail-progress";
import {inventoryParts,libraryParts,type KitInventory,type KitLibrary} from "./kitbash-inventory";
import {randomBytes} from "node:crypto";
import * as vscode from "vscode";
import {kitSections,type KitPart} from "./kitbash-library";
import type {KitAsset,KitMember} from "./kitbash-assets";
import type {EntityScene} from "./entity-model";

type Request=<T>(method:string,params:object,token:vscode.CancellationToken)=>Promise<T>;


export function registerKitbashBrowser(context:vscode.ExtensionContext,request:Request,indexed:vscode.Event<string[] | undefined>,progress:vscode.Event<ThumbnailNotice>,
  indexProgress:vscode.Event<number|null>) {
  let panel:vscode.WebviewPanel;
  const command=vscode.commands.registerCommand("seapower-ini.openMeshBrowser",()=>{
    if (panel) {panel.reveal();return;}
    const dist=vscode.Uri.joinPath(context.extensionUri,"dist");
    panel=vscode.window.createWebviewPanel("seapower-ini.kitbash","Kitbash Mesh Browser",vscode.ViewColumn.Active,
      {enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[dist]});
    panel.iconPath=vscode.Uri.joinPath(dist,"icon.png");
    const current=panel,web=panel.webview;
    const saved=new Set(context.workspaceState.get<string[]>(savedKey,[]));
    const pending=new Map<number,vscode.CancellationTokenSource>();
    let parts=new Map<string,KitPart>(),load:vscode.CancellationTokenSource;
    function post(message:object) {if (panel===current) void web.postMessage(message);}
    let vanillaOnly=true,cache:BrowserCache,base:KitLibrary;
    function snapshot(packed:KitLibrary,cached:boolean,inventory?:KitInventory) {
      post({type:"library",packed,pins:pinnedAssemblies(context),saved:[...saved],vanillaOnly,cached,inventory,hashes:cache.hashes()});
    }
    async function library(rebuild=false) {
      load?.cancel();load?.dispose();
      const task=load=new vscode.CancellationTokenSource();
      const config=vscode.workspace.getConfiguration("seapowerIni");
      const previous=cache;
      void previous?.flush();
      cache=new BrowserCache((context.storageUri??context.globalStorageUri).fsPath,
        [vscode.env.language,vanillaOnly,config.get("gameDirectory"),config.get("localModDirectories"),
          config.get("workshopDirectories"),config.get("searchPaths"),config.get("imports")]);
      const currentCache=cache;
      let fresh=false;
      if (!rebuild && !base) void Promise.all([cache.read("library"),cache.ready]).then(([packed])=>{
        if (fresh || task!==load) return;
        if (packed) snapshot(packed,true);
      });
      if (!base && vanillaOnly) void request("seapower/kitStarter",{},task.token).then(lists=>{
        if (lists && task===load) post({type:"starter",lists});
      }).catch(()=>{});
      try {
        if (rebuild) await request("seapower/rebuild",undefined,task.token);
        const packed=await request<KitLibrary>("seapower/kitLibrary",{locale:vscode.env.language,vanillaOnly,saved:[...saved],packed:true},task.token);
        await currentCache.ready;
        if (task.token.isCancellationRequested) return;
        fresh=true;
        base=packed;
        void cache.write("library",packed);
        parts=new Map(libraryParts(packed).map(part=>[part.id,part]));
        snapshot(packed,false);
        if (saved.size) await syncPalette(context,saved,parts);
      } catch (error) {
        fresh=true;
        if (!task.token.isCancellationRequested) post({type:"libraryError",error:String(error.message || error)});
      }
    }
    const progressId=randomBytes(12).toString("hex");
    const updates=progress(update=>{
      if (update.panel===progressId && pending.has(update.ticket)) post({type:"thumbnailProgress",...update});
    });
    const indexing=indexProgress(done=>post({type:"indexProgress",done}));
    const changes=indexed(changed=>{
      post({type:"invalidate",changed});
      void library();
    });
    const events=web.onDidReceiveMessage(async message=>{
      if (message.type==="ready" || message.type==="reload") {
        vanillaOnly=!!message.vanillaOnly;
        await library(message.type==="reload");return;
      }
      if (message.type==="inventory" && load) {
        const task=load;
        const all:KitInventory={groups:[],metrics:{}};
        let started=false,shown=false;
        void cache.read("inventory").then(inventory=>{
          if (inventory && task===load && !started) {
            shown=true;
            snapshot(base,true,inventory);
          }
        });
        try {
          for (let page=0;;page++) {
            const {groups,metrics,more,progress}=await request<KitInventory & {more:boolean;progress?:number}>("seapower/kitInventory",{page,vanillaOnly,saved:[...saved]},task.token);
            if (task!==load || task.token.isCancellationRequested) return;
            for (const part of inventoryParts(groups)) parts.set(part.id,part);
            started=true;
            all.groups.push(...groups);
            Object.assign(all.metrics,metrics);
            if (!shown) post({type:"inventory",groups,metrics,more,progress});
            if (!more) {
              if (shown) snapshot(base,false,all);
              void cache.write("inventory",all);
              if (saved.size) await syncPalette(context,saved,parts);
              break;
            }
          }
        } catch(error) {
          started=true;
          if (task===load) {
            if (shown) snapshot(base,false,all);
            post({type:"inventoryError",text:error.message});
          }
        }
        return;
      }
      if (message.type==="cancel") {pending.get(message.ticket)?.cancel();return;}
      const part=parts.get(message.id);
      if (message.type==="copyKit" || message.type==="draftKit") {
        const selected=[...saved].map(id=>parts.get(id)).filter(Boolean);
        if (selected.length) {
          if (message.type==="draftKit") {
            const doc=await vscode.workspace.openTextDocument({language:"seapower-ini",content:kitSections(selected,true)+"\n"});
            await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.Beside,preview:false});return;
          }
          await vscode.env.clipboard.writeText(kitSections(selected));
          post({type:"notice",text:"Copied "+selected.length+" mesh section"+(selected.length===1 ? "" : "s")});
        }
        return;
      }
      if (message.type==="forgetMissing") {
        for (const id of saved) if (!parts.has(id)) saved.delete(id);
        post({type:"saved",ids:[...saved]});
        await context.workspaceState.update(savedKey,[...saved]);
        await syncPalette(context,saved,parts);return;
      }
      if (message.type==="pinAssembly") {
        const id="assembly:"+message.id;
        let item;
        if (message.value===true) {
          const group=part && meshAssembly(part),members=group && assemblyMembers(part,parts);
          if (!members?.length || members[0].part.id!==part.id || members.length!==group.members.length) {
            post({type:"notice",text:"Wait for all assembly members to load or refresh the library."});return;
          }
          item=assemblyHit(part,group.name,members.length);
        }
        post({type:"pins",pins:await pinAssembly(context,id,item)});
        return;
      }
      if (!part) {
        if (message.type==="asset") post({type:"asset",ticket:message.ticket,data:{error:"This part left the library."}});
        return;
      }
      if (message.type==="save") {
        if (message.value===true) saved.add(part.id);else saved.delete(part.id);
        const ids=[...saved];
        post({type:"saved",ids});
        await context.workspaceState.update(savedKey,ids);
        await syncPalette(context,saved,parts);
        return;
      }
      if (message.type==="airfieldPreview" && part.airfield) {
        await vscode.commands.executeCommand("seapower-ini.previewEntity",vscode.Uri.parse(part.uri));return;
      }
      if (message.type==="source") {
        try {
          if (part.origin==="packed") return;
          const uri=vscode.Uri.parse(part.sourceUri ?? part.uri);
          if (part.origin==="loose") {await vscode.commands.executeCommand("vscode.open",uri,vscode.ViewColumn.Beside);return;}
          const doc=await vscode.workspace.openTextDocument(uri);
          const header="["+part.section.toLowerCase()+"]";
          let line=part.line;
          if (line>=doc.lineCount || !doc.lineAt(line).text.trim().toLowerCase().startsWith(header))
            line=doc.getText().split(/\r?\n/).findIndex(text=>text.trim().toLowerCase().startsWith(header));
          await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.Beside,preview:true,
            selection:line>=0 ? new vscode.Range(line,0,line,doc.lineAt(line).text.length) : undefined});
        } catch (error) {post({type:"notice",text:"Could not open donor: "+error.message});}
        return;
      }
      if (message.type==="copyAssembly") {
        try {
          const data=await request<KitAsset>("seapower/kitAsset",{id:part.id,kind:"assemblyIni"},load.token);
          if (!data.ini) {post({type:"notice",text:data.error || "Assembly INI unavailable."});return;}
          await vscode.env.clipboard.writeText(data.ini);
          post({type:"notice",text:"Copied all subassembly sections"});
        } catch(error) {post({type:"notice",text:"Could not copy subassembly: "+error.message});}
        return;
      }
      if (message.type==="copy") {
        await vscode.env.clipboard.writeText(message.nameOnly ? part.mesh : kitSections([part]));
        post({type:"notice",text:message.nameOnly ? "Copied mesh name" : "Copied mesh section"});return;
      }
      if (message.type!=="asset" || !["appearance","geometry","assemblyBounds","subassembly","subassemblyGeometryThumbnail","subassemblyThumbnail","thumbnail","texturedThumbnail","texture","hull","members","hullMembers"].includes(message.kind) ||
          !Number.isSafeInteger(message.ticket) || pending.has(message.ticket)) return;
      const task=new vscode.CancellationTokenSource();
      pending.set(message.ticket,task);
      try {
        const grouped=message.kind==="members" || message.kind==="hullMembers";
        const data=message.kind==="appearance" ? await request<KitAsset>("seapower/kitAppearance",{id:part.id,appearance:message.appearance},task.token) : grouped ? {members:await request<KitMember[]>("seapower/kitMembers",{id:part.id,hull:message.kind==="hullMembers"},task.token)} : message.kind==="hull" ? {scene:await request<EntityScene>("seapower/kitHull",{id:part.id},task.token)} :
          await request<KitAsset>("seapower/kitAsset",{id:part.id,kind:message.kind,panel:progressId,ticket:message.ticket,appearanceTexture:message.appearanceTexture,opaque:message.opaque},task.token);
        if (!task.token.isCancellationRequested) {
          if ("members" in data) for (const child of data.members) parts.set(child.part.id,child.part);
          if (data && "cardBlur" in data && data.cardBlur) {
            const id=(message.kind.startsWith("subassembly")?"assembly:":"")+part.id;
            cache.remember(id,data.cardBlur,!/^(texturedThumbnail|subassemblyThumbnail)$/.test(message.kind));
          }
          post({type:"asset",ticket:message.ticket,data});
        }
      } catch(error) {if (!task.token.isCancellationRequested) post({type:"asset",ticket:message.ticket,data:{error:error.message}});}
      finally {pending.delete(message.ticket);task.dispose();}
    });
    current.onDidDispose(()=>{
      void cache?.flush();
      panel=undefined;load?.cancel();load?.dispose();changes.dispose();indexing.dispose();updates.dispose();events.dispose();
      for (const task of pending.values()) task.cancel();
    });
    const nonce=randomBytes(16).toString("hex");
    const asset=(name:string)=>web.asWebviewUri(vscode.Uri.joinPath(dist,name));
    web.html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; font-src ${web.cspSource}; style-src ${web.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="${asset("codicon.css")}"><link rel="stylesheet" href="${asset("kitbash-viewer.css")}"></head>
    <body><main id="app" aria-label="Kitbash mesh browser"></main><div id="notice" role="status" aria-live="polite"></div>
    <script nonce="${nonce}" src="${asset("kitbash-viewer.js")}"></script></body></html>`;
  });
  const similar=vscode.commands.registerCommand("seapower-ini.findSimilarMesh",args=>{
    if (typeof args?.kitbashSimilarId==="string") void panel?.webview.postMessage({type:"similar",id:args.kitbashSimilarId});
  });
  context.subscriptions.push(kitChanged,command,similar,{dispose:()=>panel?.dispose()});
}
