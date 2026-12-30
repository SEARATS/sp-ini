import * as vscode from "vscode";
import type { Materials } from "./materials";

type Preview = Awaited<ReturnType<Materials["preview"]>>;
const html = (s: string) => s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function content(preview:Preview) {
  const figure=(label:string,path:string,image?:string,status="",index=0,channels?:Preview["maps"][number]["channels"])=>{
    const images=image?[{name:"Preview",image,range:""},...(channels??[]).map(c=>({
      name:c.name,image:c.image,range:c.max===c.min?"Constant "+c.min:c.min+"–"+c.max
    }))]:[];
    const options=channels?'<div class="modes" role="group" aria-label="'+html(label)+' channels">'+images.map((m,i)=>
      '<label title="'+m.name+'"><input type="radio" name="map'+index+'" value="'+i+'" '+(i?"":"checked")+' aria-label="'+m.name+'"><span>'+
      (i?m.name[0]:m.name)+'</span></label>').join("")+'</div>':"";
    const tiles=images.map((m,i)=>'<div class="tile tile'+i+'"><div class="art"><img alt="'+html(label)+" · "+m.name+
      '" src="'+html(m.image)+'"></div>'+(i?'<small>'+m.name+" · "+m.range+'</small>':"")+'</div>').join("");
    return '<figure><figcaption><strong>'+html(label)+'</strong><small>'+html(path)+'</small></figcaption>'+options+
      (tiles||'<p>'+html(status)+'</p>')+'</figure>';
  };
  const figures=preview.maps.map((m,i)=>figure(m.slot,m.path,m.image,m.status,i,m.channels));
  if(preview.lit)figures.unshift(figure("Lit material","Approximate shading",preview.lit));
  const properties=preview.properties.map(p=>"<tr><td>"+html(p.name)+"</td><td>"+html(p.value)+"</td></tr>").join("");
  const issues=preview.issues.map(message=>"<li>"+html(message)+"</li>").join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
    <style>
      body{font:var(--vscode-font-size,13px)/1.45 var(--vscode-font-family,sans-serif);color:var(--vscode-foreground);padding:0 14px}
      main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,246px),1fr));gap:18px 14px}
      h2,figure,td{overflow-wrap:anywhere}h2{font-size:16px;margin:16px 0 8px}
      figure{margin:0;min-width:0;border-top:1px solid var(--vscode-panel-border);padding-top:10px}
      figcaption small,.tile small{display:block;margin-top:3px}
      small,p{color:var(--vscode-descriptionForeground);font-size:12px}
      .modes{display:flex;gap:3px;margin:9px 0}
      label{position:relative;cursor:pointer}input{position:absolute;opacity:0;width:100%;height:100%;margin:0;cursor:pointer}
      label span{display:block;padding:3px 8px;border-radius:3px;background:var(--vscode-input-background)}
      input:checked+span{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
      input:focus-visible+span{outline:1px solid var(--vscode-focusBorder);outline-offset:1px}
      .art{background:repeating-conic-gradient(#737373 0 25%,#999 0 50%) 0/16px 16px;max-width:380px}
      img{display:block;width:100%;height:auto}figcaption+.tile{margin-top:9px}
      @media(min-width:580px){main:has(.modes) figcaption+.tile{margin-top:calc(24px + 1.45em)}}
      .tile{display:none}.tile0{display:block}
      ${[1,2,3,4].map(i=>"figure:has(input[value='"+i+"']:checked) .tile0{display:none}figure:has(input[value='"+i+"']:checked) .tile"+i+"{display:block}").join("")}
      figure .tile small{line-height:1.4}details{margin-top:16px}summary{cursor:pointer}td{padding:4px 12px 4px 0}
    </style></head><body><h2>${html(preview.name)}</h2>
    ${preview.maps.some(m=>m.channels)?"<p>R, G, B and A show individual channels before tinting. Ranges use the sampled preview pixels.</p>":""}
    ${issues?'<ul aria-label="Material problems">'+issues+'</ul>':""}
    <main>${figures.join("")||html(preview.note||"No texture or color properties to preview.")}</main>
    ${properties?"<details><summary>Properties</summary><table>"+properties+"</table></details>":""}
    </body></html>`;
}

export function showMaterialPreview(document:vscode.TextDocument,panel:vscode.WebviewPanel,indexed:vscode.Event<void>,
  request:(params:{uri:string;text:string},token:vscode.CancellationToken)=>Promise<Preview>) {
  panel.webview.options={enableScripts:false,localResourceRoots:[]};
  let pending:vscode.CancellationTokenSource, timer:NodeJS.Timeout;
  function cancel() {
    clearTimeout(timer);
    pending?.cancel();
    pending?.dispose();
    pending=undefined;
  }
  async function refresh() {
    cancel();
    const token=(pending=new vscode.CancellationTokenSource()).token;
    try {
      const preview=await request({uri:document.uri.toString(),text:document.getText()},token);
      if (!token.isCancellationRequested) panel.webview.html=content(preview);
    } catch (error) {
      if (!token.isCancellationRequested) panel.webview.html=html(String(error));
    }
  }
  const edits=vscode.workspace.onDidChangeTextDocument(event=>{
    if (event.document!==document || !event.contentChanges.length) return;
    cancel();
    timer=setTimeout(refresh,180);
  });
  const index=indexed(refresh);
  panel.onDidDispose(()=>{cancel(); edits.dispose(); index.dispose();});
  void refresh();
}
