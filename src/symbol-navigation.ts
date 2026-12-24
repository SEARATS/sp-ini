import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { basename, posix } from "node:path";
import { DocumentHighlightKind, ErrorCodes, Range, ResponseError, SymbolKind } from "vscode-languageserver/node";
import type { Location, Position, SymbolInformation, TextDocumentEdit } from "vscode-languageserver";
import { Catalog, uriKey, type CatalogFile as File, type IndexedRef as Ref } from "./catalog";
import { isColliderBinding, isColliderDeclaration, parse, unitSection, type IniEntry } from "./ini";
import {missionLink,missionId} from "./campaign";
import { domainFor, isMesh, reference, referenceContext, tokens } from "./references";
import type { MeshFiles } from "./meshes";
import {isReferenceLocked,referenceOrigin} from "./previews";

type Doc = ReturnType<typeof parse>;
type Occurrence = Location & { declaration: boolean; ambiguous?: boolean };
type Target = { ref: Ref; range: Range };
const span = (line: number, start: number, length: number) => Range.create(line, start, line, start + length);
const covers = (range: Range, pos: Position) => range.start.line === pos.line && range.start.character <= pos.character && pos.character <= range.end.character;
const invalid = (message: string) => new ResponseError(ErrorCodes.InvalidParams, message);

const point = /^(launchpoint|recoverypoint|elevator)\d+$/i;
const partKey = /^(?:submodel\d+|parent|mount|containerbase(?:parent)?|gun\d+)$/i;
const same = (a: Ref, b: Ref) => uriKey(a.file.uri) === uriKey(b.file.uri) && a.line === b.line && a.start === b.start && a.name.toLowerCase() === b.name.toLowerCase();

function openedFile(uri: string, catalog: Catalog): File {
  return catalog.filesByUri.get(uriKey(uri)) ?? { uri, rel: basename(decodeURIComponent(new URL(uri).pathname)), source: "Open document" };
}

// Replace disk definitions for open INIs, including definitions removed or moved in an unsaved buffer.
function overlay(base: Map<any, any[]>, updates: Map<any, any[]>, open: Set<string>) {
  const result = new Map(base);
  for (const [key, refs] of base) {
    if (refs.some(ref => open.has(uriKey(ref.file.uri)))) result.set(key, refs.filter(ref => !open.has(uriKey(ref.file.uri))));
  }
  for (const [key, refs] of updates) result.set(key, [...result.get(key) ?? [], ...refs]);
  return result;
}

export class SymbolNavigation {
  private readonly live: Catalog;
  private readonly buffers = new Map<string, { uri: string; doc: Doc }>();
  constructor(base: Catalog, documents: ReadonlyMap<string, Doc>,private access:{workshopDirectories?:string[];referenceExceptions?:Record<string,boolean>}={}) {
    const updates = new Catalog();
    for (const [uri, doc] of documents) {
      this.buffers.set(uriKey(uri), { uri, doc });
      updates.add({ ...openedFile(uri, base), uri }, doc);
    }
    const open = new Set(this.buffers.keys());
    const live: Catalog = Object.create(base);
    this.live = live;
    live.units = overlay(base.units, updates.units, open);
    live.modelParts = overlay(base.modelParts, updates.modelParts, open);
    live.colliderSections = overlay(base.colliderSections, updates.colliderSections, open);
    live.deckSections = overlay(base.deckSections, updates.deckSections, open);
    live.paths = overlay(base.paths, updates.paths, open);
    live.references = new Map();
    for (const domain of new Set([...base.references.keys(), ...updates.references.keys()]))
      live.references.set(domain, overlay(base.references.get(domain) ?? new Map(), updates.references.get(domain) ?? new Map(), open));
    live.symbolFiles = new Map([...base.symbolFiles, ...updates.symbolFiles]);
  }

  workspace(query: string, cancelled = () => false): SymbolInformation[] {
    const search = query.trim().toLowerCase(), found: { symbol: SymbolInformation; score: number; rank: number }[] = [];
    const collect = (ref: Ref, kind: SymbolKind) => {
      const name = ref.name.toLowerCase();
      if (!name.includes(search)) return;
      found.push({
        symbol: {
          name: ref.name, kind, containerName: ref.file.source + " · " + ref.file.rel,
          location: { uri: ref.file.uri, range: span(ref.line, ref.start, kind === SymbolKind.File ? 0 : ref.name.length) }
        },
        score: name === search ? 0 : name.startsWith(search) ? 1 : 2, rank: this.live.rank(ref.file.source)
      });
    };
    for (const refs of this.live.units.values()) for (const ref of refs) collect(ref, SymbolKind.File);
    for (const { file, headers } of this.live.symbolFiles.values()) {
      if (cancelled()) return [];
      for (const header of headers) collect({ ...header, file }, SymbolKind.Namespace);
    }
    return found.sort((a, b) => a.score - b.score || a.rank - b.rank || a.symbol.name.localeCompare(b.symbol.name) ||
      a.symbol.containerName.localeCompare(b.symbol.containerName)).slice(0, 500).map(item => item.symbol);
  }

  private async read(file: File) {
    const buffer = this.buffers.get(uriKey(file.uri));
    if (buffer) return buffer.doc;
    return parse(await fs.readFile(file.full ?? fileURLToPath(file.uri), "utf8"));
  }

  typeDefinitions(uri: string, pos: Position): Location[] {
    const doc = this.buffers.get(uriKey(uri))?.doc;
    const section = doc?.sections.findLast(s => s.line <= pos.line);
    const key = unitSection.test(section?.name ?? "") ? "type" : /^(weapon|sensor|combat)system\d+$/i.test(section?.name ?? "") ? "systemname" : undefined;
    const entry = key && section.keys.find(k => k.name.toLowerCase() === key);
    if (!entry || (pos.line !== section.line && pos.line !== entry.line)) return [];
    return this.targets(entry, entry.value, referenceContext(doc, uri, this.live)).map(ref => ({
      uri: ref.file.uri, range: span(ref.line, ref.start, key === "type" ? 0 : ref.name.length)
    }));
  }

  implementations(uri: string, pos: Position): Location[] {
    const target = this.at(uri, pos), wanted = target?.ref.file.uri ?? uri;
    const source = this.live.symbolFiles.get(uriKey(wanted));
    if (!source) return [];
    const result: Location[] = [];
    for (const { file, bases, headers } of this.live.symbolFiles.values()) {
      if (uriKey(file.uri) === uriKey(wanted)) continue;
      for (const base of bases) {
        if (!this.baseTargets(file.uri, base.path).some(r => uriKey(r.file.uri) === uriKey(wanted))) continue;
        const header = target && headers.find(s => s.name.toLowerCase() === target.ref.name.toLowerCase());
        const range = header ? span(header.line, header.start, header.name.length) : span(base.line, base.start, base.path.length);
        result.push({ uri: file.uri, range });
        break;
      }
    }
    return result;
  }

  private targets(entry: IniEntry, name: string, ctx: ReturnType<typeof referenceContext>): Ref[] {
    const id=name.toLowerCase();
    if (!isColliderBinding(entry) && ctx.colliderNames.has(id) && !ctx.parts.has(id) && !domainFor(entry.section,entry.name)) return [];
    const refs = this.live.preferred(reference(entry, name, ctx).refs);
    // The completion resolver also suggests same-named sections for arbitrary text.
    // A reverse lookup should only count a local match in a reference-valued field.
    if (refs.some(r => r.file.source === "Document") && !(ctx.campaign && missionId.test(entry.section?.name) && missionLink.test(entry.name)) && !partKey.test(entry.name) && !isColliderBinding(entry) && !/^submodels$/i.test(entry.section?.name) &&
      !/^(?:associated.*|blocks.*|takeoffrequiresfreelaunchpoints|homebase|sensor\d+|weapon\d+)$/i.test(entry.name) &&
      !domainFor(entry.section, entry.name)) return [];
    return refs;
  }

  private baseTargets(uri: string, filePath: string): Ref[] {
    const file = openedFile(uri, this.live);
    const refs = this.live.paths.get(filePath) ?? this.live.paths.get(posix.join(posix.dirname(file.rel), filePath)) ?? [];
    return this.live.preferred(refs.filter(ref => uriKey(ref.file.uri) !== uriKey(uri)));
  }

  at(uri: string, pos: Position): Target | undefined {
    const doc = this.buffers.get(uriKey(uri))?.doc;
    if (!doc) return;
    const file = openedFile(uri, this.live);
    const base = this.live.symbolFiles.get(uriKey(uri))?.bases.find(b => covers(span(b.line, b.start, b.path.length), pos));
    if (base) {
      const refs = this.baseTargets(uri, base.path);
      if (refs.length === 1) return { ref: refs[0], range: span(base.line, base.start, base.path.length) };
      return;
    }
    for (const header of doc.sections) {
      if (header.line !== pos.line) continue;
      const range = span(header.line, header.start, header.name.length);
      if (covers(range, pos) || pos.character===header.start-1) return { ref: { ...header, file }, range };
    }
    const entry = doc.entries.find(e => e.line === pos.line);
    if (!entry) return;
    if (/^general$/i.test(entry.section?.name) && /^unittype$/i.test(entry.name) &&
      covers(span(entry.line, entry.start, entry.name.length), pos)) {
      const name = posix.basename(file.rel).replace(/\.ini$/i, "");
      const ref = this.live.units.get(name.toLowerCase())?.find(r => uriKey(r.file.uri) === uriKey(uri));
      if (ref) return { ref, range: span(entry.line, entry.start, entry.name.length) };
    }
    const token = tokens(entry.value, entry.valueStart).find(t => t.start <= pos.character && pos.character <= t.end);
    if (!token) return;
    const refs = this.targets(entry, token.name, referenceContext(doc, uri, this.live));
    if (refs.length === 1) return { ref: refs[0], range: span(entry.line, token.start, token.end - token.start) };
  }

  private inDocument(doc: Doc, uri: string, target: Ref): Occurrence[] {
    const ctx = referenceContext(doc, uri, this.live), matches: Occurrence[] = [];
    const name = target.name.toLowerCase(), literal = !point.test(name) && !(ctx.campaign && missionId.test(name)) && !posix.extname(name);
    if (uriKey(uri) === uriKey(target.file.uri)) {
      const length = doc.lines[target.line]?.slice(target.start, target.start + target.name.length).toLowerCase() === target.name.toLowerCase() ? target.name.length : 0;
      matches.push({ uri, range: span(target.line, target.start, length), declaration: true });
    }
    if (/\.ini$/i.test(target.name)) for (const b of this.live.symbolFiles.get(uriKey(uri))?.bases ?? []) {
      if (this.baseTargets(uri, b.path).some(r => same(r, target))) matches.push({ uri, range: span(b.line, b.start, b.path.length), declaration: false });
    }
    for (const entry of doc.entries) {
      for (const token of tokens(entry.value, entry.valueStart)) {
        if (literal && token.name.toLowerCase() !== name) continue;
        const refs = this.targets(entry, token.name, ctx);
        if (refs.some(ref => same(ref, target)))
          matches.push({ uri, range: span(entry.line, token.start, token.end - token.start), declaration: false, ambiguous: refs.length !== 1 });
      }
    }
    return matches;
  }

  highlights(uri: string, pos: Position) {
    const target = this.at(uri, pos);
    if (!target) return [];
    return this.inDocument(this.buffers.get(uriKey(uri)).doc, uri, target.ref).map(hit => ({
      range: hit.range, kind: hit.declaration ? DocumentHighlightKind.Write : DocumentHighlightKind.Read
    }));
  }

  private async *candidates(target: Ref, cancelled: () => boolean) {
    const name = target.name.toLowerCase();
    const filename = posix.basename(name), stem = posix.parse(filename).name;
    for (const { file, words, headers, bases } of this.live.symbolFiles.values()) {
      if (cancelled()) return;
      if (uriKey(file.uri) === uriKey(target.file.uri) || words.has(name) || words.has(filename) || words.has(stem) ||
        bases.some(b => posix.basename(b.path) === filename) || (point.test(name) && headers.some(h => point.test(h.name))))
        yield { file, doc: await this.read(file) };
    }
  }

  async sectionLenses(uri:string,cancelled:()=>boolean) {
    const doc=this.buffers.get(uriKey(uri))?.doc;
    if (!doc) return [];
    const names=new Set(doc.entries.filter(e=>isColliderDeclaration(e) || /^submodels$/i.test(e.section?.name) ||
      (/^models$/i.test(e.section?.name) && /^submodel\d+$/i.test(e.name))).map(e=>e.value.toLowerCase()));
    const sections=doc.sections.filter(s=>names.has(s.name.toLowerCase()) || point.test(s.name));
    if (!sections.length) return [];
    const hits=new Map(sections.map(s=>[s.line,[] as Location[]]));
    const owner=uriKey(uri), queue=[owner], included=new Set(queue);
    const children=new Map<string,string[]>();
    for (const [key,{file,bases}] of this.live.symbolFiles) for (const base of bases) {
      for (const ref of this.baseTargets(file.uri,base.path)) {
        const parent=uriKey(ref.file.uri);
        if (!children.has(parent)) children.set(parent,[]);
        children.get(parent).push(key);
      }
    }
    for (const key of queue) {
      if (cancelled()) return [];
      for (const child of children.get(key) ?? []) if (!included.has(child)) {included.add(child);queue.push(child);}
      const {file}=this.live.symbolFiles.get(key);
      const source=key===owner ? doc : await this.read(file);
      const ctx=referenceContext(source,file.uri,this.live);
      for (const entry of source.entries) for (const t of tokens(entry.value,entry.valueStart)) {
        if (!names.has(t.name.toLowerCase()) && !point.test(t.name) && !/^\d+$/.test(t.name)) continue;
        for (const ref of this.targets(entry,t.name,ctx)) if (uriKey(ref.file.uri)===owner && hits.has(ref.line))
          hits.get(ref.line).push({uri:file.uri,range:span(entry.line,t.start,t.end-t.start)});
      }
    }
    return sections.map(s=>{
      const locations=hits.get(s.line),range=span(s.line,s.start,s.name.length);
      return {range,command:{title:locations.length+(locations.length===1 ? " reference" : " references"),
        command:locations.length ? "seapower-ini.showReferences" : "",arguments:[uri,range.start,locations]}};
    });
  }

  async references(uri: string, pos: Position, includeDeclaration: boolean, cancelled: () => boolean) {
    const target = this.at(uri, pos);
    if (!target) return [];
    const result: Location[] = [];
    for await (const { file, doc } of this.candidates(target.ref, cancelled))
      for (const hit of this.inDocument(doc, file.uri, target.ref)) if (includeDeclaration || !hit.declaration)
        result.push({ uri: hit.uri, range: hit.range });
    return result;
  }

  async meshUses(target: Ref, meshes: MeshFiles, includeDeclaration: boolean, cancelled: () => boolean, onlyUri?: string): Promise<Occurrence[]> {
    const hits: Occurrence[] = [];
    if (includeDeclaration && (!onlyUri || uriKey(onlyUri) === uriKey(target.file.uri))) hits.push({
      uri: target.file.uri, range: span(target.line, target.start, target.name.length), declaration: true
    });
    for (const { file, words } of this.live.symbolFiles.values()) {
      if (cancelled()) break;
      if ((onlyUri && uriKey(onlyUri) !== uriKey(file.uri)) || !words.has(target.name.toLowerCase())) continue;
      const doc = await this.read(file), ctx = referenceContext(doc, file.uri, this.live), models = new Map();
      for (const entry of doc.entries) {
        if (entry.value !== target.name || !isMesh(entry, ctx.meshColliders)) continue;
        const candidates = this.live.preferred(await meshes.resolve(doc, file.uri, entry, this.live, ctx, models));
        if (candidates.some(ref => same(ref, target))) hits.push({
          uri: file.uri,
          range: span(entry.line, entry.valueStart, entry.value.length), declaration: false
        });
      }
    }
    return hits;
  }

  private writable(file: File) {
    if (file.uri.startsWith("file:")) {
      const url=new URL(file.uri);
      const full=file.full ?? (process.platform==="win32" && !url.host && !/^\/[a-z]:\//i.test(url.pathname) ?
        decodeURIComponent(url.pathname) : fileURLToPath(url));
      if (referenceOrigin(full,this.access.workshopDirectories)) return !isReferenceLocked(full,this.access.workshopDirectories,this.access.referenceExceptions);
    }
    return !/^(Vanilla$|Workshop )/i.test(file.source);
  }

  async renameTarget(uri: string, pos: Position) {
    const target = this.at(uri, pos);
    if (!target || !this.writable(openedFile(uri, this.live)) || !this.writable(target.ref.file)) return;
    const file = this.live.symbolFiles.get(uriKey(target.ref.file.uri));
    if (!file || !this.writable(file.file)) return;
    const doc = await this.read(file.file), name = target.ref.name.toLowerCase();
    const sections = doc.sections.filter(s => s.name.toLowerCase() === name);
    if (sections.length !== 1 || sections[0].line !== target.ref.line || sections[0].start !== target.ref.start) return;
    const declared = doc.entries.some(e => !e.repeated && e.value.toLowerCase()===name && (isColliderDeclaration(e) ||
      (/^(?:models|submodels)$/i.test(e.section?.name) && /^submodel\d+$/i.test(e.name))));
    if (!declared || !this.validPartName(name)) return;
    const source = this.buffers.get(uriKey(uri)).doc;
    const entry = source.entries.find(e => e.line === pos.line);
    if (entry && !partKey.test(entry.name) && !isColliderBinding(entry)) return;
    return target;
  }

  private validPartName(name: string) {
    return /^[\p{L}\p{N}_][\p{L}\p{N}_. -]*$/u.test(name) && name === name.trim() &&
      !/^(?:general|ai|physics|models|submodels|colliders|flightdeck|animations|buoyancy|airgroup|sensordata|performance|opticalview|(?:.*system|magazine|collider|elevator|launchpoint|recoverypoint|taxipath|submodel)\d+|dummy|none|default)$/i.test(name);
  }

  // A same-named header in a derived INI can override the base definition. Renaming it
  // requires choosing which declarations should remain coupled, so leave both intact.
  private checkOverrides(target: Ref, newName: string) {
    const pending = [uriKey(target.file.uri)], seen = new Set(pending);
    while (pending.length) {
      const base = pending.pop();
      for (const { file, bases, headers } of this.live.symbolFiles.values()) {
        const key = uriKey(file.uri);
        if (seen.has(key) || !bases.some(b => this.baseTargets(file.uri, b.path).some(r => uriKey(r.file.uri) === base))) continue;
        if (headers.some(h => [target.name.toLowerCase(), newName.toLowerCase()].includes(h.name.toLowerCase())))
          throw invalid("A derived INI declares the same section name in " + file.rel + ".");
        seen.add(key);
        pending.push(key);
      }
    }
  }

  async rename(uri: string, pos: Position, name: string, version: (uri: string) => number | null, cancelled: () => boolean): Promise<{ documentChanges: TextDocumentEdit[] }> {
    const target = await this.renameTarget(uri, pos);
    if (!target || !this.validPartName(name)) throw invalid("Choose a declared submodel or collider and a valid section name.");
    this.checkOverrides(target.ref, name);
    const changes: TextDocumentEdit[] = [];
    for await (const { file, doc } of this.candidates(target.ref, cancelled)) {
      const hits = this.inDocument(doc, file.uri, target.ref);
      if (!hits.length) continue;
      if (!this.writable(file) || hits.some(h => h.ambiguous)) throw invalid("A reference is read-only or ambiguous in " + file.rel + ".");
      const existing = referenceContext(doc, file.uri, this.live);
      if (name.toLowerCase() !== target.ref.name.toLowerCase() && (existing.locals.has(name.toLowerCase()) ||
        [...existing.inheritedParts,...existing.inheritedColliders].some(r => r.name.toLowerCase() === name.toLowerCase()))) throw invalid("A section named [" + name + "] already exists in " + file.rel + ".");
      changes.push({ textDocument: { uri: file.uri, version: version(file.uri) }, edits: hits.map(hit => ({ range: hit.range, newText: name })) });
    }
    if (cancelled()) throw invalid("The document or index changed during rename. Please retry.");
    return { documentChanges: changes };
  }
}
