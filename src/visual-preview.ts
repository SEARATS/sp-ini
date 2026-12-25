import {field,parse,unitKind} from "./ini";

export function isScenarioPreview(path:string,text:string):boolean {
  if (!/\.ini$/i.test(path) || !/\[\s*mission\s*\]/i.test(text)) return false;
  const {sections}=parse(text);
  return sections.some(s=>/^mission$/i.test(s.name)) && (/(?:^|[\\/])(missions|campaigns)[\\/]/i.test(path) ||
    sections.some(s=>/^(environment|language_\w+|trigger\d+)$/i.test(s.name) || unitKind(s) ||
      /^mission$/i.test(s.name) && s.keys.some(k=>/^(side\d+|playerTaskforce|enemyTaskforce|numberof(?:triggers|.+(?:vessels|submarines|aircraft|helicopters|landunits|biologics)))$/i.test(k.name))));
}

// Only the document being opened determines the mode. A unit may reference
// several materials and even have a submodel named "Textures".
export function isMaterialPreview(path:string,text:string):boolean {
  if (/\.mat$/i.test(path)) return true;
  if (!/\.ini$/i.test(path)) return false;
  if (!/\[\s*(shader|textures|properties)\s*\]/i.test(text)) return false;
  const {sections}=parse(text);
  if (sections.some(s=>/^(models|submodels|mission|colliders)$/i.test(s.name) ||
    unitKind(s) || (/^general$/i.test(s.name) && field(s,"unittype")))) return false;
  return sections.some(s=>/^(shader|textures)$/i.test(s.name) ||
    (/^properties$/i.test(s.name) && s.keys.some(k=>k.name.startsWith("_"))));
}
