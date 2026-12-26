import {posix as path} from "node:path";
import {normalize,type Catalog,type IndexedRef} from "./catalog";
import {field,type IniSection} from "./ini";
import {modelResourcePath} from "./model-resource-path";

function resource(folder:string,raw:string) {
  const {file,mirrorObjX}=modelResourcePath(raw);
  const key=path.normalize(normalize(folder+file)), ext=path.extname(file).toLowerCase();
  return {key,stem:ext?key.slice(0,-ext.length):key,ext,mirrorObjX};
}
export const looseObjCode="loose-obj-extension";
export type ModelResource=ReturnType<typeof resource>;
// Mesh CutOut paths are rooted at the mod, independent of the target's ResourcesFolder.
export function cutoutResource(section:IniSection) {
  const root=field(section,"cutoutrootmesh")?.value;
  return root ? resource("",root) : undefined;
}
export function modelResources(section:IniSection,models:IniSection) {
  const root=field(models,"resourcesroot")?.value || field(models,"resourcesmesh")?.value;
  const primary=root ? [resource(field(models,"resourcesfolder")?.value || "",root)] : [];
  const folder=field(section,"resourcesmeshfolder")?.value, alternate=field(section,"rootmesh")?.value;
  if (section!==models && folder && alternate) primary.push(resource(folder,alternate));
  return primary;
}
export function resourceFiles(catalog:Catalog,r:ModelResource):IndexedRef[] {
  const exact=r.ext===".obj" ? catalog.assets.get(r.key) : undefined;
  if (exact?.length) return catalog.ordered(exact);
  const mirror=catalog.mirrorModels.get(r.stem) ?? [];
  // A loose file in a mod isn't a compiled Unity Resources asset.
  const unity=[".prefab",".fbx",".blend",".obj"].flatMap(ext=>catalog.assets.get(r.stem+ext) ?? [])
    .filter(ref=>ref.file.source==="Resources" || ref.file.source==="Unity mirror" || /[\\/]Assets[\\/]Resources[\\/]/i.test(ref.file.full));
  return catalog.ordered([...unity,...mirror]);
}
