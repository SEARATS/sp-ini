import {parse,type IniSection} from "./ini";
import {editIniSections,scenarioDraftChanges,type Scenario} from "./scenario";

// Leave blank lines and comments separating triggers in the parent file.
function lastLine(s:IniSection) {
  return s.keys.at(-1)?.line??s.line;
}

export function triggerSource(doc:Scenario,s:IniSection) {
  return doc.lines.slice(s.line,lastLine(s)+1).join("\n");
}

export function readTrigger(name:string,source:string) {
  const doc=parse(source),s=doc.sections[0];
  if(!/^Trigger\d+$/i.test(name)||s?.name!==name||s.line!==0||doc.sections.length!==1||
    doc.lines.slice(1).some(line=>line.trimStart().startsWith("[")))
    throw Error("Keep the ["+name+"] header and edit only this trigger.");
  if(doc.modifiers.length)throw Error("Edit INI directives in the source editor.");
  const issue=doc.issues[0];
  if(issue)throw Error("Line "+(issue.line+1)+". "+issue.message);
  return s;
}

// Overlay form changes on the current text draft without touching source
// comments, key spelling or any other trigger.
export function withTriggerEdits(source:string,drafts:ReadonlyMap<string,string>) {
  if(!drafts.size)return source;
  const doc=parse(source);
  return editIniSections(source,doc,scenarioDraftChanges(doc.sections[0],drafts)).replace(/\n$/,"");
}

export function replaceTrigger(text:string,name:string,source:string) {
  const doc=parse(text),matches=doc.sections.filter(s=>s.name.toLowerCase()===name.toLowerCase());
  if(doc.modifiers.length||matches.length!==1||!doc.sections.some(s=>/^Mission$/i.test(s.name)))
    throw Error("Cannot edit this trigger safely. Open the scenario in source.");
  const s=matches[0];
  readTrigger(s.name,source);
  const lines=text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g);
  const end=lastLine(s),separator=lines[end].match(/(\r\n|\n|\r)$/)?.[0]??"";
  const eol=text.match(/\r\n|\n|\r/)?.[0]??"\n";
  lines.splice(s.line,end-s.line+1,source.replace(/\r\n|\n|\r/g,eol)+separator);
  return lines.join("");
}
