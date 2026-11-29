import { iniCategories } from "./ini-categories";
import { parse } from "./ini";

function iniFolds(lines:string[], doc=parse(lines.join("\n"))) {
  const levels=new Map(iniCategories(doc).categories.map(c=>[c.line,c.level]));
  const stack:{line:number;level:number}[]=[], ranges:{startLine:number;endLine:number}[]=[];
  let end=-1;
  function close(level:number) {
    while (stack.length && stack.at(-1).level>=level) {
      const {line}=stack.pop();
      if (end>line) ranges.push({startLine:line,endLine:end});
    }
  }
  for (const [line,text] of lines.entries()) {
    const level=levels.get(line) ?? (/^\s*\[/.test(text) ? 5 : undefined);
    if (level!==undefined) {
      close(level);
      stack.push({line,level});
    }
    if (/\S/.test(text)) end=line;
  }
  close(0);
  return ranges.sort((a,b)=>a.startLine-b.startLine);
}

function objFolds(document) {
  const ranges = [];
  let object, group, end;
  function close(start) {
    if (end > start) ranges.push({ startLine: start, endLine: end });
  }
  for (let line = 0; line < document.lineCount; line++) {
    const text = document.lineAt(line).text.trimStart();
    if (!text) continue;
    const header = /^([og])(?:\s|$)/.exec(text);
    if (header) {
      close(group);
      group = undefined;
      if (header[1] === "o") {
        close(object);
        object = line;
      } else group = line;
    }
    end = line;
  }
  close(group);
  close(object);
  return ranges.sort((a, b) => a.startLine - b.startLine);
}

export { iniFolds, objFolds };
