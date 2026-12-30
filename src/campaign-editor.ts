import * as vscode from "vscode";
import type {Range} from "vscode-languageserver/node";
import {randomUUID} from "node:crypto";
import {basename,isAbsolute,relative,sep} from "node:path";
import {realpath} from "node:fs/promises";
import {eventPreviews,type CampaignRequest,type CampaignResponse,type EventLink} from "./campaign-events";
import {parse} from "./ini";
import {configGroupsFor} from "./campaign-config";
import {waveConfig} from "./campaign-waves";
import {waveEditor} from "./wave-editor";
import {handleCommander} from "./commander-editor";
import {handleOob} from "./oob-editor";
import type {UnitInfo} from "./scenario-details";
import {selectUnit,unitEdits,rosterEdit,persistenceTargets,persistenceEdits,type Fleet,type UnitAction} from "./campaign-units";
import {variableUses,variableLinks,variableReport,pageVariables,variableChanges,type VariableAction,type VariableScan,type VariableFile} from "./campaign-variables";
import {newStoryPath} from "./story-path";
import {parentPage,type ParentPage,type StoryLibrary} from "./story-parent";
import {storyArt} from "./event-templates";
import {storyPage} from "./story-page";
import {campaignLanguage} from "./campaign-fields";
import {graphData,graphEdit,type GraphAction} from "./campaign-graph";
import {referenceLocked} from "./reference-access";
import {revealSourceDefinition} from "./source-navigation";

const view="seapower-ini.campaign";
export async function campaignReadOnly(document:vscode.TextDocument) {
  const uri=document.uri,files=vscode.workspace.getConfiguration("files",uri);
  const matches=(key:string)=>Object.entries(files.get<Record<string,boolean>>(key,{}))
    .some(([pattern,on])=>on && vscode.languages.match({pattern},document)>0);
  if (referenceLocked(uri) || vscode.workspace.fs.isWritableFileSystem(uri.scheme)===false ||
    (matches("readonlyInclude") && !matches("readonlyExclude"))) return true;
  return vscode.workspace.fs.stat(uri).then(stat=>!!(stat.permissions & vscode.FilePermission.Readonly),()=>true);
}

async function readPage(path:string) {
  const uri=vscode.Uri.parse(path);
  const text=vscode.workspace.textDocuments.find(d=>d.uri.toString()===uri.toString())?.getText();
  if((text?.length??(await vscode.workspace.fs.stat(uri)).size)>1024*1024)throw Error("Page too large");
  return text??Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("utf8");
}


async function checkCampaignFile(document:vscode.TextDocument,uri:vscode.Uri) {
  const root=vscode.workspace.getWorkspaceFolder(document.uri)?.uri??vscode.Uri.joinPath(document.uri,"..");
  const rel=uri.scheme==="file"?relative(await realpath(root.fsPath),await realpath(uri.fsPath)):"..";
  if(isAbsolute(rel)||rel===".."||rel.startsWith(".."+sep))
    throw Error(uri.fsPath+" is outside this workspace. Create a local override first.");
}

async function editUnit(document:vscode.TextDocument,fleet:Fleet,scan:VariableScan,action:UnitAction,current:()=>boolean) {
  if(await campaignReadOnly(document)||graphData(parse(document.getText())).notice)throw Error("This campaign is read-only.");
  if(action.mode!=="roster"&&action.createLoss&&scan.locations.some(r=>r.name.toLowerCase()===action.loss?.toLowerCase()))
    throw Error("This variable is already in use. Choose a new name.");
  const docs=new Map<string,vscode.TextDocument>();
  async function open(file:string,writable=true) {
    const ref=scan.sources.find(s=>s.file===file);
    if(!ref)throw Error("Cannot locate "+file+" in the campaign.");
    const uri=vscode.Uri.parse(ref.uri);
    await checkCampaignFile(document,uri);
    const doc=await vscode.workspace.openTextDocument(uri);
    if([...docs.values()].includes(doc))throw Error("These entries use the same mission file.");
    if(writable&&await campaignReadOnly(doc))throw Error("Create an editable copy of "+file+" first.");
    docs.set(file,doc);
  }
  const changes=new Map<string,string>();
  let result={id:action.from,section:action.section};
  if(action.mode==="roster") {
    const {source}=selectUnit(fleet,action),roster=fleet.enemyRoster;
    if(!roster||roster.problem)throw Error(roster?.problem||"Configure Taskforce2RosterFile first.");
    await open(source.file,false);
    await open(roster.file);
    changes.set(roster.file,rosterEdit(fleet,action,docs.get(source.file).getText(),docs.get(roster.file).getText()));
  } else if(action.mode==="persist") {
    for(const {mission} of persistenceTargets(fleet,action))await open(mission.file);
    const texts=new Map([...docs].map(([file,doc])=>[file,doc.getText()]));
    for(const [file,text] of persistenceEdits(fleet,action,texts))changes.set(file,text);
  } else {
    const {source,target}=selectUnit(fleet,action);
    await open(source.file,source===target||!!action.createLoss);
    if(source!==target)await open(target.file);
    const next=unitEdits(fleet,action,docs.get(source.file).getText(),docs.get(target.file).getText());
    if(next.source)changes.set(source.file,next.source);
    changes.set(target.file,next.target);
    result={id:target.id,section:next.section};
  }
  if(!current())throw Error("Campaign changed. Reopen the unit to review it.");
  const edits=new vscode.WorkspaceEdit();
  for(const [file,text] of changes) {
    const doc=docs.get(file);
    if(text!==doc.getText())edits.replace(doc.uri,new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),text);
  }
  if(edits.size&&!await vscode.workspace.applyEdit(edits))throw Error("Could not apply the unit changes.");
  return result;
}

class StaleVariables extends Error {}

// Build one text-only workspace edit. Recheck the variable index, including
// files without hits, so a new dependency or collision can't be silently missed.
export async function applyVariableEdit(document:vscode.TextDocument,scan:VariableScan,action:VariableAction,current:()=>boolean) {
  const changes=variableChanges(scan,action);
  const changed=new Set(changes.map(c=>c.uri)),opened=new Map<string,vscode.TextDocument>();
  const versions=new Map<vscode.TextDocument,number>(),edit=new vscode.WorkspaceEdit();
  const stale=()=>{throw new StaleVariables("Campaign files changed. Reopen this edit to review the updated references.");};
  if(await campaignReadOnly(document))throw Error("The campaign is read-only.");
  for(const source of scan.sources) {
    const key=source.uri,uri=vscode.Uri.parse(key);
    if(!changed.has(key)||opened.has(key))continue;
    await checkCampaignFile(document,uri);
    const doc=await vscode.workspace.openTextDocument(uri);
    if(await campaignReadOnly(doc))throw Error(source.file+" is read-only. Create an editable local copy first.");
    opened.set(key,doc);versions.set(doc,doc.version);
  }
  const checked=new Set<string>();
  for(const source of scan.sources) {
    if(checked.has(source.uri)||(!changed.has(source.uri)&&action.kind==="default"&&!action.all))continue;
    if(!current())stale();
    checked.add(source.uri);
    const uri=vscode.Uri.parse(source.uri);
    const doc=opened.get(source.uri)??vscode.workspace.textDocuments.find(d=>d.uri.toString()===uri.toString());
    if(doc&&!versions.has(doc))versions.set(doc,doc.version);
    const text=doc?.getText()??Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("utf8").replace(/^\uFEFF/,"");
    const fresh:Pick<VariableFile,"uses"|"partial"|"insertion">=/\.x(?:a)?ml$/i.test(source.file)?{uses:pageVariables(text),partial:false}:
      variableUses(parse(text),source.uri===document.uri.toString());
    if(!!source.partial!==!!fresh.partial||JSON.stringify(source.uses)!==JSON.stringify(fresh.uses))stale();
    if(action.kind==="create"&&changed.has(source.uri)&&JSON.stringify(source.insertion)!==JSON.stringify(fresh.insertion))stale();
  }
  for(const {uri,position:{line,start,width},text,insert} of changes) {
    const doc=opened.get(uri),eol=doc.eol===vscode.EndOfLine.CRLF?"\r\n":"\n";
    edit.replace(doc.uri,new vscode.Range(line,start,line,start+width),insert?eol+"Default="+text:text.replaceAll("\n",eol));
  }
  if(!current()||[...versions].some(([doc,version])=>doc.isClosed||doc.version!==version))stale();
  if(!await vscode.workspace.applyEdit(edit))throw Error("VS Code could not apply the variable changes.");
}

type LoadPreviews=(params:CampaignRequest,token:vscode.CancellationToken)=>Promise<CampaignResponse>;
export function registerCampaignEditor(context:vscode.ExtensionContext,load:LoadPreviews,indexed:vscode.Event<void>,catalog:()=>Promise<{units:UnitInfo[]}>) {
  const dist=vscode.Uri.joinPath(context.extensionUri,"dist");
  const open=vscode.commands.registerCommand("seapower-ini.openCampaign",(resource?:vscode.Uri)=>{
    const uri=resource ?? vscode.window.activeTextEditor?.document.uri;
    if (uri && /\/campaign\.ini$/i.test(uri.path)) return vscode.commands.executeCommand("vscode.openWith",uri,view);
    void vscode.window.showInformationMessage("Open a campaign.ini file to view the campaign graph.");
  });
  const provider=vscode.window.registerCustomEditorProvider(view,{
    resolveCustomTextEditor(document,panel) {
      if (revealSourceDefinition(document,panel)) return;
      const {uri}=document,web=panel.webview;
      web.options={enableScripts:true,localResourceRoots:[dist]};
      const dir=vscode.Uri.joinPath(uri,".."),base="campaigns/"+basename(dir.path);
      const language=()=>campaignLanguage(vscode.workspace.getConfiguration("seapowerIni",uri).get<string>("campaignLanguage"));
      const preference="campaign.nodeDetails",groupsKey="campaign.variableGroups."+uri.toString();
      let busy=false,disposed=false;
      let links:ReturnType<typeof variableLinks>=[],events:EventLink[]=[];
      let local:VariableFile,revision=0,scan:VariableScan,fleet:Fleet;
      const sources:{uri:string;line:number;start:number;width:number}[]=[];
      function target(uri:string,range:Range,label="") {
        const {line,character:start}=range.start;
        const index=sources.push({uri,line,start,width:Math.max(0,range.end.character-start)})-1;
        return {index,line,file:basename(vscode.Uri.parse(uri).path),label};
      }
      let imageRoots="",artRevision=0;
      let library:StoryLibrary={pages:[],images:{}};
      let parent:ParentPage & {request:number},parentRequest:number;
      let stationery=new Map<string,string>();
      let request:vscode.CancellationTokenSource,timer:ReturnType<typeof setTimeout>;
      function linked(doc:vscode.TextDocument) {
        const name=basename(doc.uri.path).toLowerCase();
        return links.some(({file})=>basename(file.replaceAll("\\","/")).toLowerCase()===name);
      }
      function previews(delay=150) {
        clearTimeout(timer);
        scan=undefined;
        request?.cancel();
        if(disposed)return;
        timer=setTimeout(async()=>{
          const pending=request=new vscode.CancellationTokenSource();
          const version=document.version;
          try {
            const cancelled=()=>disposed||pending.token.isCancellationRequested||version!==document.version;
            const files=links.map(l=>l.file),pageFiles=files.filter(f=>/\.x(?:a)?ml$/i.test(f));
            // Missions edited in the background may still be plain INIs, outside LSP document sync.
            const dirtyInis=vscode.workspace.textDocuments
              .filter(d=>d.isDirty&&d.languageId!=="seapower-ini"&&/\.ini$/i.test(d.uri.path)&&(d===document||linked(d)))
              .map((d):[string,string]=>[d.uri.toString(),d.getText()]);
            const result:CampaignResponse=await load({uri:uri.toString(),files:files.filter(f=>/\.ini$/i.test(f)),events,pageFiles,dirtyInis},pending.token)
              .catch(()=>({missions:{},events:[],images:{}}));
            const roots=new Map<string,vscode.Uri>();
            const url=(path:string)=>{
              const image=vscode.Uri.parse(path),root=vscode.Uri.joinPath(image,"..");
              roots.set(root.toString(),root);
              return web.asWebviewUri(image).with({query:"v="+artRevision}).toString();
            };
            const texts=new Map<string,Promise<string>>();
            const read=(path:string)=>{
              if(!texts.has(path))texts.set(path,readPage(path));
              return texts.get(path);
            };
            const pages=await eventPreviews(result,read,url,cancelled);
            if(cancelled())return;
            stationery=new Map(result.stationery?.map(([path,uri])=>[path,url(uri)]));
            library=result.library??{pages:[],images:{}};
            for(const entries of Object.values(library.images))if(entries.length)url(entries[0][1]);
            const key=[...roots.keys()].sort().join("\n");
            if(imageRoots!==key) {
              web.options={enableScripts:true,localResourceRoots:[dist,...roots.values()]};
              imageRoots=key;
            }
            await web.postMessage({type:"previews",previews:result.missions,trace:result.trace,pages,stationery:[...stationery],version});
            if(cancelled()||!local)return;
            const next=await variableReport(local,links,result.variableFiles??[],result.pageUris??[],read,cancelled);
            if(cancelled())return;
            scan=next;
            if(context.extensionMode===vscode.ExtensionMode.Development)
              console.info("Campaign variables",new Set(scan.report.rows.map(row=>row.name)).size,"names,",scan.locations.length,"uses,",scan.report.missing.length,"unavailable files");
            sources.length=0;
            const problems=(result.problems??[]).map(({id,uri,issue})=>({
              id,message:issue.message,severity:issue.severity,code:issue.code,
              targets:[target(uri,issue.range),...(issue.relatedInformation??[]).map(({location,message})=>
                target(location.uri,location.range,message))]
            }));
            fleet=result.fleet;
            for(const mission of fleet?.missions??[]) {
              const file=scan.sources.find(s=>s.file===mission.file);
              if(file)for(const unit of [...mission.ships,...mission.aircraft,...mission.ground])
                unit.index=sources.push({uri:file.uri,line:unit.line,start:unit.start,width:unit.section.length})-1;
            }
            await web.postMessage({type:"variables",problems,fleet,report:scan.report,revision:++revision,groups:context.workspaceState.get(groupsKey,[]),version});
          } finally {
            pending.dispose();
            if(request===pending) request=undefined;
          }
        },delay);
      }
      const refresh=indexed(()=>{artRevision++;previews(0);});
      const watched=new Set<string>();
      const watcher=vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(dir,"**/*.[iI][nN][iI]"));
      let waveTimer:ReturnType<typeof setTimeout>;
      function waveChanged(location:vscode.Uri) {
        if(!watched.has(location.toString().toLowerCase()))return;
        clearTimeout(waveTimer);
        waveTimer=setTimeout(()=>{if(!disposed)void web.postMessage({type:"waveChanged"});},180);
      }
      watcher.onDidChange(waveChanged);watcher.onDidCreate(waveChanged);watcher.onDidDelete(waveChanged);
      function changed(doc:vscode.TextDocument) {
        waveChanged(doc.uri);
        if(linked(doc))previews();
      }
      const closed=vscode.workspace.onDidCloseTextDocument(changed);
      async function update(error="",focus?:number,details?:string[]) {
        const locked=await campaignReadOnly(document);
        const doc=parse(document.getText()),data=graphData(doc,true,language());
        const version=document.version;
        const waves=waveConfig(doc);
        watched.clear();
        for(const file of [...waves.files.map(f=>f.file),waves.localization])if(file)
          watched.add(vscode.Uri.joinPath(dir,file.replaceAll("\\","/")).toString().toLowerCase());
        await web.postMessage({data,waves,config:configGroupsFor(doc),base,details,locked:locked || !!data.notice,version,error,focus});
        if(version!==document.version||disposed)return;
        local={file:"campaign.ini",uri:uri.toString(),...variableUses(doc,true)};
        links=variableLinks(doc);
        events=data.entries.filter(n=>n.type==="FreeEvent"||n.type==="NewspaperEvent")
          .map(({id,file,assets,tile})=>({id,file,assets,tile}));
        previews(0);
      }
      const changes=vscode.workspace.onDidChangeTextDocument(e=>{
        if(!e.contentChanges.length)return;
        if(e.document!==document)changed(e.document);
        else if(!busy)void update();
      });
      const configs=vscode.workspace.onDidChangeConfiguration(e=>{
        if (e.affectsConfiguration("files",uri) || e.affectsConfiguration("seapowerIni",uri)) void update();
      });
      const messages=web.onDidReceiveMessage(async msg=>{
        if (msg.type==="ready") return update("",undefined,context.globalState.get<string[]>(preference));
        if (msg.type==="details" && Array.isArray(msg.keys)) return context.globalState.update(preference,msg.keys);
        if(msg.type==="storyParent") {
          const {request,choice}=msg;
          parentRequest=request;
          let page:ParentPage;
          try {page=await parentPage(choice,library,readPage);} catch { /* Unavailable or unsupported source. */ }
          if(disposed||parentRequest!==request)return;
          parent=page&&{...page,request};
          const images=page?.images.map(([key,uri])=>[key,web.asWebviewUri(vscode.Uri.parse(uri)).with({query:"v="+artRevision}).toString()]);
          return web.postMessage({type:"storyParent",request,xml:page?.xml,dir:page?.dir,name:page?.name,description:page?.description,images});
        }
        if(msg.type==="waveGuide")return vscode.commands.executeCommand("seapower-ini.openManual","manual/reinforcements.md");
        if(msg.type==="wave") {
          const {request,version,operation}=msg,write=["edit","create","save"].includes(operation);
          const reply=(result:object)=>web.postMessage({type:"wave",request,version,operation,...result});
          if(write&&busy)return reply({error:"An edit is in progress. Try again."});
          if(write)busy=true;
          try {await reply({state:await waveEditor(document,msg,language(),campaignReadOnly)});}
          catch(e){await reply({error:e.message});}
          finally {
            if(write)busy=false;
            if(write&&document.version!==version)await update();
          }
          return;
        }
        if(msg.type==="oobCatalog") {
          try {
            const {units}=await catalog();
            return web.postMessage({type:"oob",units:units.map(({name,title,kinds,variants,loadouts})=>({name,title,kinds,variants,loadouts}))});
          } catch {return web.postMessage({type:"oob",units:[]});}
        }
        if(msg.type==="oob"||msg.type==="commander") {
          const {type,operation}=msg;
          if(busy)return web.postMessage({type,error:"An edit is still in progress. Refresh and retry."});
          busy=true;
          try {
            const handle=type==="commander"?handleCommander:handleOob;
            const state=await handle(document,msg,campaignReadOnly);
            const note=operation==="link"?"Assignment updated. Save campaign.ini to keep it.":operation==="create"?"Created "+state.file:"";
            await web.postMessage({type,state,note});
          } catch(e) {await web.postMessage({type,error:e.message});}
          finally {
            busy=false;
            if(document.version!==msg.version)await update();
          }
          return;
        }
        if(msg.type==="unitEdit") {
          const current=()=>!disposed&&!!scan&&!!fleet&&msg.version===document.version&&msg.revision===revision;
          if(busy||!current())return web.postMessage({type:"unitResult",tab:msg.tab,error:"Campaign changed. Reopen the unit to review it."});
          busy=true;
          try {
            const result=await editUnit(document,fleet,scan,msg.change,current);
            await web.postMessage({type:"unitResult",tab:msg.tab,...result});
            previews(0);
          } catch(e) {await web.postMessage({type:"unitResult",tab:msg.tab,error:e.message});}
          finally {busy=false;}
          return;
        }
        if(msg.type==="variableEdit") {
          let error="",renamed:string,stale=false;
          const change=msg.change;
          const current=()=>!disposed&&msg.version===document.version&&msg.revision===revision&&!!scan;
          if(busy||!current())return web.postMessage({type:"variableResult",error:"The campaign changed. Reopen the edit to review it."});
          busy=true;
          try {
            const selected=scan.locations[change.index];
            if(!selected&&change.kind!=="create")throw Error("Variable no longer available.");
            if(change.kind==="create"&&graphData(parse(document.getText())).notice)throw Error("Resolve the campaign warnings before adding variables.");
            const groups=new Map(context.workspaceState.get<[string,string][]>(groupsKey,[]));
            if(change.kind==="group") {
              const group=change.value.trim();
              if(group)groups.set(selected.name,group);else groups.delete(selected.name);
              await context.workspaceState.update(groupsKey,[...groups]);
            } else {
              await applyVariableEdit(document,scan,change,current);
              if(change.kind==="rename") {
                renamed=change.value.trim();
                if(groups.has(selected.name)) {
                  groups.set(renamed,groups.get(selected.name));groups.delete(selected.name);
                  await context.workspaceState.update(groupsKey,[...groups]);
                }
              }
            }
          } catch(e) {error=e.message;stale=e instanceof StaleVariables;}
          finally {busy=false;}
          await web.postMessage({type:"variableResult",error,renamed,groups:context.workspaceState.get(groupsKey,[])});
          if(stale||!current()||(!error&&change.kind!=="group"))await update();
          return;
        }
        if (msg.type==="variableSource"||msg.type==="problemSource") {
          const loc=scan&&(msg.type==="problemSource"?sources:scan.locations)[msg.index];
          if(!loc || revision!==msg.revision || msg.version!==document.version)return;
          try {
            const source=await vscode.workspace.openTextDocument(vscode.Uri.parse(loc.uri));
            const start=loc.start;
            if(loc.line>=source.lineCount||source.lineAt(loc.line).text.length<start+loc.width) {previews(0);throw Error("Source moved. Refreshing the list.");}
            await vscode.window.showTextDocument(source,{viewColumn:vscode.ViewColumn.Beside,preview:true,
              selection:new vscode.Range(loc.line,start,loc.line,start+loc.width)});
          } catch(error) {void vscode.window.showWarningMessage(error.message);}
          return;
        }
        if (msg.type==="browse") {
          const page=msg.entryType==="FreeEvent";
          const [file]=await vscode.window.showOpenDialog({defaultUri:dir,canSelectMany:false,
            title:page ? "Select story page" : "Select mission",
            filters:page ? {"Story pages":["xml","xaml"]} : {"Missions":["ini"]}}) ?? [];
          if (!file) return;
          const valid=file.path.startsWith(dir.path+"/") && file.path!==uri.path;
          return web.postMessage({type:"picked",request:msg.request,file:valid ? base+file.path.slice(dir.path.length) : "",
            error:valid ? "" : "Choose a file in this campaign folder."});
        }
        if (busy) return;
        busy=true;
        let error="",focus:number,created:vscode.Uri;
        try {
          const current=()=>{
            if (msg.version!==document.version || document.isClosed) throw Error("The INI changed. Review the updated graph and retry.");
          };
          current();
          const doc=parse(document.getText()),data=graphData(doc,false,language());
          if (msg.type==="source" || msg.type==="file") {
            const node=data.entries.find(n=>n.id===msg.id);
            if (msg.type==="source") {
              await vscode.window.showTextDocument(document,{viewColumn:vscode.ViewColumn.Beside,
                selection:document.lineAt(node?.line ?? 0).range,preview:true});
            } else {
              const key=doc.sections.find(s=>s.line===node?.line)?.keys.find(k=>/^(missionfile|filepath_\w+)$/i.test(k.name) && k.value===node.file);
              if (!key || !/\.(ini|xml|xaml)$/i.test(key.value)) throw Error("No mission or page file is configured.");
              const refs=await vscode.commands.executeCommand<vscode.Location[]>("vscode.executeDefinitionProvider",uri,new vscode.Position(key.line,key.valueStart));
              current();
              if (!refs?.length) throw Error("Could not resolve "+key.value+" in the content index.");
              const target=refs[0].uri.with({fragment:""});
              if (/\.x(?:a)?ml$/i.test(target.path))
                await vscode.commands.executeCommand("vscode.openWith",target,"seapower-ini.eventPage",{viewColumn:vscode.ViewColumn.Beside,preview:false});
              else await vscode.commands.executeCommand("vscode.openWith",target,"seapower-ini.entity",{viewColumn:vscode.ViewColumn.Beside,preview:false});
            }
            return;
          }
          if (msg.type!=="edit") return;
          const action:GraphAction=msg.action;
          if (action.kind==="append") focus=data.entries.length+1;
          if (action.kind==="update") focus=action.id;
          if (await campaignReadOnly(document)) throw Error("This campaign is read-only.");
          current();
          const edit=new vscode.WorkspaceEdit();
          const eol=document.eol===vscode.EndOfLine.CRLF ? "\r\n" : "\n";
          const original=msg.template?.parent!=null?parent:undefined;
          if(msg.template?.parent!=null&&(!original||original.request!==msg.template.parent||original.source!==msg.template.source))
            throw Error("The template changed. Select the vanilla page again.");
          const art=!original&&msg.template&&storyArt(msg.template);
          if(art&&art.paths.some(path=>!stationery.has(path)))throw Error("The selected stationery is no longer indexed. Review the preview and retry.");
          const changes=graphEdit(doc,action,eol,base,original?.dir??art?.dir);
          if (msg.template) {
            if (action.kind!=="append" || action.type!=="FreeEvent" || uri.scheme!=="file")
              throw Error("Templates are available for new local story pages.");
            const xml=(original?.xml??storyPage(msg.template,action.name,action.description)).replaceAll("\n",eol);
            const path=await newStoryPath(dir.fsPath,base,action.file);
            created=vscode.Uri.file(path);
            if (vscode.workspace.textDocuments.some(d=>d.uri.toString()===created.toString()))
              throw Error("That page is already open. Choose another name.");
            current();
            edit.createFile(created,{contents:Buffer.from(xml),overwrite:false,ignoreIfExists:false});
          }
          for (const p of changes)
            edit.replace(uri,new vscode.Range(p.line,p.start,p.endLine,p.end),p.text);
          if (edit.size && !await vscode.workspace.applyEdit(edit)) throw Error("VS Code could not apply the edit.");
        } catch (e) { error=e.message;focus=undefined; }
        finally {busy=false;await update(error,focus);}
        if (created && !error) {
          try {
            await vscode.commands.executeCommand("vscode.openWith",created,"seapower-ini.eventPage",
              {viewColumn:vscode.ViewColumn.Beside,preview:false});
          } catch (e) {void vscode.window.showWarningMessage("Created the story page, but could not open it. "+e.message);}
        }
      });
      panel.onDidDispose(()=>{
        disposed=true;clearTimeout(timer);request?.cancel();refresh.dispose();closed.dispose();
        clearTimeout(waveTimer);watcher.dispose();messages.dispose();changes.dispose();configs.dispose();
      });
      const nonce=randomUUID(),asset=(name:string)=>web.asWebviewUri(vscode.Uri.joinPath(dist,name));
      web.html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${web.cspSource}; style-src ${web.cspSource}; script-src 'nonce-${nonce}'; font-src ${web.cspSource};">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <link rel="stylesheet" href="${asset("codicon.css")}"><link rel="stylesheet" href="${asset("campaign-viewer.css")}"></head>
        <body><script nonce="${nonce}" src="${asset("campaign-viewer.js")}"></script></body></html>`;
    }
  });
  return vscode.Disposable.from(open,provider);
}
