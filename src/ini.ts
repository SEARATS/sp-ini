import { ignoredRules, ignoreSuffix } from "./ini-edits";
export function tokens(value:string, offset:number) {
  return [...value.matchAll(/[^,|]+/g)].map(match => {
    const name = match[0].trim();
    const start = offset + match.index + match[0].indexOf(name);
    return { name, start, end: start + name.length };
  }).filter(t => t.name);
}
const unitSection = /^(?:Taskforce\d+|Blue|Red|Neutral)(Vessel|Submarine|Aircraft|Helicopter|LandUnit|Biologic)\d+$/i;
const directives = {
  extend: "Add entries to another INI file.",
  prepend: "Load entries before the target INI file.",
  alias: "Use definitions from another INI file.",
  copy: "Create a separate definition based on the source file.",
  repeat: "Repeat a block with named substitutions.",
  end: "Close a repeat block."
};

function sectionGroup(name) {
  return name.toLowerCase().replace(/^(?:taskforce\d+|blue|red|neutral)(?=vessel|submarine|aircraft|helicopter|landunit|biologic)/, "taskforce")
    .replace(/\d+/g, "#");
}

export interface IniSource { uri: string; line: number; header: string; detail?: string; property?:{name:string; headerLine:number} }
export interface IniSection { unitKind?:string; name: string; line: number; start: number; keys: IniEntry[]; comment?: string; source?: IniSource; ignoredProperties?: Set<string> }
export interface IniEntry { name: string; value: string; valueStart: number; line: number; start: number; section?: IniSection; repeated: boolean; source?:IniSource }

export function activeText(line:string) {
  if (/^\s*;/.test(line)) return "";
  // Recognize suppressions written by older extension versions.
  if (line.includes(";") && line.includes("sp-ini-ignore")) line=line.replace(ignoreSuffix,"");
  // Ribbon definitions use pipe-separated hex colors. A following # still starts a comment.
  const colors=line.includes("#")&&/^\s*StripeColors\s*=\s*#[\da-f]{6}(?:[\da-f]{2})?(?:\s*\|\s*#[\da-f]{6}(?:[\da-f]{2})?)*/i.exec(line);
  const prefix=colors?colors[0]:"";
  return prefix+line.slice(prefix.length).split(/#|(?<!:)\/\//,1)[0];
}
export const unitKind=(s?:IniSection)=>s?.unitKind ?? unitSection.exec(s?.name ?? "")?.[1].toLowerCase();

// Large tables can have thousands of rows. Keep first-match semantics and let
// the index expire with the parsed array. Small sections need no allocation.
const fields=new WeakMap<IniEntry[],{length:number;byName:Map<string,IniEntry>}>();
export function field(section:IniSection | undefined,name:string) {
  const keys=section?.keys;
  if (!keys || !name) return;
  if (keys.length<64) return keys.find(k=>k.name.toLowerCase()===name);
  let index=fields.get(keys);
  if (index?.length!==keys.length) {
    const byName=new Map<string,IniEntry>();
    for (const k of keys) {
      const key=k.name.toLowerCase();
      if (!byName.has(key)) byName.set(key,k);
    }
    fields.set(keys,index={length:keys.length,byName});
  }
  return index.byName.get(name);
}
export function isSilhouetteArea(section:string | undefined,key:string) {
  return /^general$/i.test(section ?? "") && /^(frontalarea|sidearea|bottomarea)$/i.test(key);
}

export function sectionDetail(section:IniSection) {
  if (/^mission\d+$/i.test(section.name)) return field(section,"name_en")?.value ||
    section.keys.find(k=>/^name_/i.test(k.name))?.value || section.comment || field(section,"missionfile")?.value;
  const label=field(section,"systemname")?.value || section.comment;
  if (label || !/^taxipath\d+$/i.test(section.name)) return label;
  const from=field(section,"from")?.value, to=field(section,"to")?.value;
  return from && to ? from+" -> "+to : undefined;
}

export function isPlacementField(name:string) {
  return /^(?:mount|attachmentpoint|spawn|despawn|(?:helicopter)?ride|local|mesh|collider)?(?:position|rotation)(?:offset)?$/i.test(name);
}

export const colliderLists = ["Collider","MeshCollider"].map(item=>({
  count:"NumberOf"+item+"s",item,keys:new RegExp("^"+item+"([1-9]\\d*)$","i"),defaultCount:0
}));
export function isColliderDeclaration(entry:IniEntry) {
  return /^colliders$/i.test(entry.section?.name ?? "") && /^(?:mesh)?collider\d+$/i.test(entry.name);
}
export function isColliderBinding(entry:IniEntry) {
  return isColliderDeclaration(entry) || /^(?:hold\d+_)?collider$/i.test(entry.name);
}

function parse(text: string) {
  const lines = text.split(/\r\n|\n|\r/);
  const sections: IniSection[] = [], entries: IniEntry[] = [], issues = [], modifiers = [];
  let section: IniSection, repeat: number;
  for (const [line, raw] of lines.entries()) {
    const start = raw.search(/\S/);
    if (start < 0) continue;
    const value = raw.slice(start);
    const directive = value.startsWith("#!") && /^#!(\w+)\b\s*(.*)/.exec(value.replace(ignoreSuffix, "").trimEnd());
    if (directive) {
      const [, name, args] = directive;
      modifiers.push({ name, args, line, argsStart: start + directive[0].length - args.length });
      if (name === "repeat") {
        if (repeat !== undefined) issues.push({ line, message: "Nested #!repeat block." });
        else repeat = line;
      } else if (name === "end") {
        if (repeat === undefined) issues.push({ line, message: "No matching #!repeat." });
        repeat = undefined;
      } else if (Object.hasOwn(directives, name) && !args.trim()) {
        issues.push({ line, message: "Expected a target path." });
      }
      continue;
    }
    const content = activeText(value).trimEnd();
    if (!content) {
      if (section && value.startsWith("#") && ignoredRules(value).includes("missing-common-property")) {
        const key=/^#\s*([^#;=]+?)\s*=/.exec(value)?.[1];
        if (key) (section.ignoredProperties ??= new Set()).add(key.toLowerCase());
      }
      continue;
    }
    if (content.startsWith("[")) {
      const match = /^\[(.+)\]/.exec(content);
      section = undefined;
      if (!match) issues.push({ line, message: "Expected a [section name]." });
      else if (!/^[ =*-]/.test(match[1])) {
        const comment = value.slice(match[0].length).replace(ignoreSuffix, "").replace(/^\s*(?:#|;|\/\/)/, "").trim();
        section = { name: match[1], line, start: start + 1, keys: [], comment: comment || undefined };
        sections.push(section);
      }
      continue;
    }
    const equals = content.indexOf("=");
    if (equals < 1) {
      issues.push({ line, message: "Expected key=value." });
      continue;
    }
    const key = content.slice(0, equals).trimEnd();
    const tail = content.slice(equals + 1);
    const entry = { name: key, value: tail.trim(), valueStart: start + equals + 1 + tail.length - tail.trimStart().length,
      start, line, section, repeated: repeat !== undefined };
    entries.push(entry);
    section?.keys.push(entry);
  }
  if (repeat !== undefined) issues.push({ line: repeat, message: "Missing #!end." });
  const sides=sections.find(s=>/^sides$/i.test(s.name));
  if (sides) {
    const names=new Set(sides.keys.filter(k=>/^side\d+$/i.test(k.name)).map(k=>k.value.split("|")[0].trim().toLowerCase()));
    for (const s of sections) {
      const unit=/^(.+?)(vessel|submarine|aircraft|helicopter|landunit|biologic)\d+$/i.exec(s.name);
      if (unit && names.has(unit[1].toLowerCase())) s.unitKind=unit[2].toLowerCase();
    }
  }
  return { lines, sections, entries, modifiers, issues };
}

export { parse, sectionGroup, unitSection, directives };

// The document may have changed since the preview was rendered.
export function previewSourceRange(text:string, source:IniSource) {
  const doc=parse(text);
  function nearest<T extends {line:number;name:string}>(items:T[], name:string, line:number) {
    const wanted=name.toLowerCase();
    let best:T | undefined;
    for (const item of items) {
      if (item.name.toLowerCase()!==wanted) continue;
      if (!best || Math.abs(item.line-line)<Math.abs(best.line-line)) best=item;
    }
    return best;
  }
  const headerLine=source.property?.headerLine ?? source.line;
  const section=nearest(doc.sections,source.header,headerLine);
  if (!section) return;
  if (!source.property) return {line:section.line,start:section.start-1,length:section.name.length+2};
  const key=nearest(section.keys,source.property.name,section.line+source.line-headerLine);
  if (key) return {line:key.line,start:key.start,length:key.name.length};
}
