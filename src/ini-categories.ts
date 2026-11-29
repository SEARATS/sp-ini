import type {parse} from "./ini";

export interface Category {line:number;name:string;level:number}
const bracket=/^\s*\[\s*[-=*]{2,}\s*(.*?)\s*[-=*]{2,}\s*\]\s*(?:(?:#|;|\/\/).*)?$/;
const comment=/^\s*(?:#|;|\/\/)\s*[-=*]{2,}\s*(.*?)\s*[-=*]{2,}\s*$/;
const aiGroup=/^\s*#\s*(Sensors|Offen[cs]e|Defen[cs]e|Special)\s*$/i;

export function iniCategories(doc:ReturnType<typeof parse>) {
  const categories:Category[]=[],propertyGroups=new Map<number,string[]>();
  const headers=new Map(doc.sections.map(s=>[s.line,s]));
  const entries=new Map(doc.entries.map(k=>[k.line,k]));
  let pending:Category[]=[],section:string;
  for (const [line,raw] of doc.lines.entries()) {
    const divider=bracket.exec(raw),header=headers.get(line);
    if (divider || header) {
      categories.push(...pending);pending=[];
      if (divider && /[\p{L}\p{N}]/u.test(divider[1])) categories.push({line,name:divider[1],level:/^\s*\[\s+[=*]/.test(raw) ? 2 : /^\s*\[\s+-/.test(raw) ? 3 : 1});
      section=header?.name;
    } else if (entries.has(line)) {
      if (pending.length) propertyGroups.set(line,pending.map(c=>c.name));
      pending=[];
    } else {
      const label=(comment.exec(raw) ?? (/^ai$/i.test(section ?? "") && aiGroup.exec(raw)))?.[1];
      if (label && /[\p{L}\p{N}]/u.test(label)) pending.push({line,name:label,level:4});
      if (/^\s*#!/.test(raw)) pending=[];
    }
  }
  categories.push(...pending);
  return {categories,propertyGroups};
}
