import {parse,type IniSection} from "./ini";

// Leave blank lines and comments separating sections in the parent file.
export function lastLine(s:IniSection) {
  return s.keys.at(-1)?.line??s.line;
}

export function sectionSource(doc:ReturnType<typeof parse>,s:IniSection) {
  return doc.lines.slice(s.line,lastLine(s)+1).join("\n");
}

export function readSection(name:string,source:string,original?:string) {
  const doc=parse(source),s=doc.sections[0];
  if(!s||s.name!==name||s.line!==0||doc.sections.length!==1||
    doc.lines.slice(1).some(line=>line.trimStart().startsWith("[")))
    throw Error("Keep the ["+name+"] header and edit only this section.");
  if(doc.modifiers.length)throw Error("Edit INI directives in the source editor.");
  // Some vanilla briefings contain paragraphs without an INI key.
  // Preserve them when editing nearby fields, but reject new invalid lines.
  if(doc.issues.length) {
    const existing=new Set(original?.split(/\r\n|\n|\r/));
    for(const issue of doc.issues)if(!existing.delete(doc.lines[issue.line]))
      throw Error("Line "+(issue.line+1)+". "+issue.message);
  }
  return s;
}
