import { DiagnosticSeverity, Range, type Diagnostic } from "vscode-languageserver/node";
import { type Catalog, uriKey } from "./catalog";
import { field, type IniSection, type parse } from "./ini";

export function vesselLocalization(doc:ReturnType<typeof parse>, catalog:Catalog, uri:string):Diagnostic[] {
  const rel=catalog?.filesByUri.get(uriKey(uri))?.rel ?? uri;
  const match=/(?:^|\/)vessels\/([^/]+?)(_variants)?\.ini$/i.exec(rel);
  if (!catalog || !match || doc.modifiers.some(m=>m.name==="extend" || m.name==="prepend")) return [];
  const [,id,variants]=match;
  if (!variants && !catalog.paths.has("vessels/"+id.toLowerCase()+"_variants.ini")) return [];
  const general=doc.sections.find(s=>/^general$/i.test(s.name));
  const names=catalog.cardDictionaries.get("language_en/vessel_names")?.get(id.toLowerCase());
  const dictionary="["+id+"] in the English vessel_names dictionary";
  const issues:Diagnostic[]=[];
  function warn(section:IniSection | undefined,message:string) {
    const line=section?.line ?? 0, start=section?.start ?? 0;
    issues.push({code:"missing-vessel-localization",source:"Sea Power INI",severity:DiagnosticSeverity.Warning,
      range:Range.create(line,start,line,section ? start+section.name.length : doc.lines[line].length),message});
  }
  function label(key:string) {
    const parts=names?.get(key.toLowerCase())?.split(",");
    return (key==="Type" ? parts?.[1] ?? parts?.[0] : parts?.[0])?.trim();
  }
  if (!variants) {
    if (!names) warn(general,"Missing "+dictionary+". Sea Power cannot display this vessel’s English name or type.");
    else {
      const missing=["Type","Default"].filter(key=>!label(key));
      if (missing.length) warn(general,"Missing "+missing.join(" and ")+" for "+dictionary+".");
    }
  } else if (names) {
    const count=Number(field(general,"numberofvariants")?.value ?? 0);
    for (const section of doc.sections) {
      const variant=/^Variant([1-9]\d*)$/i.exec(section.name);
      if (variant && Number(variant[1])<=count && !label(section.name))
        warn(section,"Missing "+section.name+" for "+dictionary+".");
    }
  }
  return issues;
}
