import {randomBytes} from "node:crypto";
import * as vscode from "vscode";
import type {PreviewRequest} from "./entity-selection";
import type {AircraftMatch} from "./aircraft-loadouts";
import type {unitCard} from "./unit-card";

type ResolvedCard=Exclude<Awaited<ReturnType<typeof unitCard>>,{error:string}>;
type CardSelection=Pick<PreviewRequest,"entity"|"appearance">;
type RequestCard=(request:PreviewRequest,token:vscode.CancellationToken)=>Promise<Awaited<ReturnType<typeof unitCard>>>;
export function registerUnitCard(context:vscode.ExtensionContext, request:RequestCard, indexed:vscode.Event<void>,
    findAircraft:(id:string,token:vscode.CancellationToken)=>Promise<AircraftMatch[]>) {
  const view="seapower-ini.card", dist=vscode.Uri.joinPath(context.extensionUri,"dist");
  const cards=new Map<string,{panel:vscode.WebviewPanel;show:(doc:vscode.TextDocument,selection?:CardSelection)=>void}>();
  const open=vscode.commands.registerCommand("seapower-ini.previewUnitCard",async (resource?:vscode.Uri,selection?:CardSelection)=>{
      const input=vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      const uri=resource ?? (input instanceof vscode.TabInputCustom ? input.uri : vscode.window.activeTextEditor?.document.uri);
      if (!uri || !/\.ini$/i.test(uri.path)) return;
      const document=await vscode.workspace.openTextDocument(uri);
      const key=uri.toString();
      const existing=cards.get(key);
      if (existing) return existing.show(document,selection);
      const title="Unit Card · "+uri.path.split("/").pop();
      const panel=vscode.window.createWebviewPanel(view,title,input ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active,
        {enableScripts:true,localResourceRoots:[dist],retainContextWhenHidden:true});
      const web=panel.webview;
      let entity=selection?.entity,appearance=selection?.appearance,ready=false,timer:NodeJS.Timeout,pending:vscode.CancellationTokenSource;
      let current=document, topics:ResolvedCard["topics"]={}, revision=0;
      const history:{doc:vscode.TextDocument;entity:string;appearance:string;tab:string}[]=[];
      let restoreTab:string,checkingAircraft=false;
      cards.set(key,{panel,show(doc,next) {
        panel.reveal();
        if (!next && current===doc) return;
        history.length=0;
        current=doc; entity=next?.entity; appearance=next?.appearance;
        restoreTab="overview"; ++revision;
        void update();
      }});
      function cancel() {clearTimeout(timer);pending?.cancel();pending?.dispose();pending=undefined;}
      async function update() {
        cancel();
        if (!ready) return;
        const token=(pending=new vscode.CancellationTokenSource()).token;
        try {
          const card=await request({uri:current.uri.toString(),text:current.getText(),entity,appearance,card:true,locale:vscode.env.language},token);
          if (token.isCancellationRequested) return;
          entity=card.entity; appearance=card.appearance;
          topics="error" in card ? {} : card.topics;
          const tab=restoreTab; restoreTab=undefined;
          await web.postMessage({card,revision:++revision,canBack:history.length>0,tab});
        } catch (error) {
          if (!token.isCancellationRequested) await web.postMessage({error:error.message});
        }
      }
      const messages=web.onDidReceiveMessage(async message=>{
        if (message.type==="copyId") {
          if (message.revision!==revision || !Object.hasOwn(topics,message.topic)) return;
          const id=topics[message.topic].id;
          try {
            await vscode.env.clipboard.writeText(id);
            vscode.window.setStatusBarMessage("Copied "+id,1800);
          } catch {void vscode.window.showWarningMessage("Could not copy the ID. Select it on the card and copy manually.");}
          return;
        }
        if (message.type==="compatibility") {
          if (message.revision!==revision || !Object.hasOwn(topics,message.topic)) return;
          const topic=topics[message.topic],token=pending?.token;
          if (!topic.analysis || !token || token.isCancellationRequested) return;
          checkingAircraft=true;
          const reply=(result:{matches?:AircraftMatch[];error?:string})=>{
            if (!token.isCancellationRequested && revision===message.revision)
              void web.postMessage({type:"compatibility",topic:message.topic,revision,...result});
          };
          try {reply({matches:await findAircraft(topic.id,token)});}
          catch(error) {reply({error:error.message});}
          return;
        }
        if (message.type==="definition") {
          if (message.revision!==revision || !Object.hasOwn(topics,message.topic) || !Number.isInteger(message.index)) return;
          const file=topics[message.topic].analysis?.files[message.index];
          if (!file) return;
          try {
            const target=await vscode.workspace.openTextDocument(vscode.Uri.parse(file.uri));
            if (message.revision!==revision) return;
            const viewColumn=vscode.window.visibleTextEditors.find(e=>e.document===target)?.viewColumn ||
              vscode.window.tabGroups.all.find(g=>g.viewColumn!==panel.viewColumn)?.viewColumn || vscode.ViewColumn.Beside;
            await vscode.window.showTextDocument(target,{viewColumn,preview:true});
          } catch(error) {void vscode.window.showWarningMessage("Could not open the definition. "+error.message);}
          return;
        }
        if (message.type==="source" || message.type==="aircraft") {
          if (message.revision!==revision || !Object.hasOwn(topics,message.topic)) return;
          const topic=topics[message.topic];
          if (!topic.source || (message.type==="aircraft" && topic.domain!=="aircraft")) return;
          try {
            const target=await vscode.workspace.openTextDocument(vscode.Uri.parse(topic.source.uri));
            if (message.revision!==revision) return;
            if (message.type==="source") {
              const expected="["+topic.source.header.toLowerCase()+"]";
              let line=topic.source.line;
              if (line>=target.lineCount || !target.lineAt(line).text.trimStart().toLowerCase().startsWith(expected))
                line=target.getText().split(/\r?\n/).findIndex(s=>s.trimStart().toLowerCase().startsWith(expected));
              if (line<0) return;
              const start=target.lineAt(line).firstNonWhitespaceCharacterIndex;
              const column=vscode.window.visibleTextEditors.find(e=>e.document===target)?.viewColumn ||
                vscode.window.tabGroups.all.find(g=>g.viewColumn!==panel.viewColumn)?.viewColumn || vscode.ViewColumn.Beside;
              await vscode.window.showTextDocument(target,{preview:true,viewColumn:column,selection:new vscode.Range(line,start,line,start+expected.length)});
            } else {
              history.push({doc:current,entity,appearance,tab:message.tab});
              current=target; entity=undefined; appearance=topic.appearance; restoreTab="overview"; ++revision; await update();
            }
          } catch(error) { void vscode.window.showWarningMessage("Could not open the unit reference: "+error.message); }
          return;
        }
        if (message.type==="back" && history.length) {
          const prior=history.pop();
          current=prior.doc; entity=prior.entity; appearance=prior.appearance; restoreTab=prior.tab; ++revision; await update(); return;
        }
        if (message.type!=="ready" && message.type!=="select") return;
        ready=true;
        if (message.type==="select") {
          entity=message.entity; appearance=message.appearance;
        }
        void update();
      });
      const edits=vscode.workspace.onDidChangeTextDocument(event=>{
        if (!event.contentChanges.length) return;
        const changed=event.document.uri.toString();
        if (current.uri.toString()===changed) current=event.document;
        else if (!(checkingAircraft && /\/aircraft\/[^/]+\.ini$/i.test(changed)) &&
          !Object.values(topics).some(t=>t.source?.uri===changed || t.analysis?.files.some(f=>f.uri===changed))) return;
        cancel(); timer=setTimeout(update,250);
      });
      const index=indexed(()=>void update());
      panel.onDidDispose(()=>{cards.delete(key);cancel();messages.dispose();edits.dispose();index.dispose();});
      const nonce=randomBytes(16).toString("base64");
      const script=web.asWebviewUri(vscode.Uri.joinPath(dist,"unit-card-viewer.js"));
      web.html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'">
      <meta name="viewport" content="width=device-width,initial-scale=1"><style nonce="${nonce}">
      *{box-sizing:border-box}[hidden]{display:none!important}
      body{margin:0;padding:8px;font:13px var(--vscode-font-family);color:var(--vscode-foreground)}
      main{max-width:880px;margin:auto}
      nav{display:flex;flex-wrap:wrap;gap:6px 16px;margin-bottom:8px}
      label{display:flex;align-items:center;gap:6px;min-width:0}
      select{min-width:0;max-width:100%;background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground);border:1px solid var(--vscode-dropdown-border);padding:3px}
      article{container-type:inline-size;background:#232528;color:#b8bec4;border:1px solid #191a1c;font:14px/1.3 "Segoe UI",sans-serif}
      header{background:#1c1d20;padding:2px 5px;border-bottom:1px solid #131416;font-size:13px}
      .identity{display:grid;grid-template-columns:auto minmax(0,380px) minmax(110px,1fr);align-items:center;gap:8px;padding:6px 8px;background:#232528}
      .identity>div:first-child{align-self:start;margin-top:2px}
      #flag{width:32px;height:21px;object-fit:contain}#nation{font-size:12px;overflow-wrap:anywhere}
      h1{margin:0;color:#e2e5e8;font-size:18px;line-height:1.25;font-weight:500}#classification{margin-top:2px}
      #service{display:inline-block;background:#303337;padding:2px 6px;margin-top:6px}
      figure{margin:0}#profile{display:block;width:100%;height:112px;object-fit:contain}#missing{font-size:12px}
      dl,dd{margin:0}#facts{display:flex;flex-wrap:wrap;gap:4px;padding:8px 8px 4px}
      #facts>div{min-width:100px;background:#232528;padding:4px 8px}#facts dt{font-size:12px}#facts dd{color:#e2e5e8}
      article{background:#2b2d30}
      [role=tablist]{display:flex;flex-wrap:wrap;gap:2px;margin:4px 8px 0;border-bottom:0}
      [role=tab]{font:inherit;color:inherit;background:#232528;border:0;padding:7px 10px;cursor:pointer}
      [role=tab][aria-selected=true]{color:#e2e5e8;background:#2b2d30;box-shadow:inset 0 2px #ba4a41}
      [role=tabpanel]{padding:10px}h2{font-size:15px;font-weight:500;color:#d6d9dc;margin:0 0 6px}
      [role=tabpanel] dl>div{display:flex;align-items:baseline;gap:8px;padding:5px 8px;margin:0 0 2px;background:#232528}
      [role=tabpanel] dd{display:flex;flex-wrap:wrap;gap:2px 10px;min-width:0;overflow-wrap:anywhere}
      #mount-list{margin-top:12px}#description{margin:10px 0 0;white-space:pre-line}
      #entry h2{margin:0 0 6px;font-size:18px;overflow-wrap:anywhere}
      .entry-identifier{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;color:#b8bec4}
      #entry-id{font-family:var(--vscode-editor-font-family);padding:3px 6px;background:#1c1d20;color:#e2e5e8;user-select:all;overflow-wrap:anywhere}
      #entry-source{overflow-wrap:anywhere}
      .entry-link,.back{appearance:none;font:inherit;text-align:left;background:none;border:0;padding:0;color:var(--vscode-textLink-foreground);cursor:pointer}
      .entry-link{color:#bbd6ea}.entry-link:hover,.entry-link:focus-visible,.back:hover{text-decoration:underline}
      #entry details{margin-top:14px;border-top:1px solid #53565b;padding-top:10px}
      #entry summary{font-weight:600;cursor:pointer}
      #entry ul{list-style:none;margin:8px 0;padding:0}
      #entry li{margin:6px 0;overflow-wrap:anywhere}
      #entry li button{display:block;max-width:100%;overflow-wrap:anywhere}
      #entry li span{display:block;color:#c0c5cc;font-size:12px}
      .back{margin:6px 8px}#entry{background:#2b2d30;padding:10px}#entry p{white-space:pre-line}#entry-facts>div{display:flex;gap:12px;margin:6px 0}#entry-source{margin-top:10px}
      #reach{margin-bottom:14px}#reach small{margin-left:6px;color:#afb3b7;font-size:11px;font-weight:400}.reach-row{display:grid;grid-template-columns:minmax(84px,130px) minmax(50px,280px) auto;align-items:center;gap:8px;margin:4px 0}
      progress{appearance:none;width:100%;height:10px;border:0;background:#1f2022}
      progress::-webkit-progress-bar{background:#1f2022}progress::-webkit-progress-value{background:#bd4b42}
      .sensor progress::-webkit-progress-value{background:#287fc4}
      @container(max-width:420px){.identity{grid-template-columns:auto minmax(0,1fr)}figure{grid-column:1/-1;grid-row:2}.names{grid-column:2;grid-row:1}}
      @media(forced-colors:active){[role=tab][aria-selected=true]{border-top:2px solid Highlight}}
      </style></head><body><main><nav hidden><label>Unit<select id="entity"></select></label><label><span id="appearance-label"></span><select id="appearance"></select></label></nav>
      <button class="back" id="back-unit" hidden>Back to unit</button><section id="entry" hidden><button class="back" id="back-entry">Back</button><h2 id="entry-title"></h2><div class="entry-identifier">
        <span id="entry-kind"></span><code id="entry-id"></code><button class="entry-link" id="copy-id">Copy ID</button>
      </div><p id="entry-description"></p><dl id="entry-facts"></dl><button class="entry-link" id="entry-source">Open source INI</button>
        <details id="definition" hidden><summary>Definition analysis</summary>
          <p id="definition-counts"></p><ul id="definition-files"></ul>
        </details>
        <details id="compatibility" hidden><summary>Aircraft and loadouts</summary>
          <p id="compatibility-note" aria-live="polite"></p><ul id="compatibility-list"></ul>
        </details>
      </section><p role="status">Loading unit card…</p><article hidden aria-label="Unit Reference"><header>Unit Reference</header>
      <div class="identity"><div><img id="flag" alt=""><span id="nation" hidden></span></div>
      <figure><img id="profile" alt=""><div id="missing">No profile artwork found.</div></figure>
      <div class="names"><h1></h1><div id="classification"></div><span id="service" hidden></span></div></div><dl id="facts"></dl>
      <div role="tablist" aria-label="Unit details">${[["overview","Overview"],["armament","Armament"],["sensors","Sensors &amp; EW"],["air-wing","Air Wing"]].map(([id,label])=>
        `<button id="tab-${id}" role="tab" aria-controls="${id}">${label}</button>`).join("")}</div>
      <div id="groups"><section id="overview" role="tabpanel" aria-labelledby="tab-overview"><div id="reach" hidden><h2>Reach <small title="Largest configured range among the installed systems. Conditions in the game can reduce it.">INI estimate</small></h2><div id="reach-bars" aria-label="Estimated reach from configured game ranges"></div></div><h2>Armament</h2><dl></dl><p id="description"></p></section>
      <section id="armament" role="tabpanel" aria-labelledby="tab-armament" hidden><h2>Armament</h2><dl></dl><div id="mount-list"><h2>Mounts</h2><dl></dl></div></section>
      ${["sensors","air-wing"].map(id=>`<section id="${id}" role="tabpanel" aria-labelledby="tab-${id}" hidden><dl></dl></section>`).join("")}</div>
      </article></main>
      <script nonce="${nonce}" src="${script}"></script></body></html>`;
  });
  return vscode.Disposable.from(open,new vscode.Disposable(()=>{for (const {panel} of cards.values()) panel.dispose();}));
}
