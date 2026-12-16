import type {KitPart} from "./kitbash-library";

const key=(p:KitPart)=>[p.folder,p.root,p.mesh,p.materialFolder,p.material,p.diffuse,p.normal,p.specular,p.scale].join("\0").toLowerCase();
const words=(value:string)=>value.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ").toLowerCase();

export function meshFilter(query:string) {
  const terms=words(query).trim().split(/\s+/);
  return (item:Pick<KitPart,"mesh"|"donor">,extra="")=>{
    const fields=words(item.mesh+" "+item.donor+" "+extra);
    return terms.every(term=>fields.includes(term));
  };
}

export function kitMatches(parts:Map<string,KitPart>,query:string,saved:Set<string>,limit=12) {
  const text=query.toLowerCase().trim(),tokens=text.split(/\s+/);
  if (!text) return [];
  const hits:KitPart[][]=[[],[],[],[]];
  const matches=meshFilter(query);
  const seen=new Set([...saved].map(id=>parts.get(id)).filter(Boolean).map(key));
  for (const p of parts.values()) {
    const mesh=p.mesh.toLowerCase();
    if (!matches(p,[p.section,p.material,p.hullName,...(p.systemLabels??[]),...(p.shapeTags??[])].join(" "))) continue;
    const identity=key(p);
    if (seen.has(identity)) continue;
    seen.add(identity);
    const rank=mesh===text?0:mesh.startsWith(text)?1:tokens.every(t=>mesh.includes(t))?2:3;
    if (hits[rank].length<limit) hits[rank].push(p);
  }
  return hits.flat().slice(0,limit);
}
