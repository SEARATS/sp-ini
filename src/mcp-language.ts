import {watch,type FSWatcher} from "node:fs";
import {contentChange} from "./content-files";
import {fork} from "node:child_process";
import {realpath,stat,readFile} from "node:fs/promises";
import * as path from "node:path";
import {pathToFileURL} from "node:url";
import {createMessageConnection,IPCMessageReader,IPCMessageWriter,CancellationTokenSource} from "vscode-languageserver/node";
import {TextDocument} from "vscode-languageserver-textdocument";
import type {KitPart} from "./kitbash-library";

const maxBytes=4*1024*1024;
async function document(root:string,file:string) {
  if (!/\.ini$/i.test(file) || path.isAbsolute(file) || /[:\0]/.test(file) || file.split(/[\\/]/).includes(".."))
    throw Error("Use a workspace-relative INI path.");
  const full=await realpath(path.resolve(root,file));
  const relative=path.relative(root,full);
  if (relative===".." || relative.startsWith(".."+path.sep) || path.isAbsolute(relative) || !/\.ini$/i.test(full))
    throw Error("The INI must resolve inside this workspace.");
  const info=await stat(full);
  if (!info.isFile() || info.size>maxBytes) throw Error("Expected an INI file up to 4 MiB.");
  return TextDocument.create(pathToFileURL(full).href,"seapower-ini",1,(await readFile(full,"utf8")).replace(/^\uFEFF/,""));
}

export function languageSession(root:string) {
  const child=fork(path.join(__dirname,"server.js"),["--node-ipc"],{
    stdio:["ignore","ignore","inherit","ipc"],execArgv:[],cwd:root
  });
  const rpc=createMessageConnection(new IPCMessageReader(child),new IPCMessageWriter(child));
  rpc.onClose(()=>rpc.dispose());
  rpc.listen();
  const uri=pathToFileURL(root).href;
  const options={imports:{onlyProject:true},imagePreviews:false,pullDiagnostics:true,search:{mirror:false}};
  const ready=rpc.sendRequest("initialize",{
    processId:process.pid,rootUri:uri,workspaceFolders:[{uri,name:path.basename(root)}],
    capabilities:{},initializationOptions:options
  }).then(async()=>{
    await rpc.sendNotification("initialized",{});
    await rpc.sendRequest("seapower/indexReady");
  });
  void ready.catch(()=>{}); // Calls below await the original promise, including any startup error.
  // Opening buffers affects reference resolution. Serialize the whole open/request/close transaction.
  let tail=Promise.resolve();
  let library:KitPart[],generation=1,dirty=false,watcher:FSWatcher;
  // Pin pagination to the current list. Rebuild lazily at the next search,
  // without making callers rescan for every document or every page.
  try {
    watcher=watch(root,{recursive:true,persistent:false},(kind,file)=>{
      if (!file || contentChange(file,kind==="rename"?"create":"change")) dirty=true;
    });
    watcher.on("error",()=>{dirty=true;watcher.close();});
  } catch { /* refresh_index remains available on unsupported filesystems. */ }
  let scan:{summary:string;issues:unknown[]};
  async function query(method:string,args:Record<string,any>,signal:AbortSignal) {
    signal.throwIfAborted();
    const cancel=new CancellationTokenSource();
    const abort=()=>cancel.cancel();
    signal.addEventListener("abort",abort,{once:true});
    const send=(name:string,params:object)=>rpc.sendRequest<any>(name,params,cancel.token);
    let textDocument:{uri:string};
    try {
      if (method==="seapower/analyze") {
        if (!args.offset || !scan) scan=await send(method,{vanilla:false});
        signal.throwIfAborted();
        return scan;
      }
      if (method==="seapower/rebuild" || (method==="seapower/kitLibrary" && dirty && !args.offset)) {
        dirty=false;
        try {
          const result=await send("seapower/rebuild",{options,folders:[{uri,name:path.basename(root)}]});
          scan=undefined;
          library=undefined;
          generation++;
          if (method==="seapower/rebuild") return result;
        } catch(error) {dirty=true;throw error;}
      }
      if (method==="workspace/symbol") return await send(method,{query:args.query});
      if (method==="seapower/kitLibrary") {
        const terms=args.query.toLowerCase().split(/\s+/);
        const parts:KitPart[]=library ?? await send(method,{locale:"en"});
        signal.throwIfAborted();
        library=parts;
        return parts.filter(p=>{
          const label=[p.mesh,p.donor,p.hullName,p.hullClass,p.material,p.section,p.family,...p.nations??[],...p.localizedNames??[],...p.systemLabels??[]].join(" ").toLowerCase();
          return terms.every(term=>label.includes(term));
        }).map(({mesh,section,donor,family,rel,line,root,folder,material,role,hullName,nations})=>
          ({mesh,section,donor,family,file:rel,line,root,folder,material,role,hullName,nations}));
      }
      const doc=await document(root,args.file);
      const position={line:args.line,character:args.character};
      if (args.line!==undefined) {
        const actual=doc.positionAt(doc.offsetAt(position));
        if (actual.line!==position.line || actual.character!==position.character) throw Error("Position outside this INI.");
      }
      const text=doc.getText();
      const range={start:{line:0,character:0},end:doc.positionAt(text.length)};
      signal.throwIfAborted();
      await rpc.sendNotification("textDocument/didOpen",{textDocument:{uri:doc.uri,languageId:doc.languageId,version:1,text}});
      textDocument={uri:doc.uri};
      const params={textDocument};
      if (method==="textDocument/codeAction") {
        const diagnostics=await send("seapower/iniDiagnostics",params);
        const actions=await send(method,{textDocument,context:{diagnostics,only:["quickfix"]},range});
        return actions.map(({title,kind,edit})=>({title,kind,edit}));
      }
      if (method==="textDocument/selectionRange") return await send(method,{textDocument,positions:[position]});
      if (method==="textDocument/rename") return await send(method,{textDocument,position,newName:args.newName});
      if (method==="textDocument/references") return await send(method,{textDocument,position,context:{includeDeclaration:true}});
      if (method==="textDocument/inlayHint") return await send(method,{textDocument,range});
      if (method==="textDocument/formatting") return await send(method,{textDocument,options:{insertSpaces:true,tabSize:2}});
      const result=await send(method,args.line===undefined ? params : {textDocument,position});
      if (method==="textDocument/completion") return (result?.items ?? result ?? []).map(({label,kind,detail,insertText,textEdit})=>({label,kind,detail,insertText,textEdit}));
      if (method==="textDocument/codeLens") return result.map(({range,command})=>({range,title:command?.title}));
      return result;
    } finally {
      signal.removeEventListener("abort",abort);
      cancel.dispose();
      if (textDocument) await rpc.sendNotification("textDocument/didClose",{textDocument});
    }
  }
  return {
    call(method:string,args:Record<string,any>,signal:AbortSignal) {
      const job=tail.then(()=>ready).then(()=>query(method,args,signal));
      tail=job.then(()=>{},()=>{});
      return job;
    },
    get generation(){return generation;},
    close(){watcher?.close();rpc.dispose();if (!child.killed) child.kill();}
  };
}
