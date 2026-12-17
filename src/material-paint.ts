import {field,parse,type IniSource} from "./ini";
import {parseMaterialColor} from "./material-color";

// Only author a new material for shader families with a known _Color tint.
export function stockPaint(material?:{shader:string;references?:Record<string,string>}) {
  if (!material || !/^Marmoset\/(Self-Illumin\/)?Bumped Specular IBL$/.test(material.shader)) return;
  const {shader,references}=material;
  if (!references?._MainTex || Object.entries(references).some(([slot,path])=>
    !/^_(MainTex|SpecTex|BumpMap|Illum)$/.test(slot) ||
    !/^[\w ()-]+(?:\/[\w ()-]+)*$/.test(path) || path.trim()!==path)) return;
  return {shader,references};
}

export function stockTemplate(stock:ReturnType<typeof stockPaint>) {
  if (!stockPaint(stock)) throw Error("This material has no verified texture references.");
  return ["[Shader]","Path="+stock.shader,"","[Textures]",
    ...Object.entries(stock.references).map(([slot,path])=>slot+"="+path),""].join("\n");
}

export function paintedMaterial(text:string,hex:string) {
  if (!/^#[\da-f]{6}$/i.test(hex)) throw Error("Enter a six-digit hex color.");
  const doc=parse(text),sections=doc.sections.filter(s=>/^properties$/i.test(s.name));
  if (sections.length>1 || doc.modifiers.length) throw Error("Use a single, non-templated material to edit color.");
  const section=sections[0],key=field(section,"_basecolor") ?? field(section,"_color");
  const eol=text.includes("\r\n")?"\r\n":"\n";
  let value="Color,{*}"+hex.slice(1).toUpperCase();
  if (key) {
    const color=parseMaterialColor(key.value);
    if (!color || section.keys.filter(k=>k.name.toLowerCase()===key.name.toLowerCase()).length>1)
      throw Error("Resolve the material's color property before editing.");
    if (color.alpha!==1 || /(?:\{\*\}|#)(?:[\da-f]{4}|[\da-f]{8})$/i.test(key.value))
      value+=Math.round(color.alpha*255).toString(16).padStart(2,"0").toUpperCase();
    const line=doc.lines[key.line];
    doc.lines[key.line]=line.slice(0,key.valueStart)+value+line.slice(key.valueStart+key.value.length);
    return doc.lines.join(eol);
  }
  if (!section) return text.trimEnd()+eol+eol+"[Properties]"+eol+"_Color="+value+eol;
  doc.lines.splice(section.line+1,0,"_Color="+value);
  return doc.lines.join(eol);
}

export function materialSlot(text:string,source:IniSource) {
  const doc=parse(text);
  const matching=doc.sections.filter(s=>s.name.toLowerCase()===source.header.toLowerCase());
  const section=matching.length===1 && matching[0].line===source.line ? matching[0] : undefined;
  const root=section?.name.toLowerCase()==="models";
  const name=root?"resourcesmaterial":"material";
  const entries=section?.keys.filter(k=>k.name.toLowerCase()===name);
  if (entries?.length!==1 || entries[0].repeated) throw Error("Select a part with one explicit material.");
  const folder=(s:typeof section)=>field(s,"resourcesmaterialfolder")?.value;
  const models=doc.sections.find(s=>/^models$/i.test(s.name));
  return {entry:entries[0],folder:folder(section) ?? folder(models) ?? field(models,"resourcesfolder")?.value ?? ""};
}
