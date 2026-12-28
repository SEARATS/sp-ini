// Offsets are UTF-16, like TextDocument.positionAt. The webview validates XML
// with DOMParser and pairs its elements with these spans in document order.
export interface Span {start:number;end:number}
export interface PageElement extends Span {tag:string;fields:Map<string,Span>}
export interface PageChange {index:number;key:string;value:string}
export const bodyKey="#text";
export function pageElements(xml:string) {
  const items:PageElement[]=[];
  const fail=()=>{throw Error("Check the XML syntax in the source editor.");};
  const open=/<([A-Za-z_][\w.:-]*)/y,attr=/\s+([\w.:-]+)\s*=\s*(["'])/y;
  let at=0;
  while ((at=xml.indexOf("<",at))!==-1) {
    const skip=xml.startsWith("<!--",at) ? "-->" : xml.startsWith("<?",at) ? "?>" :
      xml.startsWith("<![CDATA[",at) ? "]]>" : xml.startsWith("</",at) ? ">" : "";
    if (skip) {
      const end=xml.indexOf(skip,at+2);
      if (end<0) fail();
      at=end+skip.length;
      continue;
    }
    if (xml.startsWith("<!",at)) throw Error("DTD and entity declarations are unsupported.");
    open.lastIndex=at;
    const tag=open.exec(xml)?.[1];
    if (!tag) fail();
    const fields=new Map<string,Span>(),start=at;
    at=open.lastIndex;
    for (;;) {
      attr.lastIndex=at;
      const match=attr.exec(xml);
      if (!match) break;
      const [,key,quote]=match,end=xml.indexOf(quote,attr.lastIndex);
      if (end<0 || fields.has(key)) fail();
      fields.set(key,{start:attr.lastIndex,end});
      at=end+1;
    }
    while (/\s/.test(xml[at] ?? "")) at++;
    const self=xml[at]==="/";
    if (self) at++;
    if (xml[at++]!==">") fail();
    if (!self && /^(TextBlock|Run|Button|Bold|Italic|Span)$/.test(tag)) {
      const end=xml.indexOf("<",at);
      if (end>=at && xml.startsWith("</"+tag,end)) fields.set(bodyKey,{start:at,end});
    }
    items.push({tag,start,end:at,fields});
    if (items.length>10000) throw Error("This page exceeds the 10,000 element preview limit.");
  }
  return items;
}

export function encodeXml(text:string) {
  if (typeof text!=="string" || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u.test(text))
    throw Error("Invalid XML character.");
  return text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&apos;").replaceAll("\t","&#9;").replace(/\r\n?|\n/g,"&#10;");
}

export function pageEdits(xml:string,changes:PageChange[]) {
  const items=pageElements(xml),seen=new Set<Span>();
  return changes.map(({index,key,value})=>{
    const field=items[index]?.fields.get(key);
    if (!field || seen.has(field) || /^xmlns(?::|$)/.test(key)) throw Error("Invalid event property.");
    seen.add(field);
    return {...field,text:encodeXml(value)};
  });
}

export function campaignResource(raw:string) {
  const rel=raw.replaceAll("\\","/").replace(/\/$/,"");
  if (!/^campaigns\/[^/]+\/.+/i.test(rel) || rel.split("/").some(s=>!s || /[. ]$/.test(s) || /[<>:"|?*\x00-\x1f]/.test(s))) return;
  return rel;
}

export const raster=/\.(?:png|jpe?g|webp|gif|bmp)$/i;

export function imageKey(source:string) {
  return /^\{Binding\s+(?:DataContext\.)?Assets\[([^\]]+)\](?:,\s*ElementName=\w+)?\}$/.exec(source)?.[1] ?? source;
}
