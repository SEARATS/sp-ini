import type { Catalog } from "./catalog";
import type { EntityObject } from "./entity-model";
import { readEntityDefinition } from "./entity-selection";
import { field, type parse } from "./ini";
import type { Materials } from "./materials";

function limits(text: string | undefined) {
  if (!text?.trim()) return;
  const parts = text.split(",").map(part => part.trim());
  if (parts.some(part => !part || !Number.isFinite(Number(part)))) return;
  const [a, b] = parts.map(Number);
  if (parts.length === 1) return a > 0 ? [-a / 2, a / 2].join(",") : undefined;
  if (parts.length === 2 && (a || b)) return [a, b].join(",");
}

export function sensorAxes(value?: string) {
  const [first, second] = value?.split("|") ?? [];
  if (!first?.trim()) return [];
  const horizontal = limits(first);
  return [horizontal, second === undefined && !first.includes(",") ? horizontal : limits(second)];
}

export async function resolveSensorArcs(objects: EntityObject[], doc: ReturnType<typeof parse>, catalog: Catalog, materials: Materials) {
  const sections = new Map(doc.sections.map(section => [section.name.toLowerCase(), section]));
  const files = new Map<string, Awaited<ReturnType<typeof readEntityDefinition>>>();
  for (const object of objects) {
    if (object.group !== "Sensors") continue;
    const section = sections.get(object.name.toLowerCase());
    const name = field(section, "systemname")?.value.toLowerCase();
    const file = catalog.ordered(catalog.references.get("sensors")?.get(name) ?? [])[0]?.file;
    if (file && !files.has(file.uri)) files.set(file.uri, await readEntityDefinition(file, catalog, materials));
    const definition = file && files.get(file.uri)?.sections.find(s => s.name.toLowerCase() === name);
    const [baseH, baseV] = sensorAxes(field(definition, "viewarcs")?.value);
    const local = /^(radar|visual)$/i.test(field(section, "type")?.value ?? "");
    const [localH, localV] = sensorAxes(local ? field(section, "viewarcs")?.value : undefined);
    const h = localH ?? baseH, v = localV ?? baseV;
    if (h || v) {
      object.viewArcs = [h, v].join("|");
      object.unitRelativeView = /^visual$/i.test(field(section, "type")?.value ?? "");
    }
  }
}
