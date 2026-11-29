import { Range, TextEdit } from "vscode-languageserver/node";
import type { Color, ColorInformation, Position, SelectionRange, SignatureHelp } from "vscode-languageserver";
import { type parse, sectionGroup } from "./ini";
import { family } from "./catalog";
import { flightDeckUnit } from "./unit-context";
import { symbols } from "./features";
import { valueRule } from "./values";

type Doc = ReturnType<typeof parse>;
const span = (line: number, start: number, end: number) => Range.create(line, start, line, end);
const contains = (r: Range, p: Position) => (p.line > r.start.line || p.line === r.start.line && p.character >= r.start.character) &&
  (p.line < r.end.line || p.line === r.end.line && p.character <= r.end.character);

export function signature(doc: Doc, uri: string, pos: Position, catalog): SignatureHelp | null {
  const entry = doc.entries.find(e => e.line === pos.line);
  if (!entry?.section || pos.character <= doc.lines[pos.line].indexOf("=")) return null;
  const raw = doc.lines[pos.line].slice(entry.valueStart, pos.character);
  if (/[#;]|\/\//.test(raw)) return null;
  const key = entry.name.toLowerCase(), section = sectionGroup(entry.section.name);
  const rule = valueRule(family(uri, doc), entry.section.name, entry.name, catalog,entry.section);
  let fields: string[], separator = ",", prefix = raw;
  const waypoint = flightDeckUnit(section, key, "0,0,0");
  if (/waypoints?$/.test(key) && waypoint) {
    fields = waypoint === "uu" ? ["X (uu)", "Y (uu)", "Z (uu)"] : ["X (nmi)", "Altitude (ft)", "Z (nmi)"];
    prefix = raw.split("|").at(-1);
  } else if (rule?.type === "step") {
    fields = ["Time", "Position (X, Y, Z)", "Rotation (X, Y, Z)", "Smoothness"];
    separator = "|";
  } else if (/^(?:firingarcs|elevationarc)$/.test(key)) {
    fields = ["Minimum (°)", "Maximum (°)"];
    prefix = raw.split("|").at(-1);
  } else if (/^(?:position|mountposition|rideposition|spawnposition|despawnposition|recoveryposition|exitposition|holdposition|scale)$/.test(key) ||
    (rule?.type === "vector3" && /position|rotation|offset|direction/.test(key))) {
    fields = ["X", "Y", "Z"];
  } else if (section === "properties" && /^(float|int|color)\s*,/i.test(entry.value)) {
    fields = ["Type", "Value"];
  } else return null;
  return {
    signatures: [{ label: entry.name + "=" + fields.join(separator + " "), parameters: fields.map(label => ({ label })) }],
    activeSignature: 0, activeParameter: Math.min(fields.length - 1, prefix.split(separator).length - 1)
  };
}

// Normalize only whitespace around the assignment operator. Values and inline comments stay byte-for-byte intact.
export function formatIni(doc: Doc, range?: Range): TextEdit[] {
  const edits: TextEdit[] = [];
  for (const entry of doc.entries) {
    const raw = doc.lines[entry.line], start = entry.start + entry.name.length;
    const match = /^[ \t]*=[ \t]*/.exec(raw.slice(start));
    if (!match || match[0] === "=") continue;
    const r = span(entry.line, start, start + match[0].length);
    if (range && (!contains(range, r.start) || !contains(range, r.end))) continue;
    const value = raw.slice(r.end.character);
    const replacement = !entry.value && /^(#|;|\/\/)/.test(value) ? "= " : "=";
    if (match[0] !== replacement) edits.push(TextEdit.replace(r, replacement));
  }
  return edits;
}

export function selectionRanges(doc: Doc, positions: Position[]): SelectionRange[] {
  const roots = symbols(doc), last = doc.lines.length - 1;
  return positions.map(p => {
    let selection: SelectionRange = { range: Range.create(0, 0, last, doc.lines[last].length) };
    function narrow(range: Range) {
      if (contains(range, p) && contains(selection.range, range.start) && contains(selection.range, range.end) &&
        !(contains(range, selection.range.start) && contains(range, selection.range.end))) selection = { range, parent: selection };
    }
    let children = roots;
    while (children?.length) {
      const node = children.find(s => contains(s.range, p));
      if (!node) break;
      narrow(node.range);
      children = node.children;
    }
    narrow(span(p.line, 0, doc.lines[p.line].length));
    const entry = doc.entries.find(e => e.line === p.line);
    if (entry) {
      narrow(span(p.line, entry.start, entry.start + entry.name.length));
      narrow(span(p.line, entry.valueStart, entry.valueStart + entry.value.length));
      for (const group of entry.value.matchAll(/[^|]+/g)) {
        const start = entry.valueStart + group.index;
        narrow(span(p.line, start, start + group[0].length));
        for (const part of group[0].matchAll(/[^,]+/g)) {
          const at = start + part.index + part[0].length - part[0].trimStart().length;
          narrow(span(p.line, at, at + part[0].trim().length));
        }
      }
    } else {
      const header = doc.sections.find(s => s.line === p.line);
      if (header) narrow(span(p.line, header.start, header.start + header.name.length));
    }
    return selection;
  });
}

const namedColors: Record<string, string> = {
  red: "ff0000", cyan: "00ffff", blue: "0000ff", darkblue: "0000a0", lightblue: "add8e6",
  purple: "800080", yellow: "ffff00", lime: "00ff00", fuchsia: "ff00ff", white: "ffffff", silver: "c0c0c0", grey: "808080",
  black: "000000", orange: "ffa500", brown: "a52a2a", maroon: "800000", green: "008000", olive: "808000", navy: "000080",
  teal: "008080", aqua: "00ffff", magenta: "ff00ff"
};

export function materialColors(doc: Doc): ColorInformation[] {
  const result: ColorInformation[] = [];
  for (const entry of doc.entries) {
    if (entry.section?.name.toLowerCase() !== "properties") continue;
    const match = /^Color\s*,\s*(\{\*\}[\da-f]+|[a-z]+)(?=\s*(?:$|,))/i.exec(entry.value);
    if (!match) continue;
    const raw = match[1];
    let hex = raw.startsWith("{*}") ? raw.slice(3) : namedColors[raw.toLowerCase()];
    if (!hex || ![3, 4, 6, 8].includes(hex.length)) continue;
    if (hex.length <= 4) hex = [...hex].map(c => c + c).join("");
    const [red, green, blue, alpha = 1] = hex.match(/../g).map(s => parseInt(s, 16) / 255);
    const end = entry.valueStart + match[0].length;
    result.push({ range: span(entry.line, end - raw.length, end), color: { red, green, blue, alpha } });
  }
  return result;
}

export function presentColor(color: Color, range: Range, original: string) {
  const bytes = [color.red, color.green, color.blue];
  if (color.alpha < 1 || /^(?:\{\*\}|#)(?:[\da-f]{4}|[\da-f]{8})$/i.test(original)) bytes.push(color.alpha);
  const label = "{*}" + bytes.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
  return [{ label, textEdit: TextEdit.replace(range, label) }];
}
