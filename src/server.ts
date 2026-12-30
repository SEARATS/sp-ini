import {ScenarioMaps} from "./scenario-maps";
import {uniquePresets} from "./scenario-presets";
import {campaignProblems} from "./campaign-problems";
import {campaignUnits} from "./campaign-units";
import {variableUses,type VariableFile} from "./campaign-variables";
import type {CampaignRequest} from "./campaign-events";
import {campaignEventFiles,campaignPreviews,unitInfo} from "./scenario-index";
import {moveMainMesh} from "./main-mesh";
import {meshReuse,reuseCode} from "./mesh-reuse";
import {colliderActions,replaceCollider,replaceKind} from "./collider-diagnostics";
import {reuseActions,reuseKind} from "./mesh-reuse-actions";
import {KitTemplates} from "./kit-templates";
import {kitTarget} from "./kit-insert";
import {kitMatches} from "./kit-search";
import {assemblyIndex} from "./kit-assembly-search";
import {assemblyPlacement} from "./kit-assembly-placement";
import {CatalogChanges} from "./catalog-changes";
import {CatalogCache} from "./catalog-cache";
import {ThumbnailTimings,type ThumbnailProgress} from "./thumbnail-progress";
import {aircraftLoadouts,applyAircraftLoadout,weaponAircraft} from "./aircraft-loadouts";
import {systemSearchLabels} from "./kitbash-systems";
import { PNG } from "pngjs";
import { partDiffuse, stockHover } from "./part-material";
import type { MeshMaterial } from "./mesh-sidecar";
import {modelResources, resourceFiles} from "./model-resources";
import { BulkRegistration, createConnection, DocumentFormattingRequest, DocumentHighlightKind, DocumentOnTypeFormattingRequest,
  DocumentRangeFormattingRequest, ProgressType, TextDocuments, TextDocumentSyncKind } from "vscode-languageserver/node";
import type { EntityChunk, EntityProgress } from "./entity-model";
import { PreviewCache } from "./preview-cache";
import { TextDocument } from "vscode-languageserver-textdocument";
import * as path from "node:path";
import {readFile,stat,realpath} from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { PublishDiagnosticsParams } from "vscode-languageserver";
import { unityColors, unityColorPresentation, unityPropertyDiagnostics } from "./material-properties";
import { analyze, analysisIndexes, checkGeometry, checkIni } from "./analysis";
import { importData, importUsage } from "./import-usage";
import { isReferenceLocked } from "./previews";
import { StockAssets } from "./stock-assets";
import { containingGame, roots } from "./roots";
import { Catalog, normalize, uriKey } from "./catalog";
import { MeshFiles, objectHeader } from "./meshes";
import {KitAssets,stockAssemblyDimensions,type KitAssetRequest} from "./kitbash-assets";
import {packInventory,packLibrary} from "./kitbash-inventory";
import {type KitPart} from "./kitbash-library";
import { isMesh, meshColliderSections, referenceContext } from "./references";
import { meshHover } from "./mesh-hover";
import { colliderType, type MeshTags } from "./mesh-names";
import { readMeshTags } from "./mesh-sidecar";
import { Materials, imageMarkdown, resize } from "./materials";
import { colliderSection, primitiveHover } from "./colliders";
import {equipmentBatch,launchWings} from "./scenario-systems";
import { field, isSilhouetteArea, parse } from "./ini";
import {measureSilhouette,type AreaValues} from "./silhouette";
import { unitHints } from "./unit-hints";
import { diagnosticFixes } from "./diagnostic-fixes";
import { entityResourceSources } from "./entity-resources";
import {flightSection,hasSectionPreview,isSystemAssociation,sectionTargets} from "./section-targets";
import {arcField,arcHover,sensorArcHover} from "./arc-hover";
import {sectionImage} from "./section-preview";
import {particleField,particleDetails} from "./entity-particles";
import {sectionDetails,sectionHeading,code as iniCode,propertyDetails,markdown} from "./ini-hover";
import { entityAssets, reusePreviewAsset } from "./entity-assets";
import { entityDocument, paintTexture, readEntityDefinition, selectEntity, type PreviewRequest } from "./entity-selection";
import { searchRadarRpm } from "./entity-spins";
import {manualDefaults} from "./game-settings";
import {iconKeys} from "./scenario-symbols";
import {artwork,unitCard,unitProfile} from "./unit-card";
import { iniFolds, objFolds } from "./folding";
import { SymbolNavigation } from "./symbol-navigation";
import { formatIni, materialColors, presentColor, selectionRanges, signature } from "./ini-editor-tools";
import {campaignStarter,missionLink} from "./campaign";
import { completions, diagnostics, documentLinks, exact, inspect, location, source, symbols } from "./features";
import {MissingEntries,defaultMissingEntries,type MissingSettings} from "./missing-entries";
import {formValues,type FormValueRequest} from "./ini-form-values";
import {formSuggestions} from "./ini-form";

const connection = createConnection();
const documents = new TextDocuments(TextDocument);
const parsed = new Map();
let scanned = new Map<string, PublishDiagnosticsParams>();
let scanRevision = 0;
const openModels = new Map();
const stock = new StockAssets();
connection.onShutdown(async () => {stock.close();await catalogCache?.close(!!building);});
process.on('exit', () => stock.close());
const meshes = new MeshFiles(uri => openModels.get(uriKey(uri)));
function openIni(uri:string) {
  for (const [key, doc] of parsed) if (uriKey(key) === uriKey(uri)) return doc;
}
const materials = new Materials(openIni,stock);
let catalog = new Catalog(), options, folders;
let indexes:Awaited<ReturnType<typeof analysisIndexes>>={full:catalog,checked:catalog,excludes:()=>false};
const documentGames = new Set<string>();
let catalogCache:CatalogCache;
let building;
let watchContent=false;
const changes=new CatalogChanges();
let missing=defaultMissingEntries;
let versionedEdits = false;
let canRefreshHints=false,canRefreshLenses=false;
let lensTimer:ReturnType<typeof setTimeout>;
let compatibility:ReturnType<typeof weaponAircraft>,compatibilityVersion=0;
function invalidateNavigation() {
  compatibilityVersion++;
  compatibility=undefined;
  navigation=undefined;
  if (canRefreshLenses) {
    clearTimeout(lensTimer);
    lensTimer=setTimeout(()=>void connection.sendRequest("workspace/codeLens/refresh").catch(()=>undefined),300);
  }
}
let navigation:SymbolNavigation;
let formatterRegistrations:BulkRegistration;
function symbolsIndex() {
  if (!navigation) {
    const buffers=options.imports?.onlyProject ? new Map([...parsed].filter(([uri])=>
      !uri.startsWith("file:") || !indexes.excludes(fileURLToPath(uri)))) : parsed;
    navigation=new SymbolNavigation(catalog,buffers,options);
  }
  return navigation;
}
connection.onNotification("seapower/referenceAccess",(exceptions:Record<string,boolean>)=>{
  options.referenceExceptions=exceptions;
  invalidateNavigation();
});
connection.onNotification("seapower/previewCache", settings => meshes.previewCache.setBudgets(settings));
connection.onNotification("seapower/gameSettings",settings=>{options.gameSettings=settings;});

const geometryPending=new Map<string,NodeJS.Timeout>();
function cancelGeometryCheck(uri:string) {
  clearTimeout(geometryPending.get(uri));
  geometryPending.delete(uri);
}
connection.onRequest("seapower/campaignPreviews",async({uri,files,events=[],pageFiles,dirtyInis=[]}:CampaignRequest,token)=>{
  await building;
  const index=catalog,cancelled=()=>token.isCancellationRequested||index!==catalog;
  const variableFiles:VariableFile[]=[];
  const loaded=new Map<string,ReturnType<typeof parse>>();
  const dirty=new Map(dirtyInis.map(([path,text])=>[uriKey(path),parse(text)]));
  const missions=await campaignPreviews(index,uri,files,async file=>dirty.get(uriKey(file.uri))??materials.readIni(file),cancelled,
    (file,uri,doc)=>{
      loaded.set(uri,doc);
      variableFiles.push({file,uri,...variableUses(doc)});
    });
  const file=index.filesByUri.get(uriKey(uri));
  const campaign=dirty.get(uriKey(uri))??openIni(uri)??(file&&await materials.readIni(file));
  const checked=indexes.checked;
  const problems=campaign&&!cancelled()&&(!file||!indexes.excludes(file.full))?
    await campaignProblems(campaign,uri,checked,async f=>loaded.get(f.uri)??materials.readIni(f),
      (doc,src)=>diagnostics(doc,checked,src,missing,index,options.exportPrecision),cancelled):[];
  const fleet=campaign&&!cancelled()?campaignUnits(campaign,
    new Map(variableFiles.map(f=>[f.file,loaded.get(f.uri)])),variableFiles,unitInfo(index)):undefined;
  return {missions,variableFiles,problems,fleet,...campaignEventFiles(index,uri,cancelled()?[]:events,cancelled()?[]:pageFiles)};
});
let maps:ScenarioMaps;
connection.onRequest("seapower/scenarioMap",async ({uri,source,terrain,background,buffers})=>{
  await building;
  return maps?.map(uri,source,terrain,background,new Map(buffers));
});
connection.onRequest("seapower/scenarioTerrain",async grid=>{
  await building;
  const reader=await maps?.reader(grid.terrain);
  if(grid.points)return reader?.heights(grid.points).catch(()=>undefined);
  return (grid.step?reader?.detail(grid):reader?.patch(grid))?.catch(()=>undefined);
});
// These small NTDS masks are optional. Their archive lookup must not block unit names.
connection.onRequest("seapower/scenarioIcons",async()=>{
  await building;
  const index=catalog;
  const file=index.preferred(index.paths.get("ui/minimap.ini")??[])[0]?.file;
  const ini=file&&await materials.readIni(file);
  const ntds=ini?.sections.find(s=>/^ntds$/i.test(s.name));
  const custom=/^false$/i.test(field(ntds,"usespriteatlas")?.value);
  const result:Record<string,string>={};
  await Promise.all(iconKeys.map(async key=>{
    const resource=custom&&field(ntds,key.replace("_",""))?.value;
    const png=await artwork(resource||"ui/minimap/minimap_icons/"+key,index,materials,stock).catch(()=>undefined);
    if(png)result[key]=png;
  }));
  return result;
});
connection.onRequest("seapower/scenarioUnitSource",async({name,source}:{name:string;source:string})=>{
  await building;
  const refs=catalog.units.get(name.toLowerCase())??[];
  return refs.find(({file})=>file.source+" / "+file.rel===source)?.file.uri;
});
connection.onRequest("seapower/scenarioEquipmentBatch",async({text,sections}:{text:string;sections:string[]})=>{
  await building;
  return equipmentBatch(parse(text),sections,catalog,materials);
});
connection.onRequest("seapower/scenarioCatalog",async({locale}:{locale?:string}={})=>{
  await building;
  const units=unitInfo(catalog,locale,await stock.starterLists().catch(()=>undefined));
  const fields=[...catalog.sections].flatMap(([group,schemas])=>{
    const schema=schemas.get("mission");
    return schema ? [[group,[...schema.keys.values()].map(k=>k.name)]] : [];
  });
  return {units,fields:Object.fromEntries(fields),presets:uniquePresets(catalog.presets)};
});
connection.onRequest("seapower/indexReady",async()=>{await building;return true;});
connection.onRequest("seapower/iniDiagnostics",async ({textDocument})=>{
  await building;
  const uri=textDocument.uri,doc=parsed.get(uri);
  if(!doc || !documents.get(uri) || indexes.excludes(fileURLToPath(uri))) return [];
  return checkIni(doc,uri,indexes,missing,meshes,stock,options.exportPrecision,materials);
});

async function publish(uri:string) {
  if(options?.pullDiagnostics) return;
  cancelGeometryCheck(uri);
  const document=documents.get(uri);
  if (!document) return;
  const index=indexes, rules=missing, doc=parsed.get(uri), version=document.version, precision=options?.exportPrecision;
  let issues=[];
  const excluded=uri.startsWith("file:") && index.excludes(fileURLToPath(uri));
  if (!excluded) {
    if (doc) issues=await checkIni(doc,uri,index,rules,meshes,stock,precision,materials,"defer");
    else if (/\.mat$/i.test(uri)) issues=unityPropertyDiagnostics(document.getText());
    else return;
  }
  const current=()=>precision===options?.exportPrecision && index===indexes && rules===missing && documents.get(uri)?.version===version && doc===parsed.get(uri);
  if (!current()) return;
  connection.sendDiagnostics({uri,version,diagnostics:issues});
  if (excluded || !doc?.sections.some(s=>/^models$/i.test(s.name))) return;
  // Do not block typing, basic diagnostics, or the first preview on geometry.
  const timer=setTimeout(async ()=>{
    const live=()=>current() && geometryPending.get(uri)===timer;
    try {
      await checkGeometry(doc,uri,index,meshes,stock,extra=>{
        if (!extra.length || !live()) return;
        issues=[...issues,...extra];
        connection.sendDiagnostics({uri,version,diagnostics:issues});
      },live,message=>connection.console.warn(message));
    } finally { if (geometryPending.get(uri)===timer) geometryPending.delete(uri); }
  },450);
  geometryPending.set(uri,timer);
}

// Revisit only files which had workspace diagnostics. Use the disk snapshot
// and yield between files so edits and newer index generations can interrupt.
async function recheckScanned(revision:number) {
  if (!scanned.size || revision!==scanRevision) return;
  const index=indexes,reader=new Materials(()=>undefined),models=new MeshFiles();
  for (const [key,previous] of scanned) {
    if (revision!==scanRevision) return;
    const {uri}=previous,file=fileURLToPath(uri);
    const text=index.excludes(file) ? undefined : await readFile(file,"utf8").catch(()=>undefined);
    const diagnostics=text===undefined ? [] : /\.mat$/i.test(file) ? unityPropertyDiagnostics(text)
      : await checkIni(parse(text),uri,index,missing,models,stock,options.exportPrecision,reader);
    if (revision!==scanRevision) return;
    if (scanned.get(key)!==previous) continue;
    if (!diagnostics.length) scanned.delete(key);
    else {
      scanned.set(key,{uri,diagnostics});
      if (!documents.all().some(d=>uriKey(d.uri)===key)) connection.sendDiagnostics({uri,diagnostics});
    }
  }
}

function indexStatus(value:import("./content-index").IndexStatus) {
  if (watchContent) void connection.sendNotification("seapower/indexStatus",value);
}

function refresh(paths?:string[]) {
  // Scan results can depend on any indexed file, even when their own INI
  // is untouched. Never restore a snapshot from a previous catalog on close.
  scanRevision++;
  if (scanned.size) {
    const opened=new Set(documents.all().map(doc=>uriKey(doc.uri)));
    for (const [key,result] of scanned) {
      if (result.diagnostics.length && !opened.has(key)) connection.sendDiagnostics({uri:result.uri,diagnostics:[]});
      result.diagnostics=[];
    }
    // Vanilla analysis uses an isolated catalog, separate from the workspace.
    if (lastScanScope!==false) scanned.clear();
  }
  changes.add(paths);
  if (!building) building = (async () => {
    const started=performance.now();
    let summary, last=-Infinity;
    const progress=(label:string,done?:number,total?:number)=>{
      const now=performance.now();
      if (now-last<200) return;
      last=now;
      indexStatus({stage:"working",label,done,total});
    };
    do {
      progress("Finding content");
      catalogCache.useChanges(changes.take());
      // Register before walking the catalog so a file arriving during a build
      // queues another pass. Include containers even before a mod exists.
      const parents=watchContent ? new Set<string>() : undefined;
      const content = await roots(options, folders, [...documentGames],parents);
      if (parents) {
        for (const root of content) parents.add(root.dir);
        void connection.sendNotification("seapower/contentRoots",[...parents]);
      }
      const local=folders.filter(f=>f.uri.startsWith("file:")).map(f=>fileURLToPath(f.uri));
      // Additional search roots such as Assets/Resources may be junctions outside the project.
      if (options.pullDiagnostics) {
        for (const {dir} of content) {
          const resolved=await realpath(dir).catch(()=>undefined);
          if (!resolved) continue;
          const relative=path.relative(local[0],resolved);
          if (relative===".." || relative.startsWith(".."+path.sep) || path.isAbsolute(relative))
            throw Error("A project search root resolves outside the MCP workspace.");
        }
      }
      const nextIndexes=await analysisIndexes(content,options,local[0],local,catalogCache,watchContent ? progress : undefined);
      const vanilla = content.find(r => r.source === "Vanilla");
      if (changes.pending) continue;
      const directory = vanilla && path.resolve(vanilla.dir, "../..");
      if (stock.directory !== directory) { stock.close(); stock.directory = directory; }
      maps=new ScenarioMaps(content,nextIndexes.full.mapFiles,file=>materials.readIni(file));
      catalogCache.scheduleSave();
      indexes=nextIndexes;
      void recheckScanned(scanRevision).catch(error=>connection.console.warn(String(error)));
      const next=catalog=indexes.full;
      invalidateNavigation();
      documents.all().forEach(doc=>void publish(doc.uri));
      const total = [...next.counts.values()].reduce((sum, count) => sum + count, 0);
      summary = "Indexed " + total + " INIs and " + next.units.size + " unit IDs.";
      if (next.skipped) summary += " Skipped " + next.skipped + " unreadable files.";
      const {pending,failed}=meshes.previewCache.resources.verification;
      if (pending || failed) connection.console.info("Preview verification: "+pending+" queued, "+failed+" failed since startup.");
      connection.console.info(summary);
      indexStatus({stage:"ready",files:total,units:next.units.size,skipped:next.skipped,
        duration:performance.now()-started,reused:catalogCache.hits,sources:[...next.counts]});
    } while (!summary);
    return summary;
  })().catch(error=>{
    indexStatus({stage:"failed",error:String(error)});
    throw error;
  }).finally(() => { building = undefined; });
  return building;
}

function discoverDocumentGame(uri: string) {
  if (options.imports?.onlyProject || options.gameDirectory || process.env.SEA_POWER_DIR) return;
  const game = containingGame(uri);
  if (!game || documentGames.has(game)) return;
  documentGames.add(game);
  if (stock.directory !== path.join(game,"Sea Power_Data")) return refresh();
}

connection.onInitialize(params => {
  const iniSelector={documentSelector:[{language:"seapower-ini"}]};
  const onType={firstTriggerCharacter:"\n",moreTriggerCharacter:["="]};
  const textFeatures=params.capabilities.textDocument;
  if (textFeatures?.formatting?.dynamicRegistration || textFeatures?.rangeFormatting?.dynamicRegistration ||
      textFeatures?.onTypeFormatting?.dynamicRegistration) {
    formatterRegistrations=BulkRegistration.create();
    if (textFeatures.formatting?.dynamicRegistration) formatterRegistrations.add(DocumentFormattingRequest.type,iniSelector);
    if (textFeatures.rangeFormatting?.dynamicRegistration) formatterRegistrations.add(DocumentRangeFormattingRequest.type,iniSelector);
    if (textFeatures.onTypeFormatting?.dynamicRegistration) formatterRegistrations.add(DocumentOnTypeFormattingRequest.type,{...iniSelector,...onType});
  }
  canRefreshLenses=!!params.capabilities.workspace?.codeLens?.refreshSupport;
  canRefreshHints = !!params.capabilities.workspace?.inlayHint?.refreshSupport;
  versionedEdits = !!params.capabilities.workspace?.workspaceEdit?.documentChanges;
  options = params.initializationOptions || {};
  watchContent=options.watchContent===true;
  missing=new MissingEntries(options.missingEntries);
  catalogCache=new CatalogCache(options.previewCacheDirectory);
  meshes.previewCache = new PreviewCache(options.previewCacheDirectory,options.previewCache);
  stock.previewCache=meshes.previewCache;
  folders = params.workspaceFolders || (params.rootUri ? [{ uri: params.rootUri }] : []);
  return { capabilities: { textDocumentSync: TextDocumentSyncKind.Incremental,
    completionProvider: { triggerCharacters: ["[", "=", "/", "!"] }, hoverProvider: true,
    definitionProvider: true, documentLinkProvider: {}, documentSymbolProvider: true, foldingRangeProvider: true, inlayHintProvider: true,
    referencesProvider:true,documentHighlightProvider:true,workspaceSymbolProvider:true,renameProvider:{prepareProvider:true},
    typeDefinitionProvider:iniSelector,implementationProvider:iniSelector,codeLensProvider:{resolveProvider:false},
    colorProvider:{documentSelector:[{language:"seapower-ini"},{scheme:"file",pattern:"**/*.[mM][aA][tT]"}]},
    signatureHelpProvider:{triggerCharacters:["=",",","|"]},selectionRangeProvider:iniSelector,
    documentFormattingProvider:!textFeatures?.formatting?.dynamicRegistration,
    documentRangeFormattingProvider:!textFeatures?.rangeFormatting?.dynamicRegistration,
    documentOnTypeFormattingProvider:textFeatures?.onTypeFormatting?.dynamicRegistration ? undefined : onType,
    codeActionProvider: { codeActionKinds: ["quickfix","refactor.rewrite"] } } };
});
connection.languages.inlayHint.on(({ textDocument, range }, token) => {
  const doc = parsed.get(textDocument.uri);
  if (!doc || options.unitHints === false) return [];
  return unitHints(doc, decodeURIComponent(new URL(textDocument.uri).pathname), range, async () => {
    await building;
    if (token.isCancellationRequested) return;
    const effective = await entityDocument(doc.lines.join("\n"), textDocument.uri, catalog, materials).catch(() => undefined);
    if (!effective) return;
    const performance = effective.sections.find(s => s.name.toLowerCase() === "performance");
    return performance?.keys.find(k => k.name.toLowerCase() === "rangeunits")?.value ?? "Nmi";
  });
});
connection.onNotification("seapower/unitHints", async (enabled: boolean) => {
  options.unitHints = enabled;
  if (canRefreshHints) await connection.languages.inlayHint.refresh();
});
connection.onCodeAction(async ({ textDocument, context, range }) => {
  if (textDocument.uri.startsWith("file:") && isReferenceLocked(fileURLToPath(textDocument.uri),options.workshopDirectories,options.referenceExceptions)) return [];
  const document = documents.get(textDocument.uri), doc = parsed.get(textDocument.uri);
  if (!document || !doc) return [];
  const rewrite=!context.only || context.only.some(k=>k==="refactor" || k==="refactor.rewrite");
  const move=rewrite && moveMainMesh(document,doc,range.start.line,versionedEdits);
  const reuseOnly=context.only?.includes(reuseKind);
  const replaceOnly=context.only?.includes(replaceKind);
  if (context.only && !context.only.includes("quickfix") && !reuseOnly && !replaceOnly) return move ? [move] : [];
  const lines=new Set(context.diagnostics.filter(d=>d.code===reuseCode).map(d=>d.range.start.line));
  if (reuseOnly) lines.add(range.start.line);
  const version=document.version, index=indexes;
  const wings=context.diagnostics.some(d=>d.code==="scenario-operations"&&/^\s*AllowedUnits\s*=/i.test(doc.lines[d.range.start.line]))?
    await launchWings(doc,index.checked,materials):undefined;
  const excluded=textDocument.uri.startsWith("file:") && index.excludes(fileURLToPath(textDocument.uri));
  const reuse=lines.size && !excluded && !replaceOnly ?
    reuseActions(document,doc,await meshReuse(doc,index.checked,meshes,stock),lines,versionedEdits) : [];
  const review=colliderActions(context.diagnostics,doc,textDocument.uri,version);
  const packed=stock?.directory && !index.excludes(path.join(stock.directory,"StreamingAssets","original")) ? stock : undefined;
  const replacement=!reuseOnly && !excluded && (replaceOnly || review.length) && range.start.line===range.end.line ?
    await replaceCollider(document,doc,range.start.line,index.checked,meshes,packed,versionedEdits) : undefined;
  if (index!==indexes || version!==document.version || doc!==parsed.get(textDocument.uri)) return [];
  if (reuseOnly) return reuse;
  if (replaceOnly) return replacement ? [replacement] : [];
  const start=document.offsetAt(range.start),end=document.offsetAt(range.end);
  const actions=context.diagnostics.filter(d=>{
    if (d.code!=="missing-reference") return true;
    const from=document.offsetAt(d.range.start),to=document.offsetAt(d.range.end);
    return start===end ? from<=start && start<=to : from<end && start<to;
  }).flatMap(diagnostic => diagnosticFixes(document,doc,indexes.checked,diagnostic,versionedEdits,wings));
  if (move && !actions.some(a=>a.title===move.title)) actions.push(move);
  // Missing counts can share a section header and offer the same bulk action.
  const offered=new Set<string>();
  const unique=actions.filter(action=>{
    if(!action.edit)return true;
    const key=JSON.stringify([action.title,action.edit]);
    if(offered.has(key))return false;
    offered.add(key);return true;
  });
  return [...reuse,...(replacement ? [replacement] : []),...review,...unique];
});
connection.onInitialized(() => {
  if (formatterRegistrations) void connection.client.register(formatterRegistrations).catch(error=>connection.console.error(String(error)));
  return refresh().catch(error => connection.console.error(String(error)));
});
connection.onNotification("seapower/missingEntries",(settings:MissingSettings)=>{
  options.missingEntries=settings;
  missing=new MissingEntries(settings);
  parsed.forEach((_,uri)=>publish(uri));
  if (lastScanScope!==undefined) void scan(lastScanScope).catch(error=>connection.console.warn(String(error)));
});
let kitCatalog:Catalog,kitAssets:KitAssets,kitInherited:KitTemplates;
function ensureKitAssets(index:Catalog) {
  if (kitCatalog!==index) {
    kitCatalog=index;
    quickAssemblies=undefined;
    kitAssets=new KitAssets(index,meshes,materials,stock);
    kitInherited=new KitTemplates(index,materials);
  }
  return kitAssets;
}
async function expandKitTemplates(index:Catalog,vanillaOnly:boolean,cancelled:()=>boolean) {
  const added=await kitInherited.expand(vanillaOnly,cancelled);
  // Inventory pages depend on the set of declared meshes at scan start.
  if (index===kitCatalog && added) kitAssets=new KitAssets(index,meshes,materials,stock);
}
let quickAssemblies:{assets:KitAssets;size:number;locale:string;find:ReturnType<typeof assemblyIndex>};
connection.onRequest("seapower/kitSearch",async ({query,saved,inventory,locale}:{query:string;saved:string[];inventory:boolean;locale?:string},token)=>{
  await building;
  const index=catalog;
  let assets=ensureKitAssets(index);
  const excluded=new Set(saved);
  const matches=()=>{
    const parts=index.kitParts;
    const lang=locale?.toLowerCase().split("-")[0] || "en";
    const folder="language_"+({zh:"cn",vi:"vn"}[lang] || lang);
    if (quickAssemblies?.assets!==assets || quickAssemblies.size!==parts.size || quickAssemblies.locale!==folder) {
      quickAssemblies={assets,size:parts.size,locale:folder,find:assemblyIndex(parts,p=>
        p.systems ? systemSearchLabels(p.systems,index,folder) : p.systemLabels??[])};
    }
    const groups=quickAssemblies.find(query);
    return [...groups,...kitMatches(parts,query,excluded,12-groups.length)];
  };
  if (!inventory || query.length<2) return matches();
  const cancelled=()=>token.isCancellationRequested || index!==catalog;
  await expandKitTemplates(index,false,cancelled);
  if (cancelled()) return [];
  assets=kitAssets;
  // Share the browser's incremental inventory. Never start a scan for an empty palette.
  for (let page=0;!token.isCancellationRequested && index===catalog && assets===kitAssets;page++) {
    const chunk=await assets.inventoryPage(page);
    if (!chunk.more) break;
  }
  return token.isCancellationRequested || index!==catalog ? [] : matches();
});
connection.onRequest("seapower/kitPreview",async ({id,mesh,donor,placement}:{id:string;mesh:string;donor:string;placement?:boolean},token)=>{
  await building;
  const index=catalog,assets=ensureKitAssets(index);
  if (id.startsWith("assembly:")) {
    const anchor=id.slice("assembly:".length);
    if (token.isCancellationRequested || !index.kitParts.has(anchor)) return null;
    if (placement) {
      const result=await assets.get({id:anchor,kind:"subassembly"});
      return !token.isCancellationRequested && index===catalog ? assemblyPlacement(result.members) ?? null : null;
    }
    const thumb=await assets.get({id:anchor,kind:"subassemblyThumbnail"});
    if (thumb.image || token.isCancellationRequested) return thumb.image;
    return (await assets.get({id:anchor,kind:"subassemblyGeometryThumbnail"})).image ?? null;
  }
  let part=index.kitParts.get(id);
  if (!part) part=[...index.kitParts.values()].find(p=>p.mesh===mesh && p.donor===donor);
  for (let page=0;!part && !token.isCancellationRequested && assets===kitAssets && index===catalog;page++) {
    const chunk=await assets.inventoryPage(page);
    part=index.kitParts.get(id);
    if (!chunk.more) break;
  }
  if (!part || token.isCancellationRequested || index!==catalog) return null;
  if (placement) return assets.get({id:part.id,kind:"geometry"});
  const painted=await assets.get({id:part.id,kind:"texturedThumbnail"});
  if (painted.image || token.isCancellationRequested) return painted.image;
  return (await assets.get({id:part.id,kind:"thumbnail"})).image ?? null;
});
// Resolve only the game path. This can finish while analysis builds the
// catalog and before stock.directory is available for ordinary requests.
connection.onRequest("seapower/kitStarter",async ()=>{
  const vanilla=(await roots(options,folders,[...documentGames])).find(r=>r.source==="Vanilla");
  if (!vanilla) return;
  const reader=new StockAssets();
  reader.directory=path.resolve(vanilla.dir,"../..");
  return reader.starterLists();
});
connection.onRequest("seapower/kitLibrary",async ({locale,vanillaOnly=false,saved=[],packed=false}:{locale:string;vanillaOnly?:boolean;saved?:string[];packed?:boolean},token)=>{
  // Cached cards can appear well before the first catalog is ready.
  // Only send progress while a browser is waiting for this pass.
  if (building && packed) {
    let last=0;
    const timer=setInterval(()=>{
      const done=catalogCache.hits+catalogCache.misses;
      if (token.isCancellationRequested || done===last) return;
      last=done;
      void connection.sendNotification("seapower/kitIndexProgress",done);
    },500);
    try { await building; } finally { clearInterval(timer); }
    if (token.isCancellationRequested) return [];
    void connection.sendNotification("seapower/kitIndexProgress",null);
  } else await building;
  const index=catalog;
  ensureKitAssets(index);
  await expandKitTemplates(index,vanillaOnly && !saved.length,()=>token.isCancellationRequested || index!==catalog);
  if (token.isCancellationRequested || index!==catalog) return [];
  const lang=locale?.toLowerCase().split("-")[0] || "en";
  const localeFolder="language_"+({zh:"cn",vi:"vn"}[lang] || lang);
  const savedDonors=new Set(saved.map(id=>index.kitParts.get(id)?.uri).filter(Boolean));
  const labels=new Map<string,Pick<KitPart,"nations"|"hullName"|"hullClass">>();
  function donorLabels(part:KitPart) {
    if (labels.has(part.uri)) return labels.get(part.uri);
    const dictionary=({"Vessels":"vessel_names","Aircraft":"aircraft_names","Ammunition":"ammunition_names","Land units":"land_units_names"})[part.family];
    if (!dictionary) return;
    const key=part.donor.toLowerCase();
    const local=index.cardDictionaries.get(localeFolder+"/"+dictionary)?.get(key);
    const fallback=index.cardDictionaries.get("language_en/"+dictionary)?.get(key);
    const companion=part.rel.replace(/\.ini$/i,part.family==="Aircraft"?"_squadrons.ini":"_variants.ini");
    const ref=index.paths.get(normalize(companion))?.[0];
    const codes=new Set([...(part.nations??[]),...(ref && index.kitNations.get(uriKey(ref.file.uri)) || [])]);
    const nations=[...codes].map(code=>index.cardDictionaries.get(localeFolder+"/nations")?.get("nations")?.get(code.toLowerCase()) ||
      index.cardDictionaries.get("language_en/nations")?.get("nations")?.get(code.toLowerCase()) || code);
    const result={nations,hullName:(local?.get("default") || fallback?.get("default"))?.split(",")[0],
      hullClass:(local?.get("type") || fallback?.get("type"))?.split(",").at(-1)?.trim()};
    labels.set(part.uri,result);
    return result;
  }
  const entries=[...index.kitParts.values()].filter(part=>!part.origin &&
    (!vanillaOnly || part.source==="Vanilla" || savedDonors.has(part.uri))).map(part=>{
    const names=donorLabels(part);
    if (!names) return part;
    const {systems,...entry}=part;
    if (part.source==="Vanilla" && part.assembly?.members[0]?.id===part.id) {
      const members=part.assembly.members.map(m=>index.kitParts.get(m.id));
      if (members.every(Boolean)) entry.assemblyDimensions=stockAssemblyDimensions(members,false);
    }
    const systemTags=systems && [...new Set(systems.flatMap(s=>s.tags))];
    const localized=new Set<string>();
    const systemLabels=systems && systemSearchLabels(systems,index,localeFolder,localized);
    const bindingSections=systems && [...new Set(systems.map(s=>s.names[0]))];
    return {...entry,systemTags,systemLabels,bindingSections,localizedNames:localized.size?[...localized]:undefined,...names};
  });
  return packed ? packLibrary(entries) : entries;
});
connection.onRequest("seapower/kitInventory",async ({page=0,vanillaOnly,saved=[]}:{page?:number;vanillaOnly?:boolean;saved?:string[]})=>{
  await building;
  if (kitCatalog!==catalog || !kitAssets) return {groups:[],metrics:{}};
  const {entries,metrics,more,progress}=await kitAssets.inventoryPage(page);
  if (vanillaOnly) {
    const keep=new Set(saved);
    const visible=(p:KitPart)=>p?.source==="Vanilla" || keep.has(p?.id);
    const subset:typeof metrics={};
    for (const id in metrics) if (visible(kitCatalog.kitParts.get(id))) subset[id]=metrics[id];
    return {...packInventory(entries.filter(visible),subset),more,progress};
  }
  return {...packInventory(entries,metrics),more,progress};
});
connection.onRequest("seapower/kitMembers",async ({id,hull}:{id:string;hull:boolean},token)=>{
  const part=catalog.kitParts.get(id);
  if (!part || !kitAssets || kitCatalog!==catalog) return [];
  const owners=hull ? kitAssets.owners(part.uri) : [part];
  return kitAssets.members(owners,()=>token.isCancellationRequested);
});
connection.onRequest("seapower/kitAppearance",async ({id,appearance}:{id:string;appearance?:string})=>{
  const index=catalog,part=index.kitParts.get(id);
  const file=part && index.filesByUri.get(uriKey(part.uri));
  const doc=file && await materials.readIni(file);
  if (!doc) return {};
  const selection=await selectEntity({uri:file.uri,text:doc.lines.join("\n"),appearance},index,materials);
  const overrides:Record<string,{texture:string;opaque:boolean}>={};
  if (selection.appearances.length) {
    const parts=kitCatalog===index && kitAssets ? kitAssets.owners(file.uri) : [];
    const hull=parts.find(p=>p.role==="Body")?.material.toLowerCase();
    for (const p of parts) {
      const opaque=!!hull && p.material.toLowerCase()===hull;
      const texture=paintTexture(selection.paint,p.section.toLowerCase(),opaque);
      if (texture) overrides[p.id]={texture,opaque};
    }
  }
  return {appearances:selection.appearances,appearance:selection.appearance,overrides};
});
const thumbnailTimings=new ThumbnailTimings();
async function kitAssembly(id:string,token:import("vscode-languageserver").CancellationToken,progress?:ThumbnailProgress) {
  const index=catalog,part=index.kitParts.get(id);
  if (!part) return;
  const file=index.filesByUri.get(uriKey(part.uri));
  const source=await materials.readIni(file);
  if (!source || token.isCancellationRequested) return;
  const doc=await entityDocument(source.lines.join("\n"),file.uri,index,materials);
  const abort=new AbortController(),cancel=token.onCancellationRequested(()=>abort.abort());
  try {
    const sources=await entityResourceSources(doc,part.uri,index,{},options.blenderPath);
    const {paint}=await selectEntity({uri:part.uri,text:source.lines.join("\n")},index,materials);
    const onGeometry=progress && kitAssets.geometryProgress(part,paint,progress);
    const scene=await entityAssets(doc,part.uri,index,meshes,materials,stock,paint,sources,abort.signal,undefined,undefined,"kitbash",onGeometry);
    return {scene,paint};
  } finally {cancel.dispose();}
}
connection.onRequest("seapower/kitHull",async ({id}:{id:string},token)=>(await kitAssets?.assembly(id,()=>kitAssembly(id,token)))?.scene);
connection.onRequest("seapower/kitAsset",async (request:KitAssetRequest,token)=>{
  await building;
  if (token.isCancellationRequested) return {};
  const part=catalog.kitParts.get(request.id);
  if (kitCatalog!==catalog || !kitAssets) return {error:"Reload the library to see the updated index."};
  const {kind,panel,ticket}=request;
  const body=part?.role==="Body" && ["thumbnail","texturedThumbnail"].includes(kind);
  const paint=kind==="texturedThumbnail" || kind==="subassemblyThumbnail";
  const family=body?"body":kind.startsWith("subassembly")?"assembly":"mesh";
  const progress=panel && Number.isSafeInteger(ticket) && /thumbnail$/i.test(kind) ?
    thumbnailTimings.start(family,paint,update=>{
      if (!token.isCancellationRequested) void connection.sendNotification("seapower/thumbnailProgress",{panel,ticket,...update});
    }) : undefined;
  const result=body ?
    await kitAssets.assemblyThumbnail(part,paint,()=>kitAssembly(part.id,token,paint?undefined:progress),()=>token.isCancellationRequested,progress) :
    await kitAssets.get(request,progress);
  if (!token.isCancellationRequested && result.image) progress?.finish();
  return result;
});
connection.onRequest("seapower/formSuggestions",async ({uri,text,line})=>{
  await building;
  return formSuggestions(catalog,uri,parse(text),line);
});
connection.onRequest("seapower/meshMaterials", async ({uri,entries}:{uri:string;entries:[string,MeshMaterial][]}) => {
  await building;
  const images = new Map<string,Promise<string>>();
  return Promise.all(entries.map(async ([name,assignment]) => {
    const key = JSON.stringify(assignment);
    if (!images.has(key)) images.set(key,(async () => {
      const doc = parse("[Part]\n"+Object.entries(assignment).map(([k,v])=>k+"="+v).join("\n"));
      const material = field(doc.sections[0],"material");
      if (!material?.value) return "";
      const {image} = await partDiffuse(material,doc,uri,catalog,materials,stock);
      return image ? "data:image/png;base64,"+PNG.sync.write(image).toString("base64") : "";
    })());
    return [name,await images.get(key)];
  }));
});
connection.onRequest("seapower/materialPreview", async ({uri,text}: {uri:string;text?:string}) => {
  await discoverDocumentGame(uri);
  await building;
  const full = fileURLToPath(uri);
  const file = catalog.filesByUri.get(uriKey(uri)) ?? {uri,full,rel:path.basename(full)};
  return materials.preview(file,catalog,true,true,text);
});
// Share one lazy reverse index across cards for the current catalog and open buffers.
connection.onRequest("seapower/weaponAircraft",async ({id}:{id:string},token)=>{
  await building;
  const version=compatibilityVersion;
  const request=compatibility ??= weaponAircraft(catalog,materials,()=>version!==compatibilityVersion);
  try {
    const matches=await request;
    if (token.isCancellationRequested) return [];
    if (!matches || request!==compatibility) throw Error("Aircraft definitions changed. Reopen the list to refresh.");
    return matches.get(id.toLowerCase()) ?? [];
  } catch(error) {
    if (request===compatibility) compatibility=undefined;
    throw error;
  }
});
connection.onRequest("seapower/entityPreview", async (request: PreviewRequest, token) => {
  await discoverDocumentGame(request.uri);
  await building;
  if (request.card) return unitCard(request,catalog,materials,stock);
  const dependencies=new Set<string>();
  const progress=new ProgressType<EntityProgress>();
  const watch=(uri:string)=>{
    if (dependencies.has(uri)) return;
    dependencies.add(uri);
    if (request.progressToken && !token.isCancellationRequested)
      void connection.sendProgress(progress,request.progressToken,{kind:"watch",uri}).catch(error=>connection.console.warn(String(error)));
  };
  const selecting=request.streamChoices && request.render && request.progressToken;
  const stage=selecting ? async (message:string)=>{
    if (!token.isCancellationRequested) await connection.sendProgress(progress,request.progressToken,{kind:"resolving",message});
  } : undefined;
  await stage?.("Resolving entity and variant…");
  const reader=request.render ? materials.forPreview(watch,meshes.previewCache,!!request.progressToken) : materials;
  const {sourceText,sourceUri,paint,...choices} = await selectEntity(request,catalog,reader);
  if (!sourceText) {
    if (request.scenarioPreview) return;
    if (!request.render) return {...choices,modelSources:[]};
    if (selecting && !token.isCancellationRequested)
      await connection.sendProgress(progress,request.progressToken,{kind:"choices",choices:{...choices,modelSources:[]}});
    throw Error("Missing model definition for "+choices.entities.find(e=>e.id === choices.entity)?.label);
  }
  if(token.isCancellationRequested)return;
  const copies=request.scenarioPreview==="picture"?[]:undefined;
  const doc = await entityDocument(sourceText,sourceUri,catalog,reader,undefined,copies);
  if(token.isCancellationRequested)return;
  if(copies&&request.shotUnit)return unitProfile(request.shotUnit.toLowerCase(),choices.appearance||request.appearance,copies,catalog,materials,stock);
  const target=request.render && !request.scenarioPreview && kitTarget(doc,sourceUri,request.uri);
  const loadouts=aircraftLoadouts(doc);
  const loadout=loadouts.find(c=>c.id.toLowerCase()===(request.loadout || "").toLowerCase())?.id ?? "";
  const loadoutWarnings=request.render && loadout ? await applyAircraftLoadout(doc,loadout,catalog,reader) : [];
  await stage?.("Resolving model sources…");
  const sources = await entityResourceSources(doc,sourceUri,catalog,request.modelSources,options.blenderPath);
  const menu={...choices,loadout,loadouts,modelSources:sources.choices};
  if (!request.render) return menu;
  if (selecting && !token.isCancellationRequested)
    await connection.sendProgress(progress,request.progressToken,{kind:"choices",choices:menu});
  const abort = new AbortController();
  const listener = token.onCancellationRequested(()=>abort.abort());
  if (token.isCancellationRequested) abort.abort();
  try {
    const known = new Set(request.knownAssets);
    const send = request.progressToken && (async (chunk:EntityChunk)=>{
      abort.signal.throwIfAborted();
      await connection.sendProgress(progress,request.progressToken,reusePreviewAsset(chunk,known));
    });
    await stage?.("Reading model hierarchy…");
    const scene = await entityAssets(doc,sourceUri,catalog,meshes,reader,stock,paint,sources,abort.signal,send || undefined,watch,request.scenarioPreview==="model"?"scenario":undefined,undefined,request.checkLods,stage);
    scene.warnings.push(...loadoutWarnings);
    return send ? {...scene,kitTarget:target,geometry:[],textures:[],dependencies:[...dependencies]} : scene;
  }
  finally { listener.dispose(); }
});
connection.onRequest("seapower/indexFiles",async (source:string)=>{
  if (!watchContent || typeof source!=="string") return [];
  await building;
  return [...catalog.filesByUri.values()].filter(file=>file.source===source && /\.ini$/i.test(file.rel))
    .map(({uri,rel})=>({uri,rel})).sort((a,b)=>a.rel.localeCompare(b.rel));
});
connection.onRequest("seapower/rebuild", params => {
  if (params) {
    if (JSON.stringify(options.imports)!==JSON.stringify(params.options.imports) || JSON.stringify(folders.map(f=>f.uri))!==JSON.stringify(params.folders.map(f=>f.uri))) {
      lastScanScope = undefined;
    }
    options = params.options; folders = params.folders; missing=new MissingEntries(options.missingEntries);
  }
  return refresh(params?.changed);
});
connection.onRequest("seapower/importUsage",async ({project,donors}:{project:string;donors:string[]},token)=>{
  await building;
  const selected=indexes;
  return importUsage(project,donors,selected.checked,materials,meshes,parsed.keys(),()=>token.isCancellationRequested || selected!==indexes);
});
connection.onRequest("seapower/detectedDllMods",async ()=>{
  await building;
  return [...new Set(indexes.checked.dllMods.files.values())];
});
connection.onRequest("seapower/importData",async ({project,donors}:{project:string;donors:string[]})=>{
  await building;
  return importData(project,donors,catalog);
});
let lastScanScope: boolean | undefined;
connection.onNotification("seapower/exportPrecision", (precision: number) => {
  options.exportPrecision = precision;
  parsed.forEach((_,uri) => void publish(uri));
  if (lastScanScope !== undefined) void scan(lastScanScope).catch(error=>connection.console.warn(String(error)));
});
connection.onRequest("seapower/analyze", ({vanilla,progressToken}: {vanilla:boolean;progressToken?:string},token)=>scan(vanilla,token,progressToken));
async function scan(vanilla:boolean, token?: {isCancellationRequested:boolean},progressToken?:string) {
  lastScanScope = vanilla;
  await building;
  const revision = ++scanRevision;
  const cancelled = () => token?.isCancellationRequested || revision !== scanRevision;
  const targets = vanilla ? ["--vanilla"] : folders.filter(f=>f.uri.startsWith("file:")).map(f=>fileURLToPath(f.uri));
  const next = new Map<string, PublishDiagnosticsParams>();
  const type=new ProgressType<string>();
  let last=-Infinity;
  const progress=(label:string,done?:number,total?:number)=>{
    const now=performance.now();
    if (cancelled() || now-last<250) return;
    last=now;
    const prefix=total ? done+" / "+total+" · " : done!==undefined ? done+" checked · " : "";
    void connection.sendProgress(type,progressToken,prefix+label).catch(e=>connection.console.warn(String(e)));
  };
  const {summary} = await analyze(targets, options, (file, diagnostics) => {
    const uri=pathToFileURL(file).href;
    next.set(uriKey(uri),{uri,diagnostics});
  }, cancelled,indexes,stock,progressToken ? progress : undefined);
  if (cancelled()) return;
  if (options.pullDiagnostics) return {summary,issues:[...next.values()].flatMap(({uri,diagnostics})=>
    diagnostics.map(({range,severity,code,message})=>({uri,range,severity,code,message})))};
  const opened = new Set(documents.all().map(doc=>uriKey(doc.uri)));
  for (const [key,{uri}] of scanned) if (!next.has(key) && !opened.has(key)) connection.sendDiagnostics({uri,diagnostics:[]});
  for (const [key,result] of next) if (!opened.has(key)) connection.sendDiagnostics(result);
  scanned = next;
  return summary;
}
documents.onDidOpen(({document}) => {
  void discoverDocumentGame(document.uri)?.catch(error=>connection.console.error(String(error)));
});
documents.onDidSave(({document}) => scanned.delete(uriKey(document.uri)));
// Unsaved mission edits can change the outcome of an open campaign.
function refreshCampaigns(changed:string) {
  if(!changed.startsWith("file:"))return;
  const filename=path.basename(fileURLToPath(changed)).toLowerCase();
  for(const [uri,doc] of parsed) {
    if(uri!==changed&&/\/campaign\.ini$/i.test(uri)&&doc.entries.some(k=>
        /^missionfile$/i.test(k.name)&&path.posix.basename(normalize(k.value))===filename))void publish(uri);
  }
}
function refreshObjUsers(key:string) {
  for (const [uri,doc] of parsed) {
    const models=doc.sections.find(s=>/^models$/i.test(s.name));
    if (models && doc.sections.some(s=>modelResources(s,models).some(r=>r.ext===".obj" &&
      resourceFiles(indexes.checked,r).some(ref=>uriKey(ref.file.uri)===key)))) void publish(uri);
  }
}
documents.onDidChangeContent(({ document }) => {
  if (/\.mat$/i.test(document.uri)) {
    void publish(document.uri);
    return;
  }
  if (document.languageId === "wavefront-obj") {
    openModels.set(uriKey(document.uri), document);
    refreshObjUsers(uriKey(document.uri));
    return;
  }
  parsed.set(document.uri, parse(document.getText()));
  refreshCampaigns(document.uri);
  invalidateNavigation();
  publish(document.uri);
});
documents.onDidClose(({ document }) => {
  cancelGeometryCheck(document.uri);
  if (document.languageId === "wavefront-obj") {
    const key = uriKey(document.uri);
    if (openModels.get(key) === document) openModels.delete(key);
    refreshObjUsers(key);
    return;
  }
  parsed.delete(document.uri);
  refreshCampaigns(document.uri);
  invalidateNavigation();
  connection.sendDiagnostics({ uri: document.uri, diagnostics: scanned.get(uriKey(document.uri))?.diagnostics || [] });
});

async function context(params) {
  await building;
  const uri = params.textDocument.uri;
  const doc = parsed.get(uri);
  return doc && inspect(doc, uri, params.position, catalog);
}
async function meshAt(params) {
  const uri = params.textDocument.uri;
  const doc = parsed.get(uri);
  const { line, character } = params.position;
  const entry = doc?.entries.find(e => e.line === line);
  if (!entry || /\.(obj|fbx)$/i.test(entry.value) || character < entry.valueStart || character > entry.valueStart + entry.value.length || !isMesh(entry, meshColliderSections(doc))) return;
  await building;
  return meshes.resolve(doc, uri, entry, catalog);
}
async function navigationMesh(params) {
  const uri=params.textDocument.uri, obj=openModels.get(uriKey(uri));
  if (obj) {
    const {line,character}=params.position;
    const raw=obj.getText({start:{line,character:0},end:{line:line+1,character:0}}).trimEnd();
    const name=objectHeader.exec(raw)?.[1];
    const start=name ? raw.indexOf(name,raw.indexOf("o")+1) : -1;
    if (start>=0 && character>=start && character<=start+name.length)
      return {name,line,start,file:catalog.filesByUri.get(uriKey(uri)) ?? {uri,rel:uri,source:"Document"}};
    return;
  }
  const refs=catalog.preferred(await meshAt(params) ?? []);
  if (refs.length===1) return refs[0];
}
let lastArea:{key:string; catalog:Catalog; files:string[]; stamps:string; values:AreaValues};
async function assetStamps(files:string[]) {
  return JSON.stringify(await Promise.all(files.map(async uri=>{
    const s=await stat(fileURLToPath(uri)).catch(()=>undefined);
    return [s?.size,s?.mtimeMs,s?.ctimeMs,openModels.get(uriKey(uri))?.version];
  })));
}
async function estimatedAreas(uri:string,text:string,signal:AbortSignal) {
  await building;
  const index=catalog;
  const doc=await entityDocument(text,uri,index,materials);
  if (!doc.sections.some(s=>/^models$/i.test(s.name))) return;
  const key=JSON.stringify([uri,doc.sections.filter(s=>!/^general$/i.test(s.name)).map(s=>[s.name,s.keys.map(k=>[k.name,k.value])])]);
  const cached=lastArea;
  if (cached?.catalog===index && cached.key===key && cached.stamps===await assetStamps(cached.files)) return cached.values;
  signal.throwIfAborted();
  const sources=await entityResourceSources(doc,uri,index,{},options.blenderPath);
  const files=new Set<string>();
  if (stock.directory) for (const file of ["resources.assets","resources.assets.resS","globalgamemanagers"])
    files.add(pathToFileURL(path.join(stock.directory,file)).href);
  const scene=await entityAssets(doc,uri,index,meshes,materials,stock,{},sources,signal,undefined,file=>files.add(file),"silhouette");
  signal.throwIfAborted();
  const values=measureSilhouette(scene);
  const dependencies=[...files];
  if (values && !dependencies.some(file=>/\.blend$/i.test(file)))
    lastArea={key,catalog:index,files:dependencies,stamps:await assetStamps(dependencies),values};
  return values;
}
connection.onRequest("seapower/areaEstimates",async ({uri,text},token)=>{
  const stop=new AbortController(), listener=token.onCancellationRequested(()=>stop.abort());
  try {return await estimatedAreas(uri,text,stop.signal) ?? null;}
  finally {listener.dispose();}
});
async function completeAt(uri:string,doc:ReturnType<typeof parse>,position:{line:number;character:number},signal?:AbortSignal) {
  const entry = doc?.entries.find(e => e.line === position.line);
  if (signal && entry && !entry.value && isSilhouetteArea(entry.section?.name,entry.name) &&
      position.character>=entry.valueStart && /^\s*$/.test(doc.lines[entry.line].slice(entry.valueStart,position.character))) {
    const areas=await estimatedAreas(uri,doc.lines.join("\n"),signal).catch(()=>undefined);
    const value=areas?.[entry.name.toLowerCase()];
    if (value && !signal.aborted) return [{label:value,kind:12,detail:"Estimated silhouette area (m²)",sortText:"0",
      preselect:true,textEdit:{range:{start:position,end:position},newText:value}}];
  }
  if (entry && /^resourcesmaterialfolder$/i.test(entry.name) && position.character > doc.lines[entry.line].indexOf("=")) {
    return catalog.materialFolders.complete(entry,position.character);
  }
  const info = doc && inspect(doc,uri,position,catalog,missing);
  if (entry && isMesh(entry, meshColliderSections(doc)) && position.character >= entry.valueStart &&
      position.character <= entry.valueStart + entry.value.length) {
    const refs = await meshes.resolve(doc, uri, entry, catalog, undefined, undefined, true);
    const byModel = new Map<string, MeshTags>();
    const items = refs.map(r => {
      if (!byModel.has(r.file.full)) {
        try { byModel.set(r.file.full, readMeshTags(r.file.full)); }
        catch { byModel.set(r.file.full, new Map()); }
      }
      return {...r, sortText:(colliderType(byModel.get(r.file.full), r.object.meshName, r.name) ? "0" : "1") + r.name.toLowerCase()};
    })
      .sort((a,b) => a.sortText.localeCompare(b.sortText));
    return completions({ raw: doc.lines[entry.line], start: entry.valueStart, end: entry.valueStart + entry.value.length,
      kind: 18, suffix: "", items }, position);
  }
  return completions(info, position);
}
connection.onCompletion(async (p,token)=>{
  const doc=parsed.get(p.textDocument.uri);
  const starter=doc && campaignStarter(p.textDocument.uri,doc);
  if (starter) return [starter];
  await building;
  const stop=new AbortController(),listener=token.onCancellationRequested(()=>stop.abort());
  try {return await completeAt(p.textDocument.uri,parsed.get(p.textDocument.uri),p.position,stop.signal);}
  finally {listener.dispose();}
});
connection.onRequest("seapower/formValues",async (request:FormValueRequest)=>{
  await building;
  return formValues(request,catalog,async (uri,doc,position)=>{
    const result=await completeAt(uri,doc,position);
    return (Array.isArray(result) ? result : result.items).map(item=>item.label);
  });
});
connection.onDefinition(async p => {
  const refs = await meshAt(p) ?? exact(await context(p));
  return catalog.preferred(refs.filter(ref=>ref.file)).map(location);
});
connection.onFoldingRanges(p => {
  const obj = openModels.get(uriKey(p.textDocument.uri));
  if (!obj) {
    const doc=parsed.get(p.textDocument.uri);
    return doc ? iniFolds(doc.lines,doc) : [];
  }
  const lines = obj.getText().split(/\r\n|\r|\n/);
  return objFolds({ lineCount: lines.length, lineAt: i => ({ text: lines[i] }) });
});
connection.onDocumentLinks(async p => {
  await building;
  const uri = p.textDocument.uri, doc = parsed.get(uri);
  if (!doc) return [];
  const links = documentLinks(doc, uri, catalog);
  const ctx = referenceContext(doc, uri, catalog), models = new Map();
  for (const entry of doc.entries.filter(e => isMesh(e, ctx.meshColliders))) {
    const refs = catalog.preferred(await meshes.resolve(doc, uri, entry, catalog, ctx, models));
    if (refs.length !== 1) continue;
    const ref = refs[0];
    links.push({ range: { start: { line: entry.line, character: entry.valueStart },
      end: { line: entry.line, character: entry.valueStart + entry.value.length } },
      target: /\.fbx$/i.test(ref.file.rel) ? ref.file.uri : ref.file.uri + "#L" + (ref.line + 1) + "," + (ref.start + 1), tooltip: "Open mesh " + ref.name });
  }
  return links;
});
async function objectHover(file, model, object, doc?, uri?, entry?) {
  if (options.imagePreviews === false) return { contents: { kind: "plaintext" as const, value: object.name + " � " + object.faces.length + " faces" } };
  let material;
  function assigned(document, id, mesh) {
    const key = /^resourcesmesh$/i.test(mesh.name) ? "resourcesmaterial" : "material";
    const field = mesh.section?.keys.find(e => e.name.toLowerCase() === key);
    if (!field?.value) return;
    return {document,id,field};
  }
  if (entry) material = assigned(doc, uri, entry);
  if (!material && file) {
    const name = file.rel.split("/").pop().toLowerCase();
    for (const owner of catalog.objOwners.get(name) || []) {
      const candidate = await materials.readIni(owner);
      for (const e of candidate?.entries || []) {
        if (!/^(resourcesmesh|mesh)$/i.test(e.name) || e.value !== object.name) continue;
        const refs = await meshes.resolve(candidate, owner.uri, e, catalog);
        if (refs.some(r => uriKey(r.file.uri) === uriKey(file.uri))) material = assigned(candidate, owner.uri, e);
        if (material) break;
      }
      if (material) break;
    }
  }
  const textures = new Map();
  const diffuse = material && (await partDiffuse(material.field,material.document,material.id,catalog,materials,stock)).image;
  if (!diffuse) return meshHover(model,object,await materials.objTextures(file,model,object,catalog));
  textures.set("",diffuse);
  return meshHover(model, object, textures);
}

connection.onHover(async (p,token) => {
  const uri = p.textDocument.uri;
  const obj = openModels.get(uriKey(uri));
  if (obj) {
    const { line, character } = p.position;
    const raw = obj.getText({ start: { line, character: 0 }, end: { line: line + 1, character: 0 } }).trimEnd();
    const header = objectHeader.exec(raw);
    if (!header || character > raw.split("#", 1)[0].trimEnd().length) return null;
    const model = await meshes.model({ uri });
    const object = model?.objects.find(o => o.line === line);
    if (!object) return null;
    await building;
    return objectHover(catalog.filesByUri.get(uriKey(uri)), model, object);
  }
  const doc=parsed.get(uri),{line,character}=p.position;
  if (!doc) return null;
  const entry=doc.entries.find(e=>e.line===line);
  const overKey=entry && character>=entry.start && character<=entry.start+entry.name.length;
  const overValue=entry && character>=entry.valueStart && character<=entry.valueStart+entry.value.length;
  if ((overKey || overValue) && entry.section && arcField.test(entry.name)) {
    let section=entry.section;
    if (doc.modifiers.length) {
      await building;
      const effective=await entityDocument(doc.lines.join("\n"),uri,catalog,materials).catch(()=>doc);
      section=effective.sections.find(s=>s.name.toLowerCase()===section.name.toLowerCase()) ?? section;
    }
    if (entry.name.toLowerCase()==="viewarcs") {
      let definition=section;
      if (/^sensorsystem\d+$/i.test(section.name)) {
        definition=undefined;
        if (/^radar$/i.test(field(section,"type")?.value ?? "")) {
          await building;
          const name=field(section,"systemname")?.value.toLowerCase();
          const file=catalog.ordered(catalog.references.get("sensors")?.get(name) ?? [])[0]?.file;
          if (file) definition=(await readEntityDefinition(file,catalog,materials))?.sections.find(s=>s.name.toLowerCase()===name);
        }
      }
      return sensorArcHover(section,options.imagePreviews!==false,searchRadarRpm(definition),options.gameSettings ?? manualDefaults);
    }
    return arcHover(section,options.imagePreviews!==false);
  }
  const emitter=(overKey || overValue) && /^particles$/i.test(entry.section?.name) ? particleField(entry.name) : undefined;
  if (overKey && !emitter) return propertyDetails(doc,uri,entry,catalog);
  let header=emitter ? entry.section : doc.sections.find(s=>s.line===line && character>=s.start-1 && character<=s.start+s.name.length);
  if (overValue && (isSystemAssociation(entry.name) || missionLink.test(entry.name) || /^(?:mount|parent|submodel\d+|associated(?:elevators|launchpoints|recoverypoints))$/i.test(entry.name) ||
      /^submodels$/i.test(entry.section?.name))) {
    await building;
    const target=symbolsIndex().at(uri,p.position)?.ref;
    if (target && uriKey(target.file.uri)===uriKey(uri)) header=doc.sections.find(s=>s.line===target.line);
  }
  const id=header?.name.toLowerCase();
  if (header && hasSectionPreview(header)) {
    await building;
    const effective=await entityDocument(doc.lines.join("\n"),uri,catalog,materials).catch(()=>doc);
    const section=effective.sections.find(s=>s.name.toLowerCase()===id) ?? header;
    const link=options.flightHoverLink && uri.startsWith("file:") && flightSection.test(id) ?
      "[Open in Flight view](command:seapower-ini.openFlightSection?"+encodeURIComponent(JSON.stringify([uri,id]))+")" : undefined;
    const describe=(image?:string,stats?:string)=>{
      if (emitter) return markdown([sectionHeading(section),iniCode(emitter+"="+(field(section,emitter.toLowerCase())?.value ?? "")),image,stats].filter(Boolean).join("\n\n"));
      const [heading,...rows]=sectionDetails(effective,section,!!image).split("\n");
      return markdown([heading.trimEnd(),image,stats ?? rows.join("\n"),link].filter(Boolean).join("\n\n"));
    };
    if (options.imagePreviews===false || !effective.sections.some(s=>/^models$/i.test(s.name))) return describe();
    const stop=new AbortController(),listener=token.onCancellationRequested(()=>stop.abort());
    try {
      if (token.isCancellationRequested) return null;
      const sources=await entityResourceSources(effective,uri,catalog,{},options.blenderPath);
      const targets=sectionTargets(effective,section);
      targets.emitter=emitter;
      const scene=await entityAssets(effective,uri,catalog,meshes,materials,stock,{},sources,stop.signal,undefined,undefined,targets);
      stop.signal.throwIfAborted();
      const stats=scene.particles?.map(p=>emitter ? particleDetails(p) : iniCode(p.name)+" · "+particleDetails(p)).join("\n\n");
      return describe(sectionImage(scene,targets),stats || undefined);
    } catch(error) {
      if (stop.signal.aborted) return null;
      connection.console.warn("Section preview ["+section.name+"]: "+error.message);
    } finally {listener.dispose();}
    return describe();
  }
  const refsToMesh = await meshAt(p);
  const packedHover=(entry,scope?:string)=>stockHover(stock,materials,doc,uri,entry,catalog,options.imagePreviews!==false,scope);
  async function meshPreview(refs,entry) {
    const models=doc.sections.find(s=>/^models$/i.test(s.name));
    for (const r of modelResources(entry.section,models)) {
      const files=resourceFiles(catalog,r);
      const ref=refs.find(ref=>files.some(f=>f.file.uri===ref.file.uri));
      const hover=await catalog.withPacked(ref?.file,()=>objectHover(ref.file,ref.model,ref.object,doc,uri,entry),
        async()=>r.ext===".obj" && files.length ? undefined : packedHover(entry,r.stem));
      if (hover) return hover;
      if (!files.length && await stock.read("MeshExists",entry.value,r.stem)) return;
    }
  }
  if (refsToMesh) {
    return await meshPreview(refsToMesh,entry) ??
      { contents: { kind: "plaintext" as const, value: "No OBJ object declaration was found for " + entry.value + "." } };
  }
  const collider = doc && colliderSection(doc, p.position, entry);
  if (collider) {
    const shape = primitiveHover(collider, options.imagePreviews !== false);
    if (shape) return shape;
    const field = collider.keys.find(k => /^collider$/i.test(k.name));
    await building;
    const refs = await meshes.resolve(doc, uri, field, catalog);
    if (field) return await meshPreview(refs,field) ?? { contents: { kind: "plaintext" as const, value: "No OBJ geometry was found for collider " + field.value + "." } };
  }
  if (entry && p.position.character >= entry.valueStart && p.position.character <= entry.valueStart + entry.value.length) {
    await building;
    const file = materials.materialFile(entry, doc, uri, catalog);
    if (file) return catalog.withPacked(file,()=>materials.hover(file,catalog,options.imagePreviews !== false),()=>packedHover(entry));
    if (/^textures$/i.test(entry.section?.name || "")) {
      const loose = exact(await context(p))[0]?.file;
      if (loose) return catalog.withPacked(loose,async()=>{
        const image = options.imagePreviews !== false && await materials.texture(loose);
        return image ? {contents:{kind:"markdown",value:imageMarkdown("Texture",resize(image,256))}} :
          {contents:{kind:"plaintext",value:loose.rel}};
      },()=>packedHover(entry));
    }
    const packed = await stockHover(stock,materials,doc,uri,entry,catalog,options.imagePreviews !== false);
    if (packed) return packed;
  }
  if (header) return markdown(sectionDetails(doc,header));
  const refs = exact(await context(p));
  if (!refs.length) return overValue ? propertyDetails(doc,uri,entry,catalog) : null;
  const first = refs[0];
  const lines = [first.name + (first.example ? "=" + first.example : ""), ...refs.map(ref => ref.detail || source(ref))];
  return { contents: { kind: "plaintext" as const, value: lines.join("\n") } };
});
connection.onDocumentSymbol(p => {
  const doc = parsed.get(p.textDocument.uri);
  return doc ? symbols(doc) : [];
});
connection.onWorkspaceSymbol(async ({query},token)=>{
  await building;
  return symbolsIndex().workspace(query,()=>token.isCancellationRequested);
});
connection.onTypeDefinition(async ({textDocument,position})=>{
  await building;
  return symbolsIndex().typeDefinitions(textDocument.uri,position);
});
connection.onImplementation(async ({textDocument,position})=>{
  await building;
  return symbolsIndex().implementations(textDocument.uri,position);
});
connection.onSignatureHelp(({textDocument,position})=>{
  const doc=parsed.get(textDocument.uri);
  return doc ? signature(doc,textDocument.uri,position,catalog) : null;
});
connection.onSelectionRanges(({textDocument,positions})=>{
  const doc=parsed.get(textDocument.uri);
  return doc ? selectionRanges(doc,positions) : [];
});
connection.onCodeLens(async ({textDocument},token)=>{
  await building;
  return symbolsIndex().sectionLenses(textDocument.uri,()=>token.isCancellationRequested);
});
connection.onDocumentColor(({textDocument})=>{
  const document=documents.get(textDocument.uri);
  if (/\.mat$/i.test(textDocument.uri) && document) return unityColors(document);
  const doc=parsed.get(textDocument.uri);
  return doc ? materialColors(doc) : [];
});
connection.onColorPresentation(({textDocument,color,range})=>{
  const document=documents.get(textDocument.uri);
  if (document && /\.mat$/i.test(textDocument.uri)) return unityColorPresentation(color,range,document);
  const original=document?.getText(range);
  return original ? presentColor(color,range,original) : [];
});
connection.onDocumentFormatting(({textDocument})=>{
  const doc=parsed.get(textDocument.uri);
  return doc ? formatIni(doc) : [];
});
connection.onDocumentRangeFormatting(({textDocument,range})=>{
  const doc=parsed.get(textDocument.uri);
  return doc ? formatIni(doc,range) : [];
});
connection.onDocumentOnTypeFormatting(({textDocument,position,ch})=>{
  const doc=parsed.get(textDocument.uri), line=position.line-(ch==="\n"?1:0);
  if (!doc || line<0) return [];
  return formatIni(doc,{start:{line,character:0},end:{line,character:doc.lines[line].length}});
});
connection.onDocumentHighlight(async (params,token)=>{
  await building;
  const {textDocument,position}=params,mesh=await navigationMesh(params);
  if (!mesh) return symbolsIndex().highlights(textDocument.uri,position);
  return (await symbolsIndex().meshUses(mesh,meshes,true,()=>token.isCancellationRequested,textDocument.uri))
    .map(hit=>({range:hit.range,kind:hit.declaration ? DocumentHighlightKind.Write : DocumentHighlightKind.Read}));
});
connection.onReferences(async (params,token)=>{
  await building;
  const {textDocument,position,context}=params,mesh=await navigationMesh(params);
  const cancelled=()=>token.isCancellationRequested;
  if (mesh) return (await symbolsIndex().meshUses(mesh,meshes,context.includeDeclaration,cancelled)).map(({uri,range})=>({uri,range}));
  return symbolsIndex().references(textDocument.uri,position,context.includeDeclaration,cancelled);
});
connection.onPrepareRename(async ({textDocument,position})=>{
  await building;
  const target=await symbolsIndex().renameTarget(textDocument.uri,position);
  return target ? {range:target.range,placeholder:target.ref.name} : null;
});
connection.onRenameRequest(async ({textDocument,position,newName},token)=>{
  await building;
  const index=symbolsIndex();
  const versions=new Map(documents.all().map(d=>[uriKey(d.uri),d.version]));
  const edit=await index.rename(textDocument.uri,position,newName,uri=>versions.get(uriKey(uri)) ?? null,
    ()=>index!==navigation || token.isCancellationRequested);
  if (versionedEdits) return edit;
  return {changes:Object.fromEntries(edit.documentChanges.map(e=>[e.textDocument.uri,e.edits]))};
});
documents.listen(connection);
connection.listen();
