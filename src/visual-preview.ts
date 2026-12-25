import {field,parse,unitSection} from "./ini";

export function isScenarioPreview(path:string,text:string):boolean {
  return /\.ini$/i.test(path) && /\[\s*mission\s*\]/i.test(text) &&
    parse(text).sections.some(s=>/^mission$/i.test(s.name));
}

// Only the document being opened determines the mode. A unit may reference
// several materials and even have a submodel named "Textures".
export function isMaterialPreview(path:string,text:string):boolean {
  if (/\.mat$/i.test(path)) return true;
  if (!/\.ini$/i.test(path)) return false;
  if (!/\[\s*(shader|textures|properties)\s*\]/i.test(text)) return false;
  const {sections}=parse(text);
  if (sections.some(s=>/^(models|submodels|mission|colliders)$/i.test(s.name) ||
    unitSection.test(s.name) || (/^general$/i.test(s.name) && field(s,"unittype")))) return false;
  return sections.some(s=>/^(shader|textures)$/i.test(s.name) ||
    (/^properties$/i.test(s.name) && s.keys.some(k=>k.name.startsWith("_"))));
}
