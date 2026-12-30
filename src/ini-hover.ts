import {campaignKeys} from "./campaign-fields";
import {family,uriKey,type Catalog} from "./catalog";
import type {Materials} from "./materials";
import {entityDocument} from "./entity-selection";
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

export const hasBase=(doc:Doc)=>doc.modifiers.some(m=>/^(alias|copy|extend|prepend)$/.test(m.name));

function sourceLink(entry:IniEntry,catalog:Catalog) {
  const {uri,line}=entry.source;
  const file=catalog.filesByUri.get(uriKey(uri));
  const label=(file ? file.source+" · "+file.rel : uri.split("/").at(-1))+" · "+(line+1);
  if(!uri.startsWith("file:"))return code(label);
  const url=new URL(uri);
  url.hash="L"+(line+1)+","+(entry.start+1);
  return "["+label.replace(/[\\`*_[\]<>]/g,"\\$&")+"](<"+url.href+">)";
}

// Describe the preview resolver's actual choice, including reversed precedence
// for prepend. The game may have a different set of active mods.
async function propertyOrigin(doc:Doc,uri:string,entry:IniEntry,catalog:Catalog,materials:Materials) {
  if(!entry.section || !hasBase(doc) || entry.repeated)return "";
  const layers:IniSection[][]=[];
  const effective=await entityDocument(doc.lines.join("\n"),uri,catalog,materials,undefined,undefined,{uris:[],layers})
    .catch(()=>undefined);
  if (!effective) return "The preview could not resolve this definition’s base file.";
  const matches=(s:IniSection)=>s.name.toLowerCase()===entry.section.name.toLowerCase();
  const key=entry.name.toLowerCase();
  const winner=field(effective.sections.find(matches),key);
  if(!winner?.source)return "";
  const others=layers.flatMap(sections=>sections.filter(matches).flatMap(s=>s.keys.filter(k=>
    k.name.toLowerCase()===key && k.source!==winner.source)));
  if(!others.length)return "";
  const row=(k:IniEntry)=>code(k.value.length>100?k.value.slice(0,99)+"…":k.value)+" · "+sourceLink(k,catalog);
  const lines=["**Preview uses** "+row(winner),...others.slice(0,5).map(k=>"Overridden · "+row(k))];
  if(others.length>5)lines.push("And "+(others.length-5)+" more definitions");
  return lines.join("  \n");
}

export function inheritedSources(section:IniSection,uri:string,catalog:Catalog) {
  const groups=new Map<string,IniEntry[]>();
  for(const k of section.keys) {
    if(!k.source || uriKey(k.source.uri)===uriKey(uri))continue;
    if(!groups.has(k.source.uri))groups.set(k.source.uri,[]);
    groups.get(k.source.uri).push(k);
  }
  return [...groups.values()].slice(0,5).map(keys=>{
    const names=keys.slice(0,4).map(k=>code(k.name)).join(", ");
    return "Inherited from "+sourceLink(keys[0],catalog)+"  \n"+names+(keys.length>4?" +"+(keys.length-4):"");
  }).join("\n\n");
}

export async function propertyDetails(doc:Doc,uri:string,entry:IniEntry,catalog:Catalog,materials?:Materials) {
  const tail=doc.lines[entry.line].slice(entry.valueStart+entry.value.length).trimStart();
  const comment=tail.replace(/^(?:\/\/|;|#)\s*/,"").replace(/sp-ini-ignore.*$/i,"").trim();
  const group=family(uri,doc),rule=valueRule(group,entry.section?.name,entry.name,catalog,entry.section);
  const units=await unitHints(doc,uri,{start:{line:entry.line,character:0},end:{line:entry.line,character:doc.lines[entry.line].length}});
  const unit=units.map(h=>h.label).join(", ");
  const indexed=catalog.schemas(entry.section?.name ?? "",group).map(s=>s.keys.get(entry.name.toLowerCase())).find(Boolean);
  const rows=[code(entry.name+"="+entry.value)+(unit ? " · "+unit : "")];
  const origin=materials && await propertyOrigin(doc,uri,entry,catalog,materials);
  if(origin)rows.push(origin);
  const mod=entry.section && catalog.dllMods.key(group,entry.section.name,entry.name,entry.section);
  const enabled=mod && catalog.dllMods.enabled(mod.profile);
  const item=mod && !enabled && !indexed?.stock ? undefined : indexed;
  if (enabled) rows.push("Provided by "+mod.detail+".");
  const help=group==="linear campaign" && entry.section && campaignKeys(entry.section.name)?.get(entry.name.toLowerCase())?.detail;
  const description=comment || item?.comment || help;
  if(description) rows.push(description.replace(/[\\\x60*_{}[\]()<>#!|]/g,"\\$&"));
  if(rule) rows.push((rule.inferred ? "Vanilla examples use " : "Expected ")+expected(rule.type)+".");
  if(!origin && item?.example && item.example!==entry.value) rows.push("Example from "+code(item.file.rel)+" · "+code(item.example));
  else if (!origin && !rule && !description && entry.section) rows.push("Defined in "+code("["+entry.section.name+"]")+" on line "+(entry.line+1)+".");
  return markdown(rows.join("\n\n"));
}
