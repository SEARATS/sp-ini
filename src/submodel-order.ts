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
