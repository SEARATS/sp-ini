import { field, type IniEntry, type parse } from "./ini";

export function submodelOrder(doc:ReturnType<typeof parse>) {
  const list=doc.sections.find(s=>/^submodels$/i.test(s.name));
  const models=doc.sections.find(s=>/^models$/i.test(s.name));
  const entries=list?.keys ?? (models?.keys ?? []).filter(k=>/^submodel\d+$/i.test(k.name))
    .sort((a,b)=>Number(a.name.slice(8))-Number(b.name.slice(8)));
  const registered=new Map<string,IniEntry>();
  for (const entry of entries) {
    const id=entry.value.toLowerCase();
    if (!registered.has(id)) registered.set(id,entry);
  }
  const ordinal=new Map([...registered.keys()].map((id,i)=>[id,i]));
  const late=new Map<string,IniEntry>();
  for (const section of doc.sections) {
    const id=section.name.toLowerCase(), parent=field(section,"parent");
    if (parent && ordinal.get(parent.value.toLowerCase())>ordinal.get(id))
      late.set(id,parent);
  }
  return {late,registered,list};
}

// A root attachment is valid by itself. Only suggest checking it for two
// registered meshes from the same donor used together on a moving mount.
export function detachedMounts(doc:ReturnType<typeof parse>,registered:Map<string,IniEntry>) {
  const parts=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
  const result=new Map<IniEntry,string>();
  for (const system of doc.sections) {
    const radar=/^SensorSystem\d+$/i.test(system.name) && /^radar$/i.test(field(system,"type")?.value);
    if (!radar && (!/^WeaponSystem\d+$/i.test(system.name) || !/^true$/i.test(field(system,"ismountrotatable")?.value))) continue;
    const key=radar ? "radar" : "containerbase";
    if (field(system,key+"parent")) continue;
    const base=field(system,"mount")?.value.toLowerCase(), child=field(system,key)?.value.toLowerCase();
    if (!base || !child || base===child || !registered.has(base) || !registered.has(child)) continue;
    const mount=parts.get(base), part=parts.get(child), parent=field(part,"parent");
    if (!parent || !/^rootobject$/i.test(parent.value)) continue;
    if (![mount,part].every(s=>field(s,"mesh")?.value && !/^dummy$/i.test(field(s,"mesh").value))) continue;
    if (!["rootmesh","resourcesmeshfolder"].every(k=>field(mount,k)?.value &&
        field(mount,k).value.toLowerCase()===field(part,k)?.value.toLowerCase())) continue;
    result.set(parent,mount.name);
  }
  return result;
}
