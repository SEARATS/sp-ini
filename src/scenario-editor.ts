import * as vscode from "vscode";
import {randomUUID} from "node:crypto";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {isAbsolute} from "node:path";
import {prepareSite} from "./scenario-poi-override";
import {campaignReadOnly} from "./campaign-editor";
import {parse} from "./ini";
import {autoMarker,backgroundSettings,editPois,fileKind,isPoiFile,syncAutoLayers,type ScenarioMap,type Poi} from "./scenario-poi";
import {orderOfBattle,oobChoices,oobFiles} from "./campaign-oob";
import type {PreviewRequest} from "./entity-selection";
import {gameCliPath} from "./open-in-game";
import {replaceSection} from "./scenario-text";
import {importAis} from "./scenario-ais";
import {missionArea} from "./scenario-passages";
import {writeAttack} from "./scenario-attacks";
import {saveTriggerTree,triggerPlan} from "./scenario-triggers";
import {editWithCourse} from "./scenario-operations";
import {editTraffic} from "./scenario-traffic";
import type {Edit} from "./scenario-toolkit";
import {deletionPlan} from "./scenario-remove";
import {importGroups,type Fleet} from "./scenario-placement";
import {geo,conversions,find,scenarioUnit,starter} from "./scenario";

const fix="seapower-ini.convertCoordinates";
const selector={scheme:"file",pattern:"**/*.[iI][nN][iI]"};
async function apply(doc:vscode.TextDocument,version:number,changes:Edit|{autoLayers:boolean},
    {remove,rename,layer=false,map}:{remove?:string;rename?:string;layer?:boolean;map?:ScenarioMap}={}) {
  if(await campaignReadOnly(doc)) throw Error("This file is read-only. Make a local copy to edit it.");
  if(doc.version!==version || doc.isClosed) throw Error("Document changed. Review the latest version and retry.");
  const text=doc.getText(),plan=!layer&&remove?deletionPlan(text,remove):undefined;
  if(plan?.blocked.length)throw Error("Resolve references first · "+plan.blocked.join(", "));
  changes??=[];
  if(layer&&("attack" in changes||"triggerTree" in changes||"traffic" in changes||"trigger" in changes||"autoLayers" in changes))throw Error("This operation requires a scenario.");
  if("autoLayers" in changes&&!map)throw Error("Wait for map layers to load.");
  let next=remove&&!layer?plan.result:"trigger" in changes?triggerPlan(text,changes.trigger).result:
    "autoLayers" in changes?syncAutoLayers(text,map.layers,changes.autoLayers):
    "attack" in changes?writeAttack(text,changes.attack).result:
    "triggerTree" in changes?saveTriggerTree(text,changes.triggerTree):
    "traffic" in changes?editTraffic(text,changes.traffic):
    layer?editPois(text,changes,remove,rename):Array.isArray(changes)?editWithCourse(text,changes):replaceSection(text,changes.section,changes.source);
  // A play-area edit and the layer list it implies should undo together.
  if(!layer&&map&&(Array.isArray(changes)?changes.some(c=>/^environment$/i.test(c.section)):
    "section" in changes&&/^environment$/i.test(changes.section)))next=syncAutoLayers(next,map.layers);
  if(next===text)return;
  const edit=new vscode.WorkspaceEdit();
  edit.set(doc.uri,[textDelta(doc,text,next)]);
  if(!await vscode.workspace.applyEdit(edit)) throw Error("VS Code could not apply these changes.");
}
function textDelta(doc:vscode.TextDocument,text:string,next:string) {
  let start=0,end=text.length,last=next.length;
  while(text[start]===next[start]) start++;
  while(end>start && last>start && text[end-1]===next[last-1]) {end--;last--;}
  return vscode.TextEdit.replace(new vscode.Range(doc.positionAt(start),doc.positionAt(end)),next.slice(start,last));
}
function coordinateActions(doc:vscode.TextDocument,range?:vscode.Range) {
  const text=doc.getText();
  if(!/RelativePositionIn(?:NM|Km)\s*=/i.test(text)) return [];
  const data=parse(text),{changes}=conversions(data);
  if(!changes.length) return [];
  const command=(title:string,section?:string)=>({title,command:fix,arguments:[doc.uri,doc.version,section]});
  const items=[{range:doc.lineAt(find(data,"Mission").line).range,command:command("Convert "+changes.length+" unit positions to GeoPosition")}];
  for(const change of changes) {
    const s=find(data,change.section),line=s.keys.find(k=>k.name===change.key).line;
    if(!range || range.contains(new vscode.Position(line,0)) || range.start.line===line || s.line===range.start.line)
      items.push({range:doc.lineAt(line).range,command:command("Use GeoPosition for "+s.name,s.name)});
  }
  return items;
}
async function play(doc:vscode.TextDocument,context:vscode.ExtensionContext) {
  if(!vscode.workspace.isTrusted || doc.uri.scheme!=="file" || process.platform!=="win32" || !/\.ini$/i.test(doc.fileName))
    throw Error("Testing requires a trusted local Windows workspace.");
  if(doc.isDirty) throw Error("Save the scenario before testing.");
  const cli=gameCliPath(vscode.workspace.getConfiguration("seapowerIni").get<string>("gameCliPath"),
    context.extensionMode===vscode.ExtensionMode.Development?context.extensionPath:undefined);
  if(!cli || !isAbsolute(cli) || !/\.exe$/i.test(cli)) throw Error("Set seapowerIni.gameCliPath to seapower-cli.exe first.");
  if(await vscode.window.showWarningMessage("Launch this scenario in Sea Power? This can replace the current mission.",{modal:true},"Launch")!=="Launch") return;
  const {stdout}=await promisify(execFile)(cli,["launch","--scenario",doc.fileName,"--timeout","120","--format","json","--confirm"],{windowsHide:true,timeout:135000});
  if(JSON.parse(stdout).ok!==true) throw Error("Sea Power did not confirm the launch.");
}
type SceneRequest=(params:PreviewRequest,token:vscode.CancellationToken)=>Promise<unknown>;
function scenarioImages(doc:vscode.TextDocument,web:vscode.Webview,request:SceneRequest) {
  const tasks=new Map<number,vscode.CancellationTokenSource>();
  const catalog=new Set<string>();
  // Index once per edit. Scrubbing the outline can touch many units in a large mission.
  const units=new Map<string,ReturnType<typeof scenarioUnit>>();
  let indexedVersion:number;
  function resolve(section:string,version:number) {
    if(doc.isClosed||version!==doc.version||typeof section!=="string")return;
    if(version!==indexedVersion) {
      units.clear();
      for(const s of parse(doc.getText()).sections) {
        const unit=scenarioUnit(s);
        if(unit&&!units.has(s.name))units.set(s.name,unit);
      }
      indexedVersion=version;
    }
    return units.get(section);
  }
  function cancel(ticket:number) {
    tasks.get(ticket)?.cancel();
    tasks.delete(ticket);
  }
  function load({ticket,section,version,catalogId,appearance,pictureOnly}:{
    ticket:number;section?:string;version?:number;catalogId?:string;appearance?:string;pictureOnly?:boolean;
  }) {
    // Unplaced units must come from the catalog sent to this webview.
    const unit=catalogId!==undefined?(!doc.isClosed&&catalog.has(catalogId)&&
      (!appearance||/^(variant|squadron)\d+$/i.test(appearance))?{shotUnit:catalogId,appearance}:undefined):resolve(section,version);
    if(!unit||!Number.isSafeInteger(ticket)) {
      void web.postMessage({type:"unitImage",ticket,kind:pictureOnly?"picture":"model"});
      return;
    }
    cancel(ticket);
    const task=new vscode.CancellationTokenSource();
    tasks.set(ticket,task);
    const base:PreviewRequest={uri:doc.uri.toString(),text:"",...unit};
    async function send(kind:"picture"|"model") {
      const payload=await request({...base,render:kind==="model",scenarioPreview:kind},task.token).catch(()=>undefined);
      if(tasks.get(ticket)===task)await web.postMessage({type:"unitImage",ticket,kind,payload});
    }
    void Promise.allSettled(pictureOnly?[send("picture")]:[send("picture"),send("model")]).then(()=>{
      if(tasks.get(ticket)===task)tasks.delete(ticket);
      task.dispose();
    });
  }
  return {load,cancel,catalog,dispose(){for(const id of tasks.keys())cancel(id);}};
}
const openLayers=new Map<string,(name:string)=>void>(),initialPoints=new Map<string,string>();
async function createLayer(target:string,point?:Poi) {
  if(!/^campaigns\/[^/\\:\r\n,]+\.ini$/i.test(target))throw Error("Choose a campaigns INI to extend.");
  const initial=point?editPois("",[{section:point.name,key:"Location",value:geo(point)}]):"";
  const filename=target.slice(10,-4)+"_extend.ini";
  const root=vscode.workspace.workspaceFolders?.[0]?.uri;
  const uri=await vscode.window.showSaveDialog({title:"Extend "+target+" in a local mod",filters:{"Points of interest":["ini"]},
    defaultUri:root&&vscode.Uri.joinPath(root,"campaigns",filename)});
  if(!uri)return;
  const edit=new vscode.WorkspaceEdit();
  edit.createFile(uri,{contents:Buffer.from("#!extend "+target+"\n\n# Points of interest\n"+initial),overwrite:false,ignoreIfExists:false});
  if(!await vscode.workspace.applyEdit(edit))throw Error("Choose a new filename in your local mod.");
  await vscode.commands.executeCommand("vscode.openWith",uri,"seapower-ini.entity");
}

export function registerScenarioActions() {
  const open=(uri?:vscode.Uri)=>vscode.commands.executeCommand("vscode.openWith",uri??vscode.window.activeTextEditor?.document.uri,"seapower-ini.entity");
  return vscode.Disposable.from(
    vscode.commands.registerCommand("seapower-ini.openScenario",open),
    vscode.commands.registerCommand("seapower-ini.openPois",async()=>{
      const [uri]=await vscode.window.showOpenDialog({title:"Open a POI layer",filters:{"Points of interest":["ini"]},canSelectMany:false})??[];
      if(!uri)return;
      const doc=await vscode.workspace.openTextDocument(uri);
      if(!isPoiFile(uri.path,doc.getText()))return vscode.window.showErrorMessage("Select a POI INI with Location entries.");
      await open(uri);
    }),
    vscode.commands.registerCommand("seapower-ini.newScenario",async()=>{
      const uri=await vscode.window.showSaveDialog({title:"New Sea Power scenario",filters:{"Scenario":["ini"]}});
      if(!uri) return;
      const edit=new vscode.WorkspaceEdit();
      edit.createFile(uri,{contents:Buffer.from(starter),overwrite:false,ignoreIfExists:false});
      if(await vscode.workspace.applyEdit(edit)) await open(uri);
      else void vscode.window.showErrorMessage("Choose a new scenario filename.");
    }),
    vscode.commands.registerCommand(fix,async(uri?:vscode.Uri,version?:number,section?:string)=>{
      try {
        const doc=uri?await vscode.workspace.openTextDocument(uri):vscode.window.activeTextEditor?.document;
        if(!doc) return;
        const {changes,skipped}=conversions(parse(doc.getText()));
        const selected=section?changes.filter(c=>c.section===section):changes;
        if(selected.length) await apply(doc,version??doc.version,selected);
        if(!selected.length || (!section && skipped.length))
          void vscode.window.showInformationMessage("Converted "+selected.length+" unit positions. "+skipped.length+" need manual review.");
      } catch(e) { void vscode.window.showErrorMessage(e.message); }
    }),
    vscode.languages.registerCodeLensProvider(selector,{async provideCodeLenses(doc) {
      const items=coordinateActions(doc);
      if(!items.length || await campaignReadOnly(doc)) return [];
      return items.map(i=>new vscode.CodeLens(i.range,i.command));
    }}),
    vscode.languages.registerCodeActionsProvider(selector,{async provideCodeActions(doc,range) {
      const items=coordinateActions(doc,range);
      if(!items.length || await campaignReadOnly(doc)) return [];
      return items.reverse().map(({command})=>{
        const action=new vscode.CodeAction(command.title,vscode.CodeActionKind.QuickFix);
        action.command=command;
        return action;
      });
    }},{providedCodeActionKinds:[vscode.CodeActionKind.QuickFix]}));
}

export function showScenarioEditor(doc:vscode.TextDocument,panel:vscode.WebviewPanel,context:vscode.ExtensionContext,
    indexed:vscode.Event<void>,request:SceneRequest,server:<T>(method:string,params:object,token?:vscode.CancellationToken)=>Promise<T>) {
  const dist=vscode.Uri.joinPath(context.extensionUri,"dist");
  const web=panel.webview;
  const pictures=scenarioImages(doc,web,request);
  web.options={enableScripts:true,localResourceRoots:[dist]};

  const layer=isPoiFile(doc.uri.path,doc.getText());
  let background=layer?undefined:backgroundSettings(doc.getText());
  const sourceKey="scenario.mapSource:"+doc.uri.toString();
  let preferred=layer?context.workspaceState.get<string>(sourceKey):undefined,active:ScenarioMap,mapGeneration=0,delay:ReturnType<typeof setTimeout>;
  const uriKey=(uri:string)=>{
    const key=vscode.Uri.parse(uri).toString();
    return process.platform==="win32"?key.toLowerCase():key;
  };
  const linked=(uri:string)=>active?.layers.find(l=>uriKey(l.uri)===uriKey(uri));
  const original=(uri:string)=>active?.original&&uriKey(active.original.uri)===uriKey(uri)?active.original:undefined;
  const mapFile=(uri:string)=>linked(uri)?.uri??original(uri)?.uri??active?.shipping?.files.find(f=>uriKey(f)===uriKey(uri));
  const extra=new Map<string,{uri:string;source:string}>();
  let preparing:number,override:Awaited<ReturnType<typeof prepareSite>>;
  const loadMap=async()=>{
    clearTimeout(delay);
    const id=++mapGeneration;
    try {
      // Custom editors can open an INI before the language client has synced it.
      const buffers=vscode.workspace.textDocuments.filter(d=>d.isDirty&&d!==doc&&mapFile(d.uri.toString()))
        .map(d=>[mapFile(d.uri.toString()),d.getText()]);
      if(layer)buffers.push([doc.uri.toString(),doc.getText()]);
      const local:string[]=[];
      for(const [key,entry] of extra) {
        if(entry.source!==preferred)continue;
        const file=vscode.Uri.parse(entry.uri);
        const open=vscode.workspace.textDocuments.find(d=>uriKey(d.uri.toString())===key);
        const text=open?.getText()??await vscode.workspace.fs.readFile(file).then(b=>Buffer.from(b).toString("utf8"),()=>undefined);
        if(text===undefined){extra.delete(key);continue;}
        buffers.push([entry.uri,text]);local.push(entry.uri);
      }
      const data=await server<ScenarioMap>("seapower/scenarioMap",{
        uri:doc.uri.toString(),source:preferred,terrain:active?.terrain,background,buffers,extra:local
      });
      if(!data||id!==mapGeneration)return;
      active=data;
      await web.postMessage({type:"map",data,current:linked(doc.uri.toString())?.uri});
    } catch(e) {
      if(id===mapGeneration)void web.postMessage({type:"mapError",error:e.message});
    }
  };
  const scheduleMap=()=>{
    clearTimeout(delay);
    delay=setTimeout(loadMap,200);
  };
  const close=vscode.workspace.onDidCloseTextDocument(d=>{
    if(d!==doc&&mapFile(d.uri.toString()))scheduleMap();
  });
  const focusLayer=(name:string)=>void web.postMessage({type:"poiFocus",name});
  const refresh=async(error="",focus?:string,applied=false)=>{
    const locked=await campaignReadOnly(doc);
    const filename=doc.uri.path.split("/").at(-1);
    const text=doc.getText();
    const target=layer&&parse(text).modifiers[0]?.args;
    if(!layer) {
      const next=backgroundSettings(text);
      if(JSON.stringify(next)!==JSON.stringify(background)) {background=next;scheduleMap();}
    }
    await web.postMessage({layer:layer?{filename,kind:fileKind(target||filename)}:undefined,
      text,version:doc.version,locked,error,focus,applied,inCampaign:/\/campaigns\/[^/]+\//i.test(doc.uri.path)});
  };
  let applying=false;
  const update=vscode.workspace.onDidChangeTextDocument(e=>{
    if(e.contentChanges.length&&(e.document===doc?layer:mapFile(e.document.uri.toString())))scheduleMap();
    if(!applying && e.document===doc && !doc.isClosed && e.contentChanges.length) void refresh();
  });
  // Also handle bounds edited in the source tab. Opening a mission or panning never edits it.
  const beforeSave=vscode.workspace.onWillSaveTextDocument(e=>{
    if(layer||e.document!==doc||!doc.isDirty||!active)return;
    const text=doc.getText();
    if(!text.includes(autoMarker))return;
    const version=doc.version;
    e.waitUntil(campaignReadOnly(doc).then(locked=>{
      if(locked||doc.version!==version||!active)return [];
      const next=syncAutoLayers(text,active.layers);
      return next===text?[]:[textDelta(doc,text,next)];
    }).catch(error=>{void vscode.window.showWarningMessage("Could not update map layers. "+error.message);return [];}));
  });
  const config=vscode.workspace.onDidChangeConfiguration(e=>{
    if(e.affectsConfiguration("files") || e.affectsConfiguration("seapowerIni")) void refresh();
  });
  let generation=0;
  const names=()=>{
    void loadMap();
    if(layer)return;
    const id=++generation;
    void server<{units:{name:string}[]}>("seapower/scenarioCatalog",{locale:vscode.env.language}).then(data=>{
      if(id!==generation)return;
      pictures.catalog.clear();
      for(const unit of data.units)pictures.catalog.add(unit.name);
      void web.postMessage({catalog:data});
    },()=>undefined);
    void server("seapower/scenarioIcons",{}).then(data=>id===generation&&web.postMessage({icons:data}),()=>undefined);
  };
  const reload=indexed(names);
  let ais:AbortController;
  const messages=web.onDidReceiveMessage(async msg=>{
    if(!layer&&msg.type==="ais"){
      ais?.abort();
      if(msg.cancel)return;
      const controller=ais=new AbortController(),{ticket,version}=msg;
      const send=(data:object)=>{if(ais===controller)void web.postMessage({type:"ais",ticket,...data});};
      try{
        if(version!==doc.version)throw Error("Scenario changed. Reopen Traffic.");
        const area=missionArea(parse(doc.getText()),msg.point);
        const files=msg.local?await vscode.window.showOpenDialog({canSelectMany:true,title:"Import AIS ship tracks",filters:{"AIS reports":["csv","gz","zst"]}}):[];
        if(msg.local&&!files?.length){send({});return;}
        const data=await importAis(area,files.map(f=>f.fsPath),msg.date,controller.signal,progress=>send({progress}));
        if(version!==doc.version)throw Error("Scenario changed. Reload the traffic data.");
        send({data});
      }catch(e){send({error:controller.signal.aborted?"":e.message});}
      finally{if(ais===controller)ais=undefined;}
      return;
    }
    if(msg.type==="terrain"&&Number.isSafeInteger(msg.ticket)) {
      const {ticket,x,y,step,points}=msg;
      if(step&&(!active?.custom||![1,2,4].includes(step)))return;
      const terrain=active?.terrain;
      if(points){
        const heights=await server("seapower/scenarioTerrain",{points,terrain}).catch(()=>undefined);
        return web.postMessage({type:"heights",ticket,heights:terrain===active?.terrain?heights:undefined});
      }
      const patch=await server("seapower/scenarioTerrain",{x,y,step,terrain}).catch(()=>undefined);
      if(step&&terrain!==active?.terrain)return;
      return web.postMessage({type:step?"relief":"terrain",ticket,patch});
    }
    if(!layer&&(msg.type==="equipmentBatch"||msg.type==="orderEquipment")){
      const {type,version,ticket,sections}=msg;
      if(doc.version!==version||!Array.isArray(sections))return;
      try{
        const data=await server("seapower/scenarioEquipmentBatch",{text:doc.getText(),sections});
        await web.postMessage({type,version,ticket,data});
      }catch(e){await web.postMessage({type,version,ticket,data:{},error:e.message});}
      return;
    }
    if(!layer&&msg.type==="groups"){
      const key="scenario.savedGroups";
      try {
        let groups=context.globalState.get<Fleet[]>(key,[]);
        if(msg.save?.name&&Array.isArray(msg.save.units)&&msg.save.units.length<=500) {
          if(groups.some(g=>g.name===msg.save.name)&&
              await vscode.window.showWarningMessage("Replace saved group "+msg.save.name+"?",{modal:true},"Replace")!=="Replace")return;
          groups=[msg.save,...groups.filter(g=>g.name!==msg.save.name)];
          await context.globalState.update(key,groups);
        }
        if(msg.import) {
          const [file]=await vscode.window.showOpenDialog({canSelectMany:false,title:"Import groups.ini",filters:{"Formation groups":["ini"]}})??[];
          if(file){
            const imported=importGroups((await vscode.workspace.openTextDocument(file)).getText());
            if(!imported.length)throw Error("No formation groups found.");
            if(new Set(imported.map(g=>g.name)).size!==imported.length)throw Error("Choose distinct formation names before importing.");
            groups=context.globalState.get<Fleet[]>(key,[]);
            const replaced=groups.filter(g=>imported.some(i=>i.name===g.name));
            if(replaced.length&&await vscode.window.showWarningMessage("Replace "+replaced.length+" saved groups?",{modal:true},"Replace")!=="Replace")return;
            groups=[...imported,...groups.filter(g=>!replaced.includes(g))];
            await context.globalState.update(key,groups);
          }
        }
        await web.postMessage({type:"groups",groups});
      } catch(e){await web.postMessage({type:"groups",error:e.message});}
      return;
    }
    if(msg.type==="unitImage")return pictures.load(msg);
    if(msg.type==="cancelUnitImage")return pictures.cancel(msg.ticket);
    try {
      if(msg.type==="ready") {
        active=undefined;
        await refresh();
        names();
        const key=uriKey(doc.uri.toString());
        if(layer)openLayers.set(key,focusLayer);
        if(layer&&initialPoints.has(key)) {
          focusLayer(initialPoints.get(key));
          initialPoints.delete(key);
        }
      } else if(msg.type==="map") {
        if(msg.source&&!active?.sources.some(s=>s.id===msg.source))return;
        preferred=msg.source;
        if(layer)await context.workspaceState.update(sourceKey,preferred);
        await loadMap();
      } else if(msg.type==="openLayer"||msg.type==="extendLayer") {
        const target=active?.layers.find(l=>l.uri===msg.uri)??(msg.type==="openLayer"?original(msg.uri):undefined);
        if(!target)return;
        const point=target.points.find(p=>p.name===msg.name);
        if(msg.type==="extendLayer")return await createLayer(target.target,point);
        const key=uriKey(target.uri);
        if(point)initialPoints.set(key,point.name);
        try {
          await vscode.commands.executeCommand("vscode.openWith",vscode.Uri.parse(target.uri),"seapower-ini.entity",vscode.ViewColumn.Beside);
          if(point&&initialPoints.has(key)&&openLayers.has(key))openLayers.get(key)(point.name);
        } finally {if(openLayers.has(key))initialPoints.delete(key);}
      } else if(msg.type==="renamePoi"&&layer) {
        const next=await vscode.window.showInputBox({prompt:"Rename location ID. Check references in other files separately.",value:msg.section});
        if(!next)return;
        applying=true;
        await apply(doc,msg.version,[],{remove:msg.section,rename:next,layer});
        await refresh("",next,true);
      } else if(msg.type==="openOob") {
        const match=/^(.*\/campaigns\/[^/]+)\//i.exec(doc.uri.path);
        const dir=match?doc.uri.with({path:match[1]}):vscode.Uri.joinPath(doc.uri,"..");
        const role=msg.role;
        let file:vscode.Uri;
        if(match&&(role==="player"||role==="opfor")) {
          const campaign=await vscode.workspace.openTextDocument(vscode.Uri.joinPath(dir,"campaign.ini"));
          const name=oobFiles(parse(campaign.getText()))[role];
          if(!name)throw Error("No "+role+" roster is linked. Choose Load roster to select one.");
          if(!/^[\w .-]+\.ini$/i.test(name))throw Error("Select this roster with Load roster.");
          file=vscode.Uri.joinPath(dir,name);
          if((await vscode.workspace.fs.stat(file)).type!==vscode.FileType.File)throw Error("Choose a local roster file.");
        } else {
          [file]=await vscode.window.showOpenDialog({defaultUri:dir,canSelectMany:false,
            title:"Select a campaign roster",filters:{"Sea Power roster":["ini"]}})??[];
        }
        if(!file)return;
        if(/\/unit_roster_descriptions_/i.test(file.path))throw Error("Choose a roster file. This file contains unit descriptions.");
        const roster=await vscode.workspace.openTextDocument(file);
        const choices=orderOfBattle(parse(roster.getText())).rows.filter(r=>!role||r.side===(role==="player"?1:2)).flatMap(oobChoices);
        return web.postMessage({type:"oob",file:file.path.split("/").at(-1),choices});
      } else if(msg.type==="unitSource"&&!layer) {
        const uri=await server<string>("seapower/scenarioUnitSource",{name:msg.name,source:msg.source});
        if(!uri)throw Error("That definition is no longer in the unit catalog.");
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.parse(uri)),vscode.ViewColumn.Beside);
      } else if(msg.type==="prepareSite"&&!layer) {
        override=undefined;preparing=msg.ticket;
        const plan=await prepareSite(active,msg.uri,msg.name,doc.uri);
        if(preparing!==msg.ticket)return;
        override=plan;
        return web.postMessage({type:"siteDestination",ticket:msg.ticket,file:plan&&vscode.workspace.asRelativePath(plan.uri),create:plan?.create});
      } else if(msg.type==="moveSite"&&!layer) {
        if(!override||preparing!==msg.ticket)throw Error("Select the site again.");
        const plan=override;override=undefined;
        const {doc:target,text,next}=await plan.apply(msg.point);
        if(preparing!==msg.ticket)return;
        const edit=new vscode.WorkspaceEdit();
        if(plan.create)edit.createFile(plan.uri,{contents:Buffer.from(next),overwrite:false,ignoreIfExists:false});
        else if(text!==next)edit.set(plan.uri,[textDelta(target,text,next)]);
        if(text!==next&&!await vscode.workspace.applyEdit(edit))throw Error("Could not update the local override.");
        if(plan.create)extra.set(uriKey(plan.uri.toString()),{uri:plan.uri.toString(),source:preferred});
        await web.postMessage({type:"siteSaved",ticket:msg.ticket});
        scheduleMap();
        const source=target??await vscode.workspace.openTextDocument(plan.uri);
        const line=find(parse(source.getText()),plan.id)?.line??0;
        const existing=vscode.window.visibleTextEditors.find(e=>e.document===source);
        await vscode.window.showTextDocument(source,{viewColumn:existing?.viewColumn??vscode.ViewColumn.Beside,selection:source.lineAt(line).range});
      } else if(msg.type==="poiSource") {
        const target=active?.layers.find(l=>l.uri===msg.uri);
        if(!target||!Number.isSafeInteger(msg.line)||msg.line<0)return;
        const source=await vscode.workspace.openTextDocument(vscode.Uri.parse(target.uri));
        if(msg.line<source.lineCount)await vscode.window.showTextDocument(source,{
          viewColumn:vscode.ViewColumn.Beside,selection:source.lineAt(msg.line).range
        });
      } else if(msg.type==="source") {
        const line=find(parse(doc.getText()),msg.section)?.line??0;
        await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.Beside,selection:doc.lineAt(line).range});
      } else if(msg.type==="save") await doc.save();
      else if(msg.type==="play") await play(doc,context);
      else if(msg.type==="remove") {
        if(layer&&await vscode.window.showWarningMessage("Remove ["+msg.section+"] from this layer?",{modal:true},"Remove")!=="Remove")return;
        applying=true;
        await apply(doc,msg.version,[],{remove:msg.section,layer});
        await refresh("","Mission");
      } else if(msg.type==="edit") {
        applying=true;
        await apply(doc,msg.version,msg.changes,{layer,map:active});
        await refresh("",msg.focus,true);
      }
    } catch(e) {
      if(msg.type==="moveSite"||msg.type==="prepareSite")return web.postMessage({type:"siteDestination",ticket:msg.ticket,error:e.message});
      if(msg.type==="openOob")return web.postMessage({type:"oob",error:e.message});
      await refresh(e.message);
    }
    finally {applying=false;}
  });
  panel.onDidDispose(()=>{
    ais?.abort();
    clearTimeout(delay);mapGeneration++;
    const key=uriKey(doc.uri.toString());
    if(openLayers.get(key)===focusLayer)openLayers.delete(key);
    generation++;messages.dispose();update.dispose();beforeSave.dispose();close.dispose();config.dispose();reload.dispose();pictures.dispose();
  });
  const nonce=randomUUID(),asset=(file:string)=>web.asWebviewUri(vscode.Uri.joinPath(dist,file));
  web.html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${web.cspSource}; script-src 'nonce-${nonce}'; font-src ${web.cspSource};">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <link rel="stylesheet" href="${asset("codicon.css")}"><link rel="stylesheet" href="${asset("scenario-viewer.css")}"></head>
  <body><script nonce="${nonce}" src="${asset("scenario-viewer.js")}"></script></body></html>`;
}
