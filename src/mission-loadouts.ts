import {field,type IniSection,type parse} from "./ini";

type RecordEntry={rank:number;mode?:string;base?:string;names?:string[]};
const aircraftId=(path:string)=>/(?:^|[\\/])aircraft[\\/]([^\\/]+)\.ini$/i.exec(path)?.[1].toLowerCase();

// Index declarations alongside the catalog. A replacement without a list must
// shadow older definitions, while an unrelated patch should leave it alone.
export class MissionLoadouts {
  private readonly files=new Map<string,RecordEntry[]>();

  add(rank:number,rel:string,targets:string[],doc:ReturnType<typeof parse>) {
    const resolve=(path:string)=>aircraftId(/[\\/]/.test(path)?path:rel.slice(0,rel.lastIndexOf("/")+1)+path);
    for(const path of targets) {
      const id=resolve(path);
      if(!id||/_(squadrons|variants)$/.test(id))continue;
      const directive=doc.modifiers.find(m=>/^(extend|prepend|alias|copy)$/.test(m.name));
      const section=doc.sections.find(s=>/^weaponsystems$/i.test(s.name));
      const list=field(section,"availableloadouts");
      const names=list?.value.split(",").map(s=>s.trim()).filter(Boolean);
      const base=directive&&resolve(directive.args.trim());
      if(!this.files.has(id))this.files.set(id,[]);
      this.files.get(id).push({rank,mode:directive?.name,base,
        names:!list?undefined:list.repeated||/[{}]/.test(list.value)?[]:names});
    }
  }

  choices(type:string,seen=new Set<string>()):string[] {
    const id=type?.toLowerCase(),files=this.files.get(id);
    if(!files||seen.has(id))return [];
    seen.add(id);
    const ordered=files.slice().sort((a,b)=>a.rank-b.rank);
    const base=ordered.find(f=>f.mode!=="extend"&&f.mode!=="prepend");
    if(!base)return [];
    const patch=(mode:string)=>ordered.find(f=>f.mode===mode&&f.names&&f.rank<=base.rank)?.names;
    const names=patch("extend")??base.names??(base.base?this.choices(base.base,seen):patch("prepend"));
    return names?.length?[...new Set(["Default",...names])]:[];
  }

  invalid(section:IniSection,value:string) {
    if(!value||/^(default|empty|ferry|random|none)$/i.test(value)||/[{},|]/.test(value))return;
    const type=field(section,"type")?.value;
    const names=this.choices(type);
    if(names.length&&!names.some(n=>n.toLowerCase()===value.toLowerCase()))return {type,names};
  }
}
