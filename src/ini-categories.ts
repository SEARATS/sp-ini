import type {parse} from "./ini";

export interface Category {line:number;name:string;level:number}
const bracket=/^(\s*\[)(\s*)([-=*]{2,})(\s*)(.*?)(\s*)([-=*]{2,})(\s*)(\]\s*(?:(?:#|;|\/\/).*)?)$/;
function divider(raw:string) {
  const match=bracket.exec(raw);
  if (!match || !/[\p{L}\p{N}]/u.test(match[5])) return;
  const level=!match[2] ? 1 : match[3].startsWith("-") ? 3 : 2;
  return {match,name:match[5],level};
}

export function promotedDivider(raw:string) {
  const heading=divider(raw);
  if (!heading || heading.level===1) return;
  const [,open,padLeft,left,before,name,after,right,padRight,close]=heading.match;
  return heading.level===2 ? open+left+before+name+after+right+close :
    open+padLeft+"=".repeat(left.length)+before+name+after+"=".repeat(right.length)+padRight+close;
}
const comment=/^\s*(?:#|;|\/\/)\s*[-=*]{2,}\s*(.*?)\s*[-=*]{2,}\s*$/;
const aiGroup=/^\s*#\s*(Sensors|Offen[cs]e|Defen[cs]e|Special)\s*$/i;

export function iniCategories(doc:ReturnType<typeof parse>) {
  const categories:Category[]=[],propertyGroups=new Map<number,string[]>();
  const headers=new Map(doc.sections.map(s=>[s.line,s]));
  const entries=new Map(doc.entries.map(k=>[k.line,k]));
  let pending:Category[]=[],section:string;
  for (const [line,raw] of doc.lines.entries()) {
    const heading=divider(raw),header=headers.get(line);
    if (heading || bracket.test(raw) || header) {
      categories.push(...pending);pending=[];
      if (heading) categories.push({line,name:heading.name,level:heading.level});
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
