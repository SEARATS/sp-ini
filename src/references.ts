import { posix as path } from "node:path";
import { field, isColliderBinding, isColliderDeclaration, tokens, unitSection } from "./ini";
import {campaignFolder,campaignPath,missionId,missionLink} from "./campaign";
import { family, normalize, submodelNames, uriKey, type IndexedRef } from "./catalog";

const explicitFile = /\.(?:ini|png|jpe?g|tga|dds|obj|mtl|fbx|prefab|mat|wav|ogg|xml|xaml|json|txt)$/i;
const unitDirs = { aircraft: "aircraft", helicopter: "aircraft", vessel: "vessels", submarine: "vessels", landunit: "land_units", biologic: "biologic" };

export function materialFolder(section,models) {
  return field(section,"resourcesmaterialfolder")?.value ?? field(models,"resourcesmaterialfolder")?.value
    ?? field(models,"resourcesfolder")?.value ?? "";
}

function referenceContext(doc, uri, catalog) {
  const current = catalog.filesByUri.get(uriKey(uri));
  const folder = normalize(path.dirname(current?.rel || "."));
  const resources = doc.sections.find(s => /^models$/i.test(s.name))?.keys.find(k => /^resourcesfolder$/i.test(k.name))?.value;
  const meshColliders = meshColliderSections(doc);
  const locals = new Map();
  for (const s of doc.sections) {
    const name = s.name.toLowerCase();
    if (!locals.has(name)) locals.set(name, []);
    locals.get(name).push({ name: s.name, start: s.start, line: s.line, file: { uri, source: "Document", rel: s.name } });
  }
  const bases = doc.modifiers.filter(m => /^(alias|extend|prepend|copy)$/.test(m.name));
  const inheritedFrom = index => {
    function collect(target:string,dir:string,ancestors:Set<string>):IndexedRef[] {
      const rel=normalize(target), paths=catalog.paths.get(rel) ?? catalog.paths.get(path.join(dir,rel)) ?? [];
      const refs:IndexedRef[]=[];
      for (const {file} of catalog.preferred(paths.filter(r=>!ancestors.has(uriKey(r.file.uri))))) {
        const key=uriKey(file.uri), own=(index.get(normalize(file.rel)) ?? []).filter(r=>uriKey(r.file.uri)===key);
        const names=new Set(own.map(r=>normalize(r.name)));
        refs.push(...own);
        const parents=catalog.symbolFiles.get(key)?.bases ?? [];
        const next=new Set(ancestors).add(key);
        for (const parent of parents) refs.push(...collect(parent.path,path.dirname(normalize(file.rel)),next).filter(r=>!names.has(normalize(r.name))));
      }
      return refs;
    }
    const refs:IndexedRef[]=bases.flatMap(m=>tokens(m.args,0).flatMap(t=>collect(t.name,folder,new Set([uriKey(uri)]))));
    return [...new Map(refs.map(r=>[uriKey(r.file.uri)+"#"+r.line,r])).values()];
  };
  const inheritedParts = inheritedFrom(catalog.modelParts);
  const inheritedColliders=inheritedFrom(catalog.colliderSections);
  const colliderNames=new Set(doc.entries.filter(isColliderDeclaration).map(e=>e.value.toLowerCase()));
  const inheritedDeck = inheritedFrom(catalog.deckSections);
  const launchCount=doc.sections.find(s=>/^flightdeck$/i.test(s.name))?.keys.find(k=>/^numberoflaunchpoints$/i.test(k.name));
  const launches=[...locals.keys()].filter(name=>/^launchpoint[1-9]\d*$/.test(name))
    .map(name=>Number(name.slice(11))).filter(i=>i<=Number(launchCount?.value)).sort((a,b)=>a-b);
  const rootMesh = doc.sections.find(s => /^models$/i.test(s.name))?.keys.find(k => /^resourcesmesh$/i.test(k.name));
  const deckTemplate=doc.sections.some(s=>/^(?:LaunchPoint|RecoveryPoint|Elevator|TaxiPoint).*\{/i.test(s.name));
  const defaultAppearance=doc.sections.find(s=>/^default$/i.test(s.name));
  const campaign=(/campaign\.ini$/i.test(uri) || bases.length>0) && family(uri,doc)==="linear campaign" ? campaignFolder(uri,catalog) : undefined;
  return { catalog, folder, campaign, materialRoot:materialFolder(undefined,doc.sections.find(s=>/^models$/i.test(s.name))), resources, defaultAppearance, locals, meshColliders, parts: submodelNames(doc), rootMesh, uri, inheritedParts, inheritedDeck, colliderNames, inheritedColliders,
    flightDeck:doc.sections.find(s=>/^flightdeck$/i.test(s.name)),
    launches:launchCount && !bases.length && !deckTemplate ? launches : undefined, deckTemplate, inherited: !!bases.length };
}

function meshColliderSections(doc) {
  const colliders = doc.sections.find(s => /^colliders$/i.test(s.name));
  return new Set(colliders?.keys.filter(k => /^meshcollider\d+$/i.test(k.name)).map(k => k.value.toLowerCase()));
}

function isMesh(entry, meshColliders) {
  return /^(mesh|resourcesmesh)$/i.test(entry.name) ||
    (/^collider$/i.test(entry.name) && meshColliders.has(entry.section?.name.toLowerCase()));
}

function domainFor(section, key) {
  const name = section?.name || "";
  if (/^nation$/i.test(key)) return "nations";
  if (/^systemname$/i.test(key)) {
    if (/^sensorsystem\d+$/i.test(name)) return "sensors";
    if (/^weaponsystem\d+$/i.test(name)) return "weapons";
    if (/^combatsystem\d+$/i.test(name)) return "combatsystems";
  }
  if (/^ammunition\d*$/i.test(key)) return "ammunition";
  if (/^animationfile_?\d+$/i.test(key)) return "animations";
  if (/^opticalview$/i.test(name) && /^(views|default|defaultview)$/i.test(key)) return "optical_views";
  const unit = unitSection.exec(name);
  if (unit && /^(variantreference|squadronreference)$/i.test(key)) {
    const id = section.keys.find(k => /^type$/i.test(k.name))?.value.toLowerCase();
    if (id) return unitDirs[unit[1].toLowerCase()] + "/" + id + (/^variant/i.test(key) ? "_variants" : "_squadrons");
  }
}

function reference(entry, token, ctx) {
  const key = entry.name, value = normalize(token);
  if (ctx.campaign && missionId.test(entry.section?.name) && missionLink.test(key)) {
    const refs=ctx.locals.get("mission"+value) ?? [];
    return {refs,missing:!ctx.inherited && !/[{}]/.test(token) && "No [Mission"+token+"] in this campaign."};
  }
  if (/^taxipath\d+$/i.test(entry.section?.name) && /^(from|to)$/i.test(key)) {
    const target=/^(elevator|launchpoint|recoverypoint|taxipoint)([1-9]\d*)$/i.exec(value);
    const refs=target ? ctx.locals.get(value) ?? ctx.inheritedDeck.filter(r=>r.name.toLowerCase()===value) : [];
    const count=target && field(ctx.flightDeck,"numberof"+target[1]+"s");
    const inactive=refs.length && count && /^\d+$/.test(count.value) && Number(target[2])>Number(count.value);
    return {refs,missing:!ctx.inherited && !ctx.deckTemplate && !/[{}]/.test(token) &&
      "Taxi path "+key+" needs a numbered Elevator, LaunchPoint, RecoveryPoint or TaxiPoint section. Cannot resolve ["+token+"].",
      inactive:inactive && !ctx.inherited && !ctx.deckTemplate && "["+token+"] is outside "+count.name+"="+count.value+"."};
  }
  const deckSection=/^(elevator|launchpoint|recoverypoint)\d+$/i.test(entry.section?.name);
  const points=deckSection && /^(?:associated|blocks)(elevators|launchpoints|recoverypoints)$/i.exec(key);
  if (points || (deckSection && /^takeoffrequiresfreelaunchpoints$/i.test(key))) {
    if (!/^\d+$/.test(token) || (/^associatedlaunchpoints$/i.test(key) && entry.value.includes("-1"))) return {refs:[]};
    const index=Number(token);
    const ordinal=/^associatedlaunchpoints$/i.test(key) && ctx.launches;
    const number=ordinal ? ordinal[index-1] : index;
    const prefix=points ? points[1].slice(0,-1).toLowerCase() : "launchpoint";
    const name=prefix+number;
    return {refs:ctx.locals.get(name) || ctx.inheritedDeck.filter(r=>r.name.toLowerCase()===name),deckPoint:prefix,
      missing:!ctx.inherited && !ctx.deckTemplate && "No matching flight-deck point for "+key+" index "+token+"."};
  }
  if (isMesh(entry, ctx.meshColliders) && !/\.(obj|fbx)$/i.test(value)) return { refs: [] };
  if (/^(containerbase|containerbaseparent|gun\d+)$/i.test(key)) {
    if (/^containerbase$/i.test(key) && /^(dummy|mount)$/i.test(token)) return { refs: [] };
    let refs = ctx.parts.has(value) ? ctx.locals.get(value) || [] : [];
    if (!refs.length && ctx.rootMesh?.value.toLowerCase() === value) {
      refs = [{ name: token, line: ctx.rootMesh.line, start: ctx.rootMesh.valueStart, file: { uri: ctx.uri, source: "Document", rel: "Models" } }];
    }
    if (!refs.length) refs = ctx.inheritedParts.filter(r => r.name.toLowerCase() === value);
    return { refs, missing: !ctx.inherited && "No model part named '" + token + "' is declared for this unit." };
  }
  if (isColliderBinding(entry)) {
    const owner=entry.section?.name.toLowerCase();
    if (/^collider$/i.test(key) && (ctx.colliderNames.has(owner) || ctx.inheritedColliders.some(r=>r.name.toLowerCase()===owner)
      || /^(box|sphere)$/i.test(token))) return {refs:[]};
    return {refs:ctx.locals.get(value) ?? ctx.inheritedColliders.filter(r=>r.name.toLowerCase()===value)};
  }
  const unit = unitSection.exec(entry.section?.name || "");
  if (unit && /^type$/i.test(key)) return { refs: (ctx.catalog.units.get(value) || []).filter(ref => ref.kinds.includes(unit[1].toLowerCase())) };
  const modelRoot = /^(resourcesroot|rootmesh)$/i.test(key);
  if (modelRoot && entry.value?.split(",").slice(1).some(flag=>flag.trim()===token)) return {refs:[]};
  const material = /^(resourcesmaterial|material)$/i.test(key);
  const slot=/^(hullnumber|serialnumber|emblem|livery|flag)texture$/i.exec(key)?.[1].toLowerCase();
  const texture = !!slot || /^textures$/i.test(entry.section?.name || "");
  const folderKey = slot ? "resources"+slot+"folder" : material ? "resourcesmaterialfolder" : modelRoot ? "resourcesmeshfolder" : "";
  const folder = field(entry.section,folderKey)?.value ?? (slot ? field(ctx.defaultAppearance,folderKey)?.value : material ? ctx.materialRoot ?? ctx.resources : ctx.resources);
  if (explicitFile.test(value)) {
    const candidates = ctx.campaign ? [campaignPath(value,ctx.campaign)] : slot && folder ? [] : [path.join(ctx.folder, value), path.normalize(value)];
    if (folder) candidates.unshift(path.join(normalize(folder), value));
    const refs = ctx.catalog.ordered(candidates.flatMap(candidate=>ctx.catalog.paths.get(candidate) || ctx.catalog.assets.get(candidate) || []));
    if (refs.length) return { refs };
    const expectsPath = /file|path|material|texture|resourcesroot|image|^base$|mesh$/i.test(key) || /^textures$/i.test(entry.section?.name);
    return { refs: [], missing: expectsPath && ctx.catalog.paths.size && "File was not found in the indexed content folders." };
  }
  if (modelRoot || material || texture) {
    const extensions = modelRoot ? [".obj",".fbx",".prefab"] : material ? [".ini",".mat"] : [".png",".jpg",".jpeg",".tga",".dds"];
    const refs = extensions.flatMap(ext=>{
      const candidate = path.join(normalize(folder || ""),value+ext);
      return ctx.catalog.assets.get(candidate) || ctx.catalog.paths.get(candidate) || [];
    });
    if (modelRoot) refs.push(...ctx.catalog.mirrorModels.get(value) || []);
    if (refs.length) return {refs:ctx.catalog.ordered(refs)};
  }
  const domain = domainFor(entry.section, key);
  if (domain) {
    const names = ctx.catalog.references.get(domain);
    return { refs: names?.get(value) || [], missing: names?.size && !/^(random|default|none|dummy)$/i.test(value)
      && "No indexed " + domain + " definition for '" + token + "'." };
  }
  const refs = ctx.locals.get(value) || (/^(?:mount|parent|submodel\d+)$/i.test(key)
    ? ctx.inheritedParts.filter(r=>r.name.toLowerCase()===value) : []);
  const local = /^(associatedsensors|associatedmagazine|homebase)$/i.test(key) ||
    (/^submodels$/i.test(entry.section?.name) && /^submodel\d+$/i.test(key));
  return { refs: local || !/^(type|systemname)$/i.test(key) ? refs : [],
    missing: local && !ctx.inherited && !/^(none|default|dummy)$/i.test(value) && "No section named [" + token + "] in this file." };
}

export { tokens, referenceContext, reference, domainFor, explicitFile, isMesh, meshColliderSections };
