import {parse,field} from "./ini";

// A copy opened outside the game or a mod workspace has no _info.ini marker.
// Require a unit declaration and a model binding, not just an INI extension.
export function isLooseUnitIni(path:string,text:string) {
  if (!/\/(vessels|aircraft|land_units|biologic|ammunition)\/[^/]+\.ini$/i.test(path)) return false;
  const {sections}=parse(text);
  const general=sections.find(s=>/^general$/i.test(s.name));
  const models=sections.find(s=>/^models$/i.test(s.name));
  return !!field(general,"unittype")?.value &&
    ["resourcesmesh","assetbundlemesh","mesh"].some(key=>!!field(models,key)?.value);
}
