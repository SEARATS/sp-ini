import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {meshSidecar} from "../src/mesh-sidecar";

test("an open export panel rejects stale plans and recovers after model and sidecar changes",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"sp-panel-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=(fsPath:string)=>({fsPath,path:fsPath,scheme:"file",toString:()=>pathToFileURL(fsPath).href});
  const model=file(join(dir,"sample.obj")), tags=file(meshSidecar(model.fsPath));
  const writeModel=(name:string)=>writeFile(model.fsPath,"o "+name+"\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n");
  await writeModel("First");
  const events={change:[],create:[],delete:[]}, messages=[], copies=[];
  let receive,dispose;
  const noop=()=>({dispose(){}});
  const webview={postMessage:m=>messages.push(m),onDidReceiveMessage:f=>receive=f,asWebviewUri:String};
  const mock={
    Uri:{file,joinPath:(base,...parts)=>file(join(base.fsPath,...parts))},RelativePattern:class {},
    ViewColumn:{Active:1},ProgressLocation:{Notification:1},Disposable:{from:(...items)=>({dispose:()=>items.forEach(i=>i.dispose())})},
    env:{clipboard:{writeText:text=>copies.push(text)}},
    window:{withProgress:(_,fn)=>fn({},{onCancellationRequested:noop}),showInformationMessage:noop,
      createWebviewPanel:()=>({webview,onDidDispose:f=>dispose=f})},
    workspace:{asRelativePath:uri=>uri.fsPath,fs:{readFile:uri=>readFile(uri.fsPath)},textDocuments:[],getConfiguration:()=>({get:()=>undefined}),
      onDidChangeTextDocument:noop,onDidChangeConfiguration:noop,
      createFileSystemWatcher:()=>({...noop(),onDidChange:f=>events.change.push(f),onDidCreate:f=>events.create.push(f),onDidDelete:f=>events.delete.push(f)})}
  };
  // Redirect only the host API. Exercise the real watchers, parser and plan builder.
  const hooks=registerHooks({resolve(specifier,context,next){
    return specifier==="vscode" ? {shortCircuit:true,url:pathToFileURL(join(dir,"host.cjs")).href} : next(specifier,context);
  }});
  Object.assign(globalThis,{mockExportHost:mock});
  t.after(()=>{hooks.deregister();Reflect.deleteProperty(globalThis,"mockExportHost");});
  await writeFile(join(dir,"host.cjs"),"module.exports=globalThis.mockExportHost");
  const {openExportPanel}=require("../src/export-panel");
  await openExportPanel({extensionUri:file(dir),workspaceState:{get:()=>false}},model,noop);
  t.after(()=>dispose());
  await receive({type:"ready"});
  const first=messages.at(-1);
  assert.match(first.preview,/First/);
  await writeFile(tags.fsPath,"smartRenames: [");
  events.change.forEach(f=>f(tags));
  assert.equal(messages.at(-1).type,"stale");
  await receive({type:"copy",generation:first.generation});
  assert.equal(copies.length,0);
  await writeModel("Second");
  events.delete.forEach(f=>f(model));
  events.create.forEach(f=>f(model));
  const start=Date.now();
  while (!messages.at(-1).error?.includes("mesh settings") && Date.now()-start<3000)
    await new Promise(resolve=>setTimeout(resolve,20));
  assert.match(messages.at(-1).error,/mesh settings/);
  await writeFile(tags.fsPath,"smartRenames: false");
  events.change.forEach(f=>f(tags));
  assert.ok(messages.some(m=>m.type==="reloaded"));
  const current=messages.at(-1);
  assert.match(current.preview,/Second/);
  assert.doesNotMatch(current.preview,/First/);
  await receive({type:"copy",generation:current.generation});
  assert.deepEqual(copies,[current.preview]);
  const modelRow=messages.findLast(m=>m.type==="reloaded").rows.find(r=>r.name==="Second");
  await receive({type:"selection",categories:["Mesh"],roles:[[modelRow.path,"Mesh"]],request:1,
    flightControls:[{surface:"Elevator",path:modelRow.path,min:-20,max:20}]});
  const aircraft=messages.at(-1);
  assert.equal(aircraft.error,"");
  assert.match(aircraft.preview,/Elevator1_Model=Second/);
  await receive({type:"copy",generation:aircraft.generation});
  assert.equal(copies.at(-1),aircraft.preview);
});
