import type {Receipt} from "./companion-status";

// A location is meaningful only in the document that triggered this reload.
// Do not interpret paths from the game as instructions to open other files.
export function gameProblems(receipt:Receipt, text:string) {
  const lines=text.split(/\r?\n/);
  const messages=new Set(receipt.errors ?? []);
  if (receipt.outcome==="failed") messages.add(receipt.message || "Sea Power could not reload this preview.");
  const problems=new Map<string,{line:number;message:string}>();
  for (const raw of messages) {
    const message=raw.replace(/<\/?(?:b|i|color)(?:=[^>]*)?>/gi,"").trim();
    if (!message) continue;
    const number=message.match(/(?:\bline\s*[:#=]?\s*|\.ini[:(]\s*)(\d+)\b/i);
    let line=Number(number?.[1])-1;
    if (!(line>=0 && line<lines.length)) {
      const section=message.match(/\[([^\]\r\n]+)\]/)?.[1]?.toLowerCase();
      const key=message.match(/\b(?:key|property)\s*[:=]?\s*['"]?([\w.-]+)/i)?.[1]?.toLowerCase();
      const matches:number[]=[], headers:number[]=[];
      let current:string|undefined;
      for (const [index,value] of lines.entries()) {
        const header=value.match(/^\s*\[([^\]]+)\]/);
        if (header) {
          current=header[1].toLowerCase();
          if (section && current===section) headers.push(index);
        } else if (key && (!section || current===section)
          && value.match(/^\s*([\w.-]+)\s*=/)?.[1]?.toLowerCase()===key) matches.push(index);
      }
      // Anchor file-level problems at the start instead of guessing between duplicate keys.
      line=matches.length===1 ? matches[0] : headers.length===1 ? headers[0] : 0;
    }
    problems.set(line+"\n"+message,{line,message});
  }
  return [...problems.values()];
}
