import {comparisonValue,variableTerm} from "./variable-checks";
import {field,parse,sectionDetail,type IniSection} from "./ini";
import {lastLine,readSection,sectionSource} from "./ini-section";
import {configure,configGroupsFor,type ConfigAction} from "./campaign-config";
import {campaignLanguage,campaignOptions,isLinearCampaign} from "./campaign-fields";
import {campaignSettings,missionSettings,validateSetting,type SettingsAction} from "./campaign-settings";

type Doc=ReturnType<typeof parse>;
export interface MissionNode {
  source?:string;
  force?:ReturnType<typeof missionSettings>;
  id:number; line:number; name:string; type:string; parents:number[]; required:number[]; file:string;
  local:{name:string;file:string;assets:string;intro:string;specialNote:string;description:string;headline:string;body:string};
  intro:string;introLanguage:string;description:string;headline:string;body:string;note:string;specialNote:string;
  locale?:string;assets?:string;tile?:string;newspaperDate?:string;
  unlocked:boolean; result:string; conditions:string[]; warnings:string[];
  unlockAll?:string;unlockAny?:string;unlockSource?:string;jsonSource?:boolean;jsonAll?:string;jsonAny?:string;jsonPrerequisites?:boolean;
}
export interface CampaignGraph {
  settings:ReturnType<typeof campaignSettings>;
  language:string;title:string; entries:MissionNode[]; notice:string; canAppend:boolean; canAnalyze:boolean;
}
interface EntryValues {
  type:"Mission"|"FreeEvent"|"NewspaperEvent";name:string;
  description?:string;intro?:string;note?:string;specialNote?:string;unlockAll?:string;unlockAny?:string;unlockSource?:string;
  file?:string;assets?:string;headline?:string;body?:string;result?:string;parents:number[];unlocked:boolean;
}
export type NewEntry=EntryValues & {kind:"append";language?:string;source?:string;settings?:ConfigAction["values"]};
export type UpdateEntry={kind:"update";id:number;language?:string;source?:string;settings?:ConfigAction["values"];changes:Partial<Omit<EntryValues,"type">>};
export type GraphAction=
  | {kind:"connect"|"disconnect";id:number;parent:number}
  | {kind:"IsUnlocked"|"RequiredResult";id:number;value:string}
  | NewEntry | UpdateEntry | SettingsAction | ConfigAction;

// Only the tagged comment block directly below the header belongs to the editor.
const prefix="# @note ";
function notes(doc:Doc,s:IniSection) {
  const lines:string[]=[];
  for (let i=s.line+1;i<doc.lines.length;i++) {
    const line=doc.lines[i];
    if (line!==prefix.trimEnd() && !line.startsWith(prefix)) break;
    lines.push(line.slice(prefix.length));
  }
  return lines;
}
function noteLines(note:string) {
  return note?.trim() ? note.trim().split(/\r\n?|\n/).map(line=>(prefix+line).trimEnd()) : [];
}

// Keep JSON conditions separate from editable Parents. A mission can be in both.
export function unlockRules(s:IniSection) {
  const raw=field(s,"parents")?.value ?? "";
  const parents=[...new Set(raw.split(",").map(n=>n.trim()).filter(n=>/^[1-9]\d*$/.test(n)).map(Number))];
  const required=new Set(parents),conditions:string[]=[],warnings:string[]=[];
  let jsonAll:string,jsonAny:string,jsonSource=false,jsonPrerequisites=false,unlockSource=field(s,"unlockvariablesmission")?.value;
  for (const k of s.keys) {
    if (!k.value) continue;
    if (/^unlockconditionsjson$/i.test(k.name)) {
      try {
        const rules=JSON.parse(k.value);
        if (!rules || typeof rules!=="object" || Array.isArray(rules)) throw Error();
        const {completedMissions=[],persistentEquals=[]}=rules;
        jsonAll=rules.variablesAND?.trim();
        jsonAny=rules.variablesOR?.trim();
        if(rules.variablesMission){unlockSource=String(rules.variablesMission);jsonSource=true;}
        if (!Array.isArray(completedMissions) || !Array.isArray(persistentEquals)) throw Error();
        jsonPrerequisites=!!(completedMissions.length||persistentEquals.length);
        for (const id of completedMissions) {
          if (!Number.isSafeInteger(id) || id<1) {warnings.push("Invalid mission ID in UnlockConditionsJSON");continue;}
          required.add(id);
          conditions.push("Completed #"+id+" (JSON)");
        }
        for (const pair of persistentEquals) {
          if (typeof pair?.key!=="string" || !pair.key || !["string","boolean","number"].includes(typeof pair.value))
            throw Error();
          conditions.push(pair.key+" = "+pair.value);
        }
        if (Object.keys(rules).some(key=>!["completedMissions","persistentEquals","variablesAND","variablesOR","variablesMission"].includes(key))) conditions.push(k.value);
      } catch {warnings.push("Invalid UnlockConditionsJSON");}
    }
  }
  const unlockAll=field(s,"unlockbyvariableand")?.value,unlockAny=field(s,"unlockbyvariableor")?.value;
  function group(raw:string,join:string) {
    if(!raw)return;
    conditions.push(raw.split("|").map(test=>{
      const term=variableTerm(test);
      return term?term.name+" "+comparisonValue(term.check,term.value):test;
    }).join(join));
  }
  group(jsonAll||unlockAll," AND ");
  group(jsonAny||unlockAny," OR ");
  if(unlockSource)conditions.push("Variables from #"+unlockSource);
  return {parents,conditions,required:[...required],warnings:[...new Set(warnings)],unlockSource,jsonSource,
    jsonAll,jsonAny,jsonPrerequisites,unlockAll,unlockAny};
}

const section=(doc:Doc,name:string)=>doc.sections.find(s=>s.name.toLowerCase()===name);
const value=(s:IniSection,key:string)=>field(s,key)?.value ?? "";

// Localized copy and artwork can differ across duplicate entries without
// changing a path. Keep every other key, including unknown gameplay fields.
function progression(s:IniSection) {
  const display=/^(name|description|assetspath|filepath|tileimagepath|missionintro|missionspecialnote|missionsequencename|newspaperdate|newspaperarticle\d+(headline|body))_/i;
  return JSON.stringify(s.keys.filter(k=>!display.test(k.name)).map(k=>[k.name.toLowerCase(),k.value])
    .sort(([a],[b])=>a.localeCompare(b)));
}

export function graphData(doc:Doc,withSource=false,language="en"):CampaignGraph {
  const title=value(section(doc,"language_"+language),"name") || value(section(doc,"language_en"),"name") ||
    value(doc.sections.find(s=>/^language_/i.test(s.name)),"name") || "Linear campaign";
  const entries:MissionNode[]=[],byId=new Map<number,{section:IniSection;node:MissionNode}>();
  let notice="";
  if (!isLinearCampaign("campaign.ini",doc)) notice="Open a linear campaign.ini to view its missions.";
  else if (doc.modifiers.length) notice="This file uses INI directives. Only local entries are shown. Edit links in the source.";
  let unambiguous=!notice;
  for (const s of doc.sections) {
    const match=/^mission([1-9]\d*)$/i.exec(s.name);
    if (!match) continue;
    const id=Number(match[1]),first=byId.get(id);
    if (first) {
      unambiguous &&= progression(first.section)===progression(s);
      first.node.warnings.push("Duplicate section on line "+(s.line+1));
      notice="Duplicate mission numbers. Showing the first definition of each. Resolve duplicates in the source to edit.";
      continue;
    }
    const type=value(s,"type"),raw=value(s,"parents");
    // Fallback text is display-only. The form starts from the exact translation.
    const own=(key:string)=>value(s,key+"_"+language);
    const localized=(key:string)=>{
      const chosen=field(s,key+"_"+language),english=field(s,key+"_en");
      return chosen?.value?chosen:english?.value?english:s.keys.find(k=>k.value&&k.name.toLowerCase().startsWith(key+"_"));
    };
    const display=(key:string)=>localized(key)?.value??"";
    const page=localized("filepath"),intro=localized("missionintro");
    const locale=page?.name.slice("filepath_".length).toLowerCase()||language;
    const file=type==="Mission"?value(s,"missionfile"):page?.value||"";
    const node:MissionNode={id,line:s.line,type,file,locale,...unlockRules(s),
      local:{name:own("name"),file:type==="Mission"?file:own("filepath"),assets:own("assetspath"),
        intro:own("missionintro"),specialNote:own("missionspecialnote"),description:own("description"),
        headline:own("newspaperarticle1headline"),body:own("newspaperarticle1body")},
      intro:intro?.value??"",introLanguage:intro?.name.slice("missionintro_".length).toLowerCase()||language,
      headline:display("newspaperarticle1headline"),body:display("newspaperarticle1body"),
      newspaperDate:display("newspaperdate"),assets:value(s,"assetspath_"+locale)||display("assetspath"),
      tile:value(s,"tileimagepath_"+locale)||display("tileimagepath"),
      description:display("description"),note:notes(doc,s).join("\n"),specialNote:display("missionspecialnote"),
      name:(display("name")||sectionDetail(s)||file.split(/[\\/]/).pop()||s.name).replace(/\\n/g," "),
      result:value(s,"requiredresult"),unlocked:/^true$/i.test(field(s,"isunlocked")?.value??"True")};
    if(withSource)node.source=sectionSource(doc,s);
    if (type==="Mission") node.force=missionSettings(s);
    if (raw && !/^[1-9]\d*(\s*,\s*[1-9]\d*)*$/.test(raw)) node.warnings.push("Invalid Parents list");
    if (!file && (type==="Mission" || type==="FreeEvent")) node.warnings.push("Missing "+(type==="Mission" ? "MissionFile" : "event page"));
    byId.set(id,{section:s,node});
    entries.push(node);
  }
  entries.sort((a,b)=>a.id-b.id);
  for (const n of entries) for (const p of n.required)
    if (!byId.has(p)) n.warnings.push("Missing Mission"+p);
  const counts=section(doc,"missions")?.keys.filter(k=>/^numberofmissions$/i.test(k.name));
  const blank=doc.lines.every(line=>!line.trim());
  const count=counts?.length===1 && /^\d+$/.test(counts[0].value) ? Number(counts[0].value) : NaN;
  const contiguous=entries.every((n,i)=>n.id===i+1);
  const canAppend=blank || (!notice && contiguous && count===entries.length);
  // Analyze a complete numbered prefix when only trailing definitions are absent.
  // A lower count could hide real entries from the game.
  const canAnalyze=unambiguous && contiguous && entries.length>0 && count>=entries.length && count<=2147483647;
  return {language,title,entries,notice,canAppend,canAnalyze,settings:campaignSettings(section(doc,"taskforcemode"))};
}

function singleLine(raw:string,label:string) {
  const text=raw?.trim();
  if (!text || /[\r\n]/.test(raw) || parse("Key="+text).entries[0]?.value!==text)
    throw Error("Enter a single-line "+label+" without INI comment markers.");
  return text;
}

function checkCycle(entries:MissionNode[],target:number,parents:number[]) {
  const byId=new Map(entries.map(n=>[n.id,n])),seen=new Set<number>(),stack=[...parents];
  while (stack.length) {
    const id=stack.pop();
    if (id===target) throw Error("That link would create a prerequisite cycle.");
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...byId.get(id)?.required ?? []);
  }
}

// Share validation across the two forms. Omitted fields are left byte-for-byte intact.
function entryFields(type:string,input:Partial<EntryValues>,entries:MissionNode[],language:string,node?:MissionNode,art?:string) {
  const fields=new Map<string,string>();
  if (!campaignOptions.campaignEntry.includes(type)) throw Error("Invalid campaign entry.");
  const text=(key:string,raw:string,label:string,required=false)=>{
    if (raw===undefined && (node || !required)) return;
    fields.set(key,raw || required ? singleLine(raw,label) : "");
  };
  text("Name_"+language,input.name,"name",true);
  text("Description_"+language,input.description,"description");
  text("UnlockByVariableAND",input.unlockAll,"unlock condition");
  text("UnlockByVariableOR",input.unlockAny,"unlock condition");
  if(input.unlockSource!==undefined) {
    if(node?.jsonSource)throw Error("The variable source is defined in UnlockConditionsJSON.");
    if(input.unlockSource&&!entries.some(n=>String(n.id)===input.unlockSource&&n.type==="Mission"&&n.id!==node?.id))
      throw Error("Select a different mission in this campaign for the unlock variables.");
    text("UnlockVariablesMission",input.unlockSource,"unlock variable source");
  }
  if (type==="NewspaperEvent") {
    text("NewspaperArticle1Headline_"+language,input.headline,"headline",true);
    text("NewspaperArticle1Body_"+language,input.body,"article");
  } else if (!node || input.file!==undefined) {
    const file=singleLine(input.file,"path").replaceAll("\\","/");
    if (!/^campaigns\/[^/]+\/[^,|]+$/i.test(file) || file.split("/").some(part=>!part || part===".." || part==="."))
      throw Error("Use a file path under campaigns/ without commas or pipes.");
    if (type==="Mission") {
      if (!/\.ini$/i.test(file) || /\/campaign\.ini$/i.test(file)) throw Error("Choose a mission INI.");
      fields.set("MissionFile",file);
    } else {
      if (!/\.x(?:a)?ml$/i.test(file)) throw Error("Choose an XML or XAML page.");
      if (!node) fields.set("AssetsPath_"+language,art || file.slice(0,file.lastIndexOf("/")));
      fields.set("FilePath_"+language,file);
    }
  }
  if (type==="FreeEvent" && node && input.assets!==undefined) {
    const dir=input.assets.trim().replaceAll("\\","/").replace(/\/+$/,"");
    if (dir && (!/^campaigns\/[^,|]+$/i.test(dir) || dir.split("/").some(part=>!part || part===".." || part===".")))
      throw Error("Choose an artwork folder under campaigns/.");
    text("AssetsPath_"+language,dir,"artwork folder");
  }
  if (type==="Mission") {
    if (input.result!==undefined) {
      if (!campaignOptions.campaignResult.includes(input.result)) throw Error("Invalid mission result.");
      fields.set("RequiredResult",input.result);
    }
    text("MissionIntro_"+language,input.intro,"mission intro");
    text("MissionSpecialNote_"+language,input.specialNote,"mission note");
  }
  if (!node || input.unlocked!==undefined) {
    if (typeof input.unlocked!=="boolean") throw Error("Invalid campaign entry.");
    fields.set("IsUnlocked",input.unlocked ? "True" : "False");
  }
  if (!node) fields.set("IsComplete","False");
  const {parents}=input;
  if (!node || parents!==undefined) {
    if (node?.warnings.includes("Invalid Parents list")) throw Error("Fix the Parents list in the INI first.");
    if (!Array.isArray(parents) || new Set(parents).size!==parents.length || parents.some(id=>!entries.some(n=>n.id===id)))
      throw Error("Choose distinct prerequisites from this campaign.");
    checkCycle(entries,node?.id ?? entries.length+1,parents);
    fields.set("Parents",parents.join(","));
  }
  return fields;
}

// A draft contains the actual section, including comments, translations and mod keys.
// Apply the form's edits to that draft so changing modes never rewrites unrelated lines.
export function entryDraft(source:string,action:UpdateEntry,entries:MissionNode[]) {
  const doc=parse(source),lines=doc.lines.slice();
  if(!Object.keys(action.changes).length&&!action.settings)return source;
  const edits=graphEdit(doc,action,"\n",undefined,undefined,entries);
  for(const {line,start,endLine,end,text} of edits.reverse())
    lines.splice(line,endLine-line+1,lines[line].slice(0,start)+text+lines[endLine].slice(end));
  return lines.join("\n");
}

export function readEntry(source:string,original:string,entries:MissionNode[],language="en") {
  const before=parse(original),name=before.sections[0].name;
  const s=readSection(name,source,original),doc=parse(source);
  const current=graphData(before,false,language).entries[0],next=graphData(doc,false,language).entries[0];
  if(!next||next.type!==current.type)throw Error("Keep the entry type. Choose the type in the form when creating an entry.");
  const seen=new Set<string>();
  for(const key of s.keys) {
    const id=key.name.toLowerCase();
    if(seen.has(id)&&s.keys.filter(k=>k.name.toLowerCase()===id).length>before.entries.filter(k=>k.name.toLowerCase()===id).length)
      throw Error("Duplicate "+key.name+".");
    seen.add(id);
  }
  const changes:UpdateEntry["changes"]={};
  for(const key of ["name","file","assets","headline"] as const)
    if(next.local[key]!==current.local[key])changes[key]=next.local[key];
  if(next.result!==current.result&&next.result)changes.result=next.result;
  if(value(s,"parents")!==value(before.sections[0],"parents")) {
    if(next.warnings.includes("Invalid Parents list"))throw Error("Use comma-separated mission numbers for Parents.");
    changes.parents=value(s,"parents")?value(s,"parents").split(",").map(Number):[];
  }
  if(value(s,"isunlocked")!==value(before.sections[0],"isunlocked")&&value(s,"isunlocked")&&!/^(true|false)$/i.test(value(s,"isunlocked")))
    throw Error("IsUnlocked must be True or False.");
  entryFields(current.type,changes,entries,language,current);
  if(next.warnings.includes("Invalid UnlockConditionsJSON")&&value(s,"unlockconditionsjson")!==value(before.sections[0],"unlockconditionsjson"))
    throw Error("Invalid UnlockConditionsJSON.");
  const group=configGroupsFor(doc).find(g=>g.section===name);
  if(group) {
    const delta:ConfigAction["values"]={};
    for(const key of group.keys) {
      const old=field(before.sections[0],key.toLowerCase())?.value;
      if(old!==group.values[key])delta[key]=group.values[key]??(key==="TaskForceModeAllowedRosterUnits"?null:"");
    }
    if(Object.keys(delta).length) {
      const mode=delta.TaskForceModeMissionGenerationType;
      if(mode&&mode!=="Generated"&&next.force.zones)throw Error("Disable deployment zones before changing the generation type.");
      configure(doc,{kind:"configure",section:name,values:delta},"\n");
    }
  }
  return {entry:next,group};
}

export function graphEdit(doc:Doc,action:GraphAction,eol:string,base?:string,art?:string,prerequisites?:MissionNode[]) {
  const language=campaignLanguage("language" in action?action.language:"en");
  const {entries,notice,canAppend,settings}=graphData(doc,false,language);
  if (notice) throw Error(notice);
  const replace=(line:number,start:number,end:number,text:string,endLine=line)=>({line,start,endLine,end,text});
  function whole(text:string) {
    const end=doc.lines.length-1;
    return text===doc.lines.join(eol)?[]:[replace(0,0,doc.lines[end].length,text,end)];
  }
  if(action.kind==="configure")return whole(configure(doc,action,eol));
  // Validate the mission settings against the updated entry before sending a single edit to VS Code.
  function finishEntry(section:string,edits:ReturnType<typeof replace>[]) {
    if((action.kind!=="append"&&action.kind!=="update")||!action.settings||!Object.keys(action.settings).length)return edits;
    const lines=doc.lines.slice();
    for(const {line,start,endLine,end,text} of edits.slice().reverse()) {
      lines.splice(line,endLine-line+1,lines[line].slice(0,start)+text+lines[endLine].slice(end));
    }
    return whole(configure(parse(lines.join(eol)),{kind:"configure",section,values:action.settings},eol));
  }
  if (action.kind==="setting") {
    validateSetting(action,settings);
    const {key,value:next,mission}=action;
    const edits:ReturnType<typeof replace>[]=[];
    function set(s:IniSection,key:string,next:string) {
      const keys=s.keys.filter(k=>k.name.toLowerCase()===key.toLowerCase());
      // Pacific Strike #17 repeats the same inclusion setting. Keep identical copies in sync.
      if(keys.some(k=>k.value.toLowerCase()!==keys[0].value.toLowerCase()))
        throw Error("Resolve conflicting duplicate "+key+" values in ["+s.name+"] first.");
      if(keys.length) {
        for(const old of keys)if(old.value.toLowerCase()!==next.toLowerCase())
          edits.push(replace(old.line,old.valueStart,old.valueStart+old.value.length,next));
      } else {
        // Preserve editor notes immediately below a mission header.
        const line=s.line+notes(doc,s).length,end=doc.lines[line].length;
        edits.push(replace(line,end,end,eol+key+"="+next));
      }
    }
    if(mission!==undefined) {
      const targets=entries.filter(n=>n.force&&(mission==="all"||n.id===mission));
      if(!targets.length)throw Error("Choose a mission. Story events have no fleet settings.");
      const sections=new Map(doc.sections.map(s=>[s.line,s]));
      for(const n of targets) {
        const s=sections.get(n.line);
        // Don't materialize omitted defaults in every mission in a bulk edit.
        if(mission==="all"&&!field(s,key.toLowerCase())&&next==="True")continue;
        set(s,key,next);
        // Deployment options override the authored generation type in the game.
        if(key==="TaskForceModeMissionGenerationType"&&next!=="Generated"&&n.force.zones)
          set(s,"TaskForceModeDeploymentOptions","False");
      }
    } else {
      const force=doc.sections.filter(s=>/^taskforcemode$/i.test(s.name));
      if(force.length>1)throw Error("Resolve duplicate [TaskForceMode] sections in the INI first.");
      if(force.length)set(force[0],key,next);
      else {
        const campaign=section(doc,"campaign");
        if(!campaign)throw Error("Add a [Campaign] section first.");
        const line=campaign.keys.at(-1)?.line??campaign.line,end=doc.lines[line].length;
        edits.push(replace(line,end,end,eol+eol+"[TaskForceMode]"+eol+key+"="+next));
      }
    }
    return edits.sort((a,b)=>a.line-b.line);
  }
  if (action.kind==="append") {
    if (!canAppend) throw Error("Check [Missions] and the entry numbers before adding a mission.");
    const fields=entryFields(action.type,action,entries,language,undefined,art);
    const name="Mission"+(entries.length+1);
    const lines=["["+name+"]",...noteLines(action.note),"Type="+action.type];
    for (const [key,val] of fields) if (val) lines.push(key+"="+val);
    if(action.source!==undefined) {
      const {entry}=readEntry(action.source,"["+name+"]\nType="+action.type,entries,language);
      if(entry.local.name!==action.name||entry.local.file!==(action.type==="NewspaperEvent"?"":action.file))
        throw Error("Review the entry name and path before creating it.");
      lines.splice(0,lines.length,...action.source.split("\n"));
      if(action.type==="FreeEvent"&&!entry.local.assets)lines.push("AssetsPath_"+language+"="+fields.get("AssetsPath_"+language));
    }
    const count=field(section(doc,"missions"),"numberofmissions");
    const end=doc.lines.length-1,col=doc.lines[end].length;
    if (!count) {
      const folder=singleLine(base,"campaign folder");
      const header=["[File]","Base="+folder+"/campaign.ini","","[Campaign]","Type=Linear","Difficulty=2","DisplayFormat=Legacy","",
        "[Language_"+language+"]","Name="+folder.split("/").pop(),"","[Missions]","NumberOfMissions=1",""];
      return finishEntry(name,[replace(0,0,doc.lines[0].length,[...header,...lines].join(eol)+eol)]);
    }
    return finishEntry(name,[replace(count.line,count.valueStart,count.valueStart+count.value.length,String(entries.length+1)),
      replace(end,col,col,(col ? eol : "")+eol+lines.join(eol)+eol)]);
  }
  const node=entries.find(n=>n.id===action.id);
  if (!node) throw Error("Mission not found.");
  const s=doc.sections.find(s=>s.line===node.line);
  if (action.kind==="update") {
    if(action.source!==undefined) {
      const original=sectionSource(doc,s);
      if(action.source===original)return [];
      readEntry(action.source,original,entries,language);
      const end=lastLine(s);
      return [replace(s.line,0,doc.lines[end].length,action.source.replace(/\r\n?|\n/g,eol),end)];
    }
    const changes=action.changes,fields=entryFields(node.type,changes,prerequisites??entries,language,node);
    const edits:ReturnType<typeof replace>[]=[],added:string[]=[];
    for (const [key,val] of fields) {
      const existing=s.keys.filter(k=>k.name.toLowerCase()===key.toLowerCase());
      if (existing.length>1) throw Error("Resolve duplicate "+key+" keys in the INI first.");
      const k=existing[0];
      if (!k) {
        if (val) added.push(key+"="+val);
      } else if (k.value!==val) {
        edits.push(replace(k.line,val ? k.valueStart : k.start,k.valueStart+k.value.length,val));
      }
    }
    // A single replacement at the header keeps inserts disjoint from edited keys.
    const old=notes(doc,s),end=s.line+old.length;
    if (changes.note!==undefined || added.length) {
      const lines=changes.note===undefined ? doc.lines.slice(s.line+1,end+1) : noteLines(changes.note);
      lines.push(...added);
      edits.push(replace(s.line,doc.lines[s.line].length,doc.lines[end].length,lines.length ? eol+lines.join(eol) : "",end));
    }
    return finishEntry(s.name,edits.sort((a,b)=>a.line-b.line));
  }
  const key=action.kind==="IsUnlocked" || action.kind==="RequiredResult" ? action.kind : "Parents";
  const existing=s.keys.filter(k=>k.name.toLowerCase()===key.toLowerCase());
  if (existing.length>1) throw Error("Resolve duplicate "+key+" keys in the INI first.");
  const prior=existing[0];
  let next:string;
  if (action.kind==="connect" || action.kind==="disconnect") {
    if (node.warnings.includes("Invalid Parents list")) throw Error("Fix the Parents list in the INI first.");
    const {parent}=action;
    if (action.kind==="connect") {
      if (!entries.some(n=>n.id===parent)) throw Error("Parent not found.");
      if (node.required.includes(parent)) throw Error("These entries are already linked.");
      checkCycle(entries,node.id,[parent]);
      next=[...node.parents,parent].join(",");
    } else {
      if (!node.parents.includes(parent)) throw Error("Link not found.");
      next=node.parents.filter(id=>id!==parent).join(",");
      // Leave trailing comments intact when removing the last parent.
      if (!next) return [replace(prior.line,prior.start,prior.valueStart+prior.value.length,"")];
    }
  } else if (action.kind==="IsUnlocked" || action.kind==="RequiredResult") {
    const valid=action.kind==="IsUnlocked" ? ["True","False"] : campaignOptions.campaignResult;
    if (!valid.includes(action.value)) throw Error("Invalid "+key+".");
    next=action.value;
  } else throw Error("Unknown campaign change.");
  if (prior) return [replace(prior.line,prior.valueStart,prior.valueStart+prior.value.length,next)];
  const line=s.keys.at(-1)?.line ?? s.line,col=doc.lines[line].length;
  return [replace(line,col,col,eol+key+"="+next)];
}
