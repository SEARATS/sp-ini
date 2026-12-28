import {unitChoices} from "./scenario-choices";
import {campaignDiagnostics,campaignFiles,missionId,missionLink,missionSuggestions} from "./campaign";
import {campaignKeys,campaignSections} from "./campaign-fields";
import {bearingRanges} from "./system-arcs";
import {rootScaleCode} from "./main-mesh";
import { exportPrecision } from "./export-precision";
import { CompletionItemKind, DiagnosticSeverity, Range, SymbolKind } from "vscode-languageserver/node";
import { family, normalize, submodelNames } from "./catalog";
import { misplacedKey, placementCode } from "./section-placement";
import {deckZoneTypes} from "./entity-model";
import { field, directives, isPlacementField, sectionDetail, sectionGroup, unitKind, activeText } from "./ini";
import { materialProperties } from "./material-properties";
import { detachedMounts, submodelOrder } from "./submodel-order";
import {scenarioChecks} from "./scenario-diagnostics";
import type {Wing} from "./scenario-placement";
import {affectedUnitIssues} from "./trigger-units";
import { countDiagnostics } from "./count-diagnostics";
import { placementBounds } from "./placement-bounds";
import { vesselLocalization } from "./vessel-localization";
import {missionProperties,missionSuggestions as scenarioSuggestions,optionLabel,recoveryPoints} from "./scenario-fields";
import { choices, expected, ignoredStepComponents, validValue, valueRule } from "./values";
import { tokens, referenceContext, domainFor, reference } from "./references";
import {defaultMissingEntries, type MissingEntries} from "./missing-entries";
import { ignoredRules } from "./ini-edits";
import { iniCategories } from "./ini-categories";
import type { DocumentSymbol } from "vscode-languageserver";

const span = (line, start, end) => Range.create(line, start, line, end);
const location = ref => ({ uri: ref.file.uri, range: span(ref.line, ref.start, ref.start + (ref.targetName ?? ref.name).length) });
const source = ref => ref.file.source + " · " + ref.file.rel;
const asSection = (section, uri) => ({ ...section, file: { uri, source: "Document", rel: section.name } });
function closeSpelling(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

function inspect(doc, uri, pos, catalog, missing?:MissingEntries) {
  let raw = doc.lines[pos.line] || "";
  const before = raw.slice(0, pos.character);
  const section = doc.sections.findLast(s => s.line <= pos.line);
  const group = family(uri, doc);
  const directive = /^\s*#!(\w*)/.exec(raw);
  const result = (kind, start, end, items, suffix = "") => ({ kind, start, end, items, suffix, raw });
  if (directive && before.trimStart().startsWith("#!")) {
    const end = directive[0].length;
    if (pos.character <= end) return result(CompletionItemKind.Keyword, raw.indexOf("#!"), end,
      Object.entries(directives).map(([name, detail]) => ({ name: "#!" + name, detail })));
    if (!["extend", "prepend", "copy", "alias"].includes(directive[1])) return;
    const from = Math.max(end, raw.lastIndexOf(",", pos.character - 1) + 1);
    const next = raw.indexOf(",", pos.character);
    const start = from + (raw.slice(from, pos.character).match(/^\s*/)[0].length);
    return result(CompletionItemKind.File, start, next < 0 ? raw.trimEnd().length : next, [...catalog.paths.values()].flat());
  }
  if (activeText(before)!==before) return;
  raw=activeText(raw);
  if (before.trimStart().startsWith("[")) {
    let schemas = [...catalog.sections.values()].map(groups => groups.get(group)).filter(Boolean);
    if (group==="linear campaign") schemas=[...campaignSections(doc),...schemas.filter(s=>!missionId.test(s.name))];
    else if (!schemas.length) schemas = [...catalog.sections.values()].map(groups => groups.values().next().value);
    const modSections=catalog.dllMods.sections(group);
    const active=modSections.filter(s=>catalog.dllMods.enabled(s.profile));
    const hidden=new Set(modSections.filter(s=>!catalog.dllMods.enabled(s.profile)).map(s=>s.name.toLowerCase()));
    schemas=schemas.filter(s=>!hidden.has(s.name.toLowerCase()) || s.file?.source==="Vanilla");
    return result(CompletionItemKind.Module, raw.indexOf("[") + 1, raw.indexOf("]") < 0 ? raw.trimEnd().length : raw.indexOf("]"),
      [...active,...schemas], raw.includes("]") ? "" : "]");
  }
  if (!section) return;
  const equals = raw.indexOf("=");
  if (equals < 0 || pos.character <= equals) {
    const schemas = catalog.schemas(section.name, group);
    const modKeys=catalog.dllMods.keys(group,section,before.trim()),active=modKeys.filter(k=>catalog.dllMods.enabled(k.profile));
    const hidden=new Set(modKeys.filter(k=>!catalog.dllMods.enabled(k.profile)).map(k=>k.name.toLowerCase()));
    const defaults=group==="linear campaign" ? [...campaignKeys(section.name)?.values() ?? []] :
      group==="mission"?missionProperties(section).map(name=>({name})):
      group==="vessels"&&/^WeaponSystem\d+$/i.test(section.name)?["EarlyLoad","AirReadyTrainPosition","AirReadyElevationAngles"].map(name=>({name})):[];
    const keys=[...defaults,...active,...schemas.flatMap(s=>[...s.keys.values()]).filter(k=>!hidden.has(k.name.toLowerCase()) || k.stock)];
    const priority=missing ? [...missing.check(group,doc)].filter(issue=>issue.fix.kind==="addProperty" &&
      issue.section.name.toLowerCase()===section.name.toLowerCase()).map(({fix,severity})=>({
        name:fix.name,detail:"Missing in ["+section.name+"]",sortText:"0"+severity+fix.name.toLowerCase()
      })).sort((a,b)=>a.sortText.localeCompare(b.sortText)) : [];
    return result(CompletionItemKind.Property, raw.match(/^\s*/)[0].length, (equals < 0 ? raw : raw.slice(0, equals)).trimEnd().length,
      [...priority,...keys], equals < 0 ? "=" : "");
  }
  const key = raw.slice(0, equals).trim().toLowerCase();
  const kind = unitKind(section);
  const start = equals + 1 + before.slice(equals + 1).match(/^\s*/)[0].length;
  const end = equals + 1 + raw.slice(equals + 1).trimEnd().length;
  if (group==="linear campaign") {
    if (missionId.test(section.name) && missionLink.test(key)) {
      const refs=missionSuggestions(doc,uri,section,key,raw,start,end,pos.character);
      return result(CompletionItemKind.Reference,refs.start,refs.end,refs.items);
    }
    const files=campaignFiles(uri,catalog,section.name,key);
    if (files) {
      // A manually supplied path can also point into another campaign.
      const token=raw.slice(start,end).trim();
      const entry=doc.entries.find(e=>e.line===pos.line);
      if (entry && token && !files.some(f=>normalize(f.name)===normalize(token)))
        for (const ref of reference(entry,token,referenceContext(doc,uri,catalog)).refs) files.push({...ref,name:token});
      return result(CompletionItemKind.File,start,end,files);
    }
  }
  if (/^deckzone[1-9]\d*$/i.test(section.name) && /^(secondarytypes|secondrytypes)$/.test(key)) {
    const valueStart=Math.max(equals+1,raw.lastIndexOf(",",pos.character-1)+1);
    const nextComma=raw.indexOf(",",pos.character);
    const valueEnd=nextComma>=0 && nextComma<end ? nextComma : Math.max(end,pos.character);
    const used=new Set([section.keys.find(k=>/^type$/i.test(k.name))?.value ?? "Deck",
      ...raw.slice(equals+1,valueStart).split(","),...raw.slice(valueEnd,end).split(",")].map(s=>s.trim().toLowerCase()));
    const tokenStart=valueStart+raw.slice(valueStart,pos.character).match(/^\s*/)[0].length;
    return result(CompletionItemKind.EnumMember,tokenStart,valueEnd,
      deckZoneTypes.filter(t=>!used.has(t.toLowerCase())).map(name=>({name,detail:"Secondary deck zone type"})));
  }
  if(group==="mission") {
    if(key==="loadoutvariant"&&(kind==="aircraft"||kind==="helicopter")) {
      const type=field(section,"type")?.value;
      const loads=catalog.loadouts.choices(type);
      if(loads.length)return result(CompletionItemKind.EnumMember,start,end,
        loads.map(name=>({name,detail:type+" loadout"})));
    }
    const suggestions=scenarioSuggestions(doc,section,key);
    if(suggestions.length) {
      const list=/_unittype$/i.test(key);
      const from=list?Math.max(start,raw.lastIndexOf(",",pos.character-1)+1):start;
      const comma=list?raw.indexOf(",",pos.character):-1;
      return result(CompletionItemKind.EnumMember,from,comma<0?end:comma,
        suggestions.map(name=>({name,detail:optionLabel(section,key,name)})));
    }
  }
  const rule = valueRule(group, section.name, key, catalog,section);
  const options = rule && choices(rule.type);
  if (options?.length) return result(CompletionItemKind.EnumMember, start, end,
    options.map(name => ({ name, detail: section.name + "." + raw.slice(0, equals).trim() })));
  if (key === "type" && kind) {
    const units = [...catalog.units.values()].flatMap(refs => refs.filter(ref => ref.kinds.includes(kind)));
    return result(CompletionItemKind.Reference, start, end, units);
  }
  if (key === "homebase" && kind) return result(CompletionItemKind.Reference, start, end,
    doc.sections.filter(s => unitKind(s)).map(s => asSection(s, uri)));
  const entry = doc.entries.find(e => e.line === pos.line);
  if (!entry) return;
  const token = tokens(entry.value, entry.valueStart).find(t => t.start <= pos.character && pos.character <= t.end);
  const domain = domainFor(section, key);
  const known = catalog.references.get(domain);
  if (known) return result(CompletionItemKind.Reference, token?.start ?? pos.character, token?.end ?? pos.character,
    [...known.values()].flat());
  if (token) {
    const refs = reference(entry, token.name, referenceContext(doc, uri, catalog)).refs;
    return result(CompletionItemKind.Reference, token.start, token.end, refs.map(ref => ({ ...ref, name: token.name })));
  }
}

function completions(context, pos) {
  if (!context) return [];
  const { raw, start, end, items, kind, suffix } = context;
  const typed = normalize(raw.slice(start, pos.character));
  const seen = new Set(), matches = [];
  for (const ref of items) {
    const name = normalize(ref.name);
    if (!name.startsWith(typed) || seen.has(name)) continue;
    seen.add(name);
    matches.push({ label: ref.name, kind, sortText: ref.sortText, detail: ref.detail || source(ref),
      textEdit: { range: span(pos.line, start, Math.max(start, end)), newText: ref.name + suffix } });
    if (matches.length === 250) return { isIncomplete: true, items: matches };
  }
  return matches;
}

function exact(context) {
  if (!context) return [];
  const token = normalize(context.raw.slice(context.start, context.end).trim());
  return context.items.filter(ref => normalize(ref.name) === token);
}

function diagnostics(doc, catalog, uri = "", missing=defaultMissingEntries, allImports=catalog, precision?: number,wings?:Record<string,Wing[]>) {
  const places = exportPrecision(precision);
  const result = doc.issues.map(({ line, message }) => ({
    range: span(line, 0, doc.lines[line].length), severity: DiagnosticSeverity.Warning, source: "Sea Power INI", code: "syntax", message
  }));
  const group = family(uri, doc);
  const {late,registered}=submodelOrder(doc);
  for (const parent of late.values()) result.push({
    code:"submodel-parent-order",source:"Sea Power INI",severity:DiagnosticSeverity.Warning,
    range:span(parent.line,parent.valueStart,parent.valueStart+parent.value.length),
    message:"Parent ["+parent.value+"] loads after ["+parent.section.name+"]. Sea Power attaches this part to the model root."
  });
  if (group==="vessels") for (const [parent,mount] of detachedMounts(doc,registered)) result.push({
    code:"detached-mount",source:"Sea Power INI",severity:DiagnosticSeverity.Hint,
    range:span(parent.line,parent.valueStart,parent.valueStart+parent.value.length),
    message:"["+parent.section.name+"] will not inherit rotation from ["+mount+"]. To make it follow the mount, set Parent="+mount+" and convert Position and Rotation to mount-local coordinates."
  });
  if (group==="linear campaign") result.push(...campaignDiagnostics(doc));
  if(group==="mission")for(const {key,message,hint,offset,length} of affectedUnitIssues(doc)) {
    const start=length?key.valueStart+offset:key.start;
    result.push({code:hint?"unused-affected-units":"trigger-affected-units",source:"Sea Power INI",
      severity:hint?DiagnosticSeverity.Hint:DiagnosticSeverity.Warning,message,
      range:span(key.line,start,start+(length||key.name.length))});
  }
  if(group==="mission")for(const {issue} of scenarioChecks(doc,wings))result.push(issue);
  result.push(...countDiagnostics(doc, group));
  result.push(...placementBounds(doc, group));
  result.push(...vesselLocalization(doc,catalog,uri));
  for (const {section,code,message,severity} of missing.check(group,doc))
    result.push({range:span(section.line,section.start,section.start+section.name.length),severity,source:"Sea Power INI",code,message});
  const ctx = catalog && referenceContext(doc, uri, catalog);
  const all=allImports!==catalog && referenceContext(doc,uri,allImports);
  const parts = ctx?.parts ?? submodelNames(doc);
  for (const ref of ctx?.inheritedParts || []) parts.add(ref.name.toLowerCase());
  for (const section of doc.sections) {
    const seen = new Map();
    const schema = catalog?.sections.get(sectionGroup(section.name))?.get(group);
    for (const key of section.keys) {
      if (key.repeated || key.name.includes("{")) continue;
      const name = key.name.toLowerCase();
      const mod=catalog?.dllMods?.key(group,section.name,name,section);
      const modKey=mod && catalog.dllMods.enabled(mod.profile);
      const placement = !modKey && misplacedKey(key, parts);
      if (placement) {
        result.push({ range: span(key.line, key.start, key.start + key.name.length), severity: DiagnosticSeverity.Warning,
          source: "Sea Power INI", code: placementCode,
          message: `Sea Power ignores ${key.name} in [${section.name}]. Set it in ${placement.destination}.` });
      }
      const prior = seen.get(name);
      let message, code, relatedInformation, severity: DiagnosticSeverity = DiagnosticSeverity.Warning;
      if (prior && !(modKey && mod.profile==="keel" && /^requires\d*$/.test(name))) {
        const conflict = prior.first.value !== key.value ? prior.first : prior.different;
        if (conflict) {
          code = "conflicting-duplicate-key";
          severity = DiagnosticSeverity.Error;
          message = key.name + " has a different value on line " + (conflict.line + 1) + " of this section.";
          if (uri) relatedInformation = [{ location: { uri, range: span(conflict.line, conflict.start, conflict.start + conflict.name.length) },
            message: "Earlier assignment to " + conflict.name }];
          prior.different ??= key;
        } else {
          code = "duplicate-key";
          message = key.name + " repeats the value on line " + (prior.first.line + 1) + " of this section.";
        }
      }
      else if (!modKey && schema && /^[a-z]{5,}$/.test(name) && !schema.keys.get(name)?.stock) {
        const similar = [...schema.keys.values()].filter(k => k.stock && closeSpelling(name, k.name.toLowerCase()));
        if (similar.length === 1) {
          message = "Similar vanilla key in [" + section.name + "]: " + similar[0].name + ".";
          severity = DiagnosticSeverity.Hint;
          code = "similar-key";
        }
      }
      if (message) result.push({ range: span(key.line, key.start, key.start + key.name.length), severity, source: "Sea Power INI",
        code, message, relatedInformation });
      if (!prior) seen.set(name, { first: key });
    }
  }
  result.push(...materialProperties(doc));
  for (const key of doc.entries) {
    if (/[{}]/.test(key.value)) continue;
    const report = (code, severity, message, start = key.valueStart, end = start + key.value.length) =>
      result.push({ range: span(key.line, start, end), severity, source: "Sea Power INI", code, message });
    if (group==="aircraft" && /^FiringArcs$/i.test(key.name) && /^WeaponSystem\d+(?:_.+)?$/i.test(key.section?.name)) {
      // The preview parser substitutes zero for invalid angles. Skip incomplete edits.
      const valid=key.value.split("|").every(item=>{
        const pair=item.split(",");
        return pair.length===2 && pair.every(part=>part.trim() && Number.isFinite(Number(part)));
      });
      if (valid && bearingRanges(key.value).some(([start,end])=>end>start && end-start<5))
        report("narrow-aircraft-firing-arc", DiagnosticSeverity.Hint,
          "This aircraft weapon has a firing arc narrower than 5°. Check the intended horizontal coverage.");
    }
    if (/^models$/i.test(key.section?.name ?? "") && /^scale$/i.test(key.name) &&
        !["ammunition","biologic"].includes(group)) {
      report(rootScaleCode, DiagnosticSeverity.Warning,
        "Sea Power ignores Scale on the main mesh. Move it into a submodel or scale the source model.",
        key.start, key.valueStart+key.value.length);
      continue;
    }
    if(/^(vessels|aircraft)$/.test(group)&&/^hifr$/i.test(key.section?.name??"")){
      const name=key.name.toLowerCase();
      if(name==="maxseastate"&&Number.isInteger(+key.value)&&(+key.value<0||+key.value>6))
        report("hifr-limit",DiagnosticSeverity.Warning,"Sea Power clamps MaxSeaState to 0 through 6.");
      if(name==="rate"&&Number.isFinite(+key.value)&&(+key.value<.1||+key.value>10))
        report("hifr-limit",DiagnosticSeverity.Warning,"Sea Power clamps Rate to 0.1 through 10.");
      if(group==="vessels"&&name==="enabled"&&/^true$/i.test(key.value)&&!field(key.section,"helicopters")?.value.split(",").some(v=>v.trim()))
        report("hifr-allowlist",DiagnosticSeverity.Warning,"Add helicopter IDs to Helicopters. An empty list permits no refuelling.");
    }
    const rule = valueRule(group, key.section?.name, key.name, catalog,key.section);
    const numeric = rule ? /^(?:number|integer|count|latitude|longitude|vector[234])$/.test(rule.type)
      : isPlacementField(key.name) || /^scale$/i.test(key.name);
    if (numeric) {
      for (const token of tokens(key.value, key.valueStart)) {
        const fraction = /^[+-]?\d*\.(\d+)(?:e[+-]?\d+)?$/i.exec(token.name)?.[1];
        if (fraction && fraction.length > places)
          report("export-precision", DiagnosticSeverity.Hint, `Export precision is set to ${places} decimal places.`, token.start, token.end);
      }
    }
    if (rule && !validValue(rule.type, key.value)) {
      const message = rule.inferred ? "Vanilla examples use " + expected(rule.type) + " for " + key.name + "."
        : "Invalid " + key.name + " '" + key.value + "'. Expected " + expected(rule.type) + ".";
      report("invalid-value", rule.inferred ? DiagnosticSeverity.Warning : DiagnosticSeverity.Error, message);
    } else if (rule?.type === "step") {
      for (const part of ignoredStepComponents(key.value))
        report("ignored-step-component", DiagnosticSeverity.Warning, part.message, key.valueStart + part.start, key.valueStart + part.end);
    } else if (rule?.type === "count") {
      const count = Number(key.value);
      if (count < 0) report("negative-count", DiagnosticSeverity.Error, key.name + " must be zero or greater.");
      else if (count > 2147483647) report("count-overflow", DiagnosticSeverity.Error, key.name + " exceeds the largest integer Sea Power can read (2147483647).");
    }
    const kind = unitKind(key.section);
    if(group==="mission"&&(kind==="aircraft"||kind==="helicopter")&&/^type$/i.test(key.name)&&/[,|]/.test(key.value)&&!key.repeated){
      // Syntax errors are reported by the scenario checks. Resolve each tuple
      // against its own mod-aware aircraft definition.
      let alternatives:ReturnType<typeof unitChoices>=[];
      try{alternatives=unitChoices(key.value);}catch{}
      for(const choice of alternatives)if(choice.loadout&&catalog?.loadouts.invalid(key.section,choice.loadout,choice.type))
        report("mission-loadout",DiagnosticSeverity.Warning,choice.type+" does not list '"+choice.loadout+"' in AvailableLoadouts.");
    }
    if (group==="mission" && (kind==="aircraft"||kind==="helicopter") && /^loadoutvariant$/i.test(key.name) && !key.repeated) {
      const invalid=catalog?.loadouts.invalid(key.section,key.value);
      if(invalid)report("mission-loadout",DiagnosticSeverity.Warning,invalid.type+" does not list '"+key.value+"' in AvailableLoadouts.");
    }
    if (group==="mission" && kind && /^recoverypoint$/i.test(key.name) && key.value &&
        !doc.modifiers.length && doc.sections.some(s=>/^GameplayAnchors$/i.test(s.name)) &&
        !recoveryPoints(doc,key.section).some(anchor=>anchor.name.toLowerCase()===key.value.toLowerCase()))
      report("missing-reference",DiagnosticSeverity.Information,"No registered aircraft recovery point named '"+key.value+"' is available to this side.");
    if (kind && /^type$/i.test(key.name) && allImports?.units.size && /^[\w.-]+$/.test(key.value)) {
      const units = catalog.units.get(key.value.toLowerCase());
      if (!units) report("unknown-unit", DiagnosticSeverity.Information, "Unit ID '" + key.value + "' was not found in the indexed content folders.");
      else if (!units.some(u => u.kinds.includes(kind))) report("unit-kind", DiagnosticSeverity.Warning, "Unit '" + key.value + "' is not indexed as " + kind + ".");
    }
    if (!ctx) continue;
    for (const token of tokens(key.value, key.valueStart)) {
      const { refs, missing, inactive } = reference(key, token.name, ctx);
      if (inactive) report("inactive-taxi-endpoint",DiagnosticSeverity.Warning,inactive,token.start,token.end);
      if (missing && !refs.length) report("missing-reference", DiagnosticSeverity.Information, missing, token.start, token.end);
      else if (all && !refs.length && !(kind && /^type$/i.test(key.name)) && reference(key,token.name,all).refs.length)
        report("missing-reference",DiagnosticSeverity.Information,"'"+token.name+"' was found only in imports excluded from static analysis.",token.start,token.end);
    }
  }
  for (const mod of doc.modifiers) {
    if (!/^(extend|prepend|copy|alias)$/.test(mod.name) || !catalog?.paths.size) continue;
    for (const token of tokens(mod.args, mod.argsStart)) {
      if (!catalog.paths.has(normalize(token.name))) result.push({ range: span(mod.line, token.start, token.end),
        severity: DiagnosticSeverity.Information, source: "Sea Power INI", code: "missing-target", message: "Directive target was not found in the indexed content folders." });
    }
  }
  return result.filter(d => d.code==="missing-common-property" || !ignoredRules(doc.lines[d.range.start.line]).includes(d.code));
}


function documentLinks(doc, uri, catalog) {
  const ctx = referenceContext(doc, uri, catalog), links = [];
  for (const mod of doc.modifiers) {
    if (!/^(extend|prepend|alias|copy)$/.test(mod.name)) continue;
    for (const token of tokens(mod.args, mod.argsStart)) {
      const refs = catalog.preferred(catalog.paths.get(normalize(token.name)) || []);
      if (refs?.length === 1) links.push({ range: span(mod.line, token.start, token.end), target: refs[0].file.uri });
    }
  }
  for (const entry of doc.entries) {
    for (const token of tokens(entry.value, entry.valueStart)) {
      const refs = catalog.preferred(reference(entry, token.name, ctx).refs);
      if (refs.length !== 1) continue;
      const ref = refs[0];
      links.push({ range: span(entry.line, token.start, token.end), target: ref.file.uri + (ref.line ? "#L" + (ref.line + 1) : "") });
    }
  }
  return links;
}

function symbols(doc): DocumentSymbol[] {
  const {categories} = iniCategories(doc);
  const roots:DocumentSymbol[] = [], parents:{level:number;symbol:DocumentSymbol}[] = [];
  const headers = [...categories, ...doc.sections].sort((a,b)=>a.line-b.line);
  for (const [i,section] of headers.entries()) {
    const { name, line } = section;
    if ("level" in section) {
      while (parents.length && parents.at(-1).level >= section.level) parents.pop();
      const at=doc.lines[line].indexOf(name);
      const symbol:DocumentSymbol={name,kind:SymbolKind.Namespace,range:span(line,0,doc.lines[line].length),
        selectionRange:span(line,at,at+name.length),children:[]};
      (parents.at(-1)?.symbol.children ?? roots).push(symbol);
      parents.push({level:section.level,symbol});
    } else {
      const start=section.start;
      const last = (headers[i + 1]?.line ?? doc.lines.length) - 1;
      const detail = sectionDetail(section);
      (parents.at(-1)?.symbol.children ?? roots).push({ name, detail, kind: SymbolKind.Namespace, selectionRange: span(line, start, start + name.length),
        range: Range.create(line, 0, last, doc.lines[last].length), children: section.keys.map(key => ({
        name: key.name, kind: SymbolKind.Property, range: span(key.line, key.start, doc.lines[key.line].length),
        selectionRange: span(key.line, key.start, key.start + key.name.length)
      })) });
    }
    const last=(headers[i+1]?.line ?? doc.lines.length)-1;
    for (const parent of parents) parent.symbol.range.end={line:last,character:doc.lines[last].length};
  }
  return roots;
}

export { completions, diagnostics, documentLinks, exact, inspect, location, source, symbols };
