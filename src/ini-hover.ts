import {campaignKeys} from "./campaign-fields";
import {family,type Catalog} from "./catalog";
import {field,isColliderDeclaration,isPlacementField,sectionDetail,type IniEntry,type IniSection,type parse} from "./ini";
import {unitHints} from "./unit-hints";
import {isSystemAssociation} from "./section-targets";
import {expected,valueRule} from "./values";

type Doc=ReturnType<typeof parse>;
// Keep user-authored labels, values and comments literal in Markdown.
export function code(value:string) {
  const fence="\x60".repeat(1+Math.max(0,...(value.match(/\x60+/g) ?? []).map(s=>s.length)));
  return fence+" "+value+" "+fence;
}
export const markdown=(value:string)=>({contents:{kind:"markdown" as const,value}});

export function sectionHeading(s:IniSection) {
  const detail=sectionDetail(s);
  return code("["+s.name+"]")+(detail ? " "+code(detail) : "");
}

export function sectionDetails(doc:Doc,s:IniSection,hasPreview=false) {
  if (/^mission[1-9]\d*$/i.test(s.name) && doc.sections.some(section=>/^campaign$/i.test(section.name))) {
    const id=s.name.slice(7);
    const children=doc.sections.filter(child=>/^mission\d+$/i.test(child.name) &&
      field(child,"parents")?.value.split(",").some(parent=>parent.trim()===id));
    const rows=s.keys.filter(k=>/^(type|missionfile|filepath_en|parents|isUnlocked|requiredresult|unlockbyvariable(?:and|or))$/i.test(k.name))
      .map(k=>code(k.name+"="+k.value));
    if (children.length) rows.push("Prerequisite for "+children.map(sectionHeading).join(", "));
    return [sectionHeading(s),...rows].join("\n\n");
  }
  if (/^colliders$/i.test(s.name)) {
    const defs=new Map(doc.sections.map(item=>[item.name.toLowerCase(),item]));
    const list=s.keys.filter(isColliderDeclaration);
    const rows=list.map(k=>{
      const target=defs.get(k.value.toLowerCase()),mesh=/^mesh/i.test(k.name);
      const type=target?.keys.find(e=>/^collider$/i.test(e.name))?.value;
      return "- "+code(k.value)+" · "+(!target ? "missing section" : mesh ? "mesh"+(type ? " "+code(type) : "") : code(type || "Box"));
    });
    return [sectionHeading(s)+" · "+list.length+" listed",...rows].join("\n");
  }
  if(/^measured$/i.test(s.name)){
    const general=doc.sections.find(t=>/^general$/i.test(t.name));
    const rows=["FrontalArea","SideArea","BottomArea","Volume"].flatMap(key=>{
      const baked=field(s,key.toLowerCase())?.value,override=field(general,key.toLowerCase())?.value;
      if(Number(override)>0)return [code(key+"="+override)+" from [General]"+(Number(baked)>0?" (measured "+code(baked)+")":"")];
      return Number(baked)>0?[code(key+"="+baked)+" from [Measured]"]:[];
    });
    return [sectionHeading(s),...rows].join("  \n");
  }
  const keys=s.keys,heading=sectionHeading(s);
  const taxi=/^taxipath\d+$/i.test(s.name);
  const endpoints=new Set(taxi ? sectionDetail(s)?.toLowerCase().match(/[\w]+/g) : []);
  const visible=keys.filter(e=>!(hasPreview && isPlacementField(e.name)) &&
    !(taxi && /^(from|to)$/i.test(e.name) && endpoints.has(e.value.toLowerCase())));
  const important=visible.filter(e=>isPlacementField(e.name) || isSystemAssociation(e.name) || /^(?:type|systemname|mesh|resourcesmesh|material|parent|mount|containerbase|gun\d+|collider|associatedlaunchpoints|associatedrecoverypoints)$/i.test(e.name));
  const fields=taxi ? visible : important.length ? important : visible.slice(0,5);
  const describe=(entry:IniEntry)=>{
    const value=code(entry.name+"="+entry.value);
    if (!isSystemAssociation(entry.name)) return value;
    const labels=entry.value.split(",").map(name=>{
      const target=doc.sections.find(s=>s.name.toLowerCase()===name.trim().toLowerCase());
      const label=target?.keys.find(k=>/^(systemname|moduletype)$/i.test(k.name))?.value;
      return label ? code(label) : target ? "" : code(name.trim())+" (missing section)";
    }).filter(Boolean);
    return [value,...labels].join(" · ");
  };
  return [heading+" · "+keys.length+(keys.length===1 ? " property" : " properties"),...fields.map(describe)].join("  \n");
}

export async function propertyDetails(doc:Doc,uri:string,entry:IniEntry,catalog:Catalog) {
  const tail=doc.lines[entry.line].slice(entry.valueStart+entry.value.length).trimStart();
  const comment=tail.replace(/^(?:\/\/|;|#)\s*/,"").replace(/sp-ini-ignore.*$/i,"").trim();
  const group=family(uri,doc),rule=valueRule(group,entry.section?.name,entry.name,catalog,entry.section);
  const units=await unitHints(doc,uri,{start:{line:entry.line,character:0},end:{line:entry.line,character:doc.lines[entry.line].length}});
  const unit=units.map(h=>h.label).join(", ");
  const indexed=catalog.schemas(entry.section?.name ?? "",group).map(s=>s.keys.get(entry.name.toLowerCase())).find(Boolean);
  const rows=[code(entry.name+"="+entry.value)+(unit ? " · "+unit : "")];
  const mod=entry.section && catalog.dllMods.key(group,entry.section.name,entry.name,entry.section);
  const enabled=mod && catalog.dllMods.enabled(mod.profile);
  const item=mod && !enabled && !indexed?.stock ? undefined : indexed;
  if (enabled) rows.push("Provided by "+mod.detail+".");
  const help=group==="linear campaign" && entry.section && campaignKeys(entry.section.name)?.get(entry.name.toLowerCase())?.detail;
  const description=comment || item?.comment || help;
  if(description) rows.push(description.replace(/[\\\x60*_{}[\]()<>#!|]/g,"\\$&"));
  if(rule) rows.push((rule.inferred ? "Vanilla examples use " : "Expected ")+expected(rule.type)+".");
  if(item?.example && item.example!==entry.value) rows.push("Example from "+code(item.file.rel)+" · "+code(item.example));
  else if (!rule && !description && entry.section) rows.push("Defined in "+code("["+entry.section.name+"]")+" on line "+(entry.line+1)+".");
  return markdown(rows.join("\n\n"));
}
