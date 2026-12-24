import {field,parse,sectionDetail,type IniSection} from "./ini";
import {campaignOptions,isLinearCampaign} from "./campaign-fields";

type Doc=ReturnType<typeof parse>;
export interface MissionNode {
  id:number; line:number; name:string; type:string; parents:number[]; required:number[]; file:string;
  unlocked:boolean; result:string; conditions:string[]; warnings:string[];
}
export interface CampaignGraph {
  title:string; entries:MissionNode[]; notice:string; canAppend:boolean;
}
export interface NewEntry {
  kind:"append";type:"Mission"|"FreeEvent"|"NewspaperEvent";name:string;
  file?:string;headline?:string;body?:string;result?:string;parents:number[];unlocked:boolean;
}
export type GraphAction=
  | {kind:"connect"|"disconnect";id:number;parent:number}
  | {kind:"IsUnlocked"|"RequiredResult";id:number;value:string}
  | NewEntry;

// Keep JSON conditions separate from editable Parents. A mission can be in both.
function unlockRules(s:IniSection,parents:number[]) {
  const required=new Set(parents),conditions:string[]=[],warnings:string[]=[];
  for (const k of s.keys) {
    if (!k.value) continue;
    const gate=/^unlockbyvariable(and|or)$/i.exec(k.name);
    if (gate) {
      const terms=k.value.split("|").map(test=>{
        const [variable,op,arg]=test.split(",");
        if (op==="IsTrue" || op==="IsFalse") return variable+" = "+(op==="IsTrue" ? "True" : "False");
        if (op==="StringEqual" || op==="NumberEqual") return variable+" = "+arg;
        return test;
      });
      conditions.push(terms.join(" "+gate[1].toUpperCase()+" "));
    } else if (/^unlockvariablesmission$/i.test(k.name)) conditions.push("Variables from #"+k.value);
    else if (/^unlockconditionsjson$/i.test(k.name)) {
      try {
        const rules=JSON.parse(k.value);
        for (const id of rules.completedMissions ?? []) if (Number.isSafeInteger(id) && id>0) {
          required.add(id);
          conditions.push("Completed #"+id+" (JSON)");
        }
        for (const pair of rules.persistentEquals ?? []) conditions.push(pair.key+" = "+pair.value);
        if (Object.keys(rules).some(key=>!["completedMissions","persistentEquals"].includes(key))) conditions.push(k.value);
      } catch {warnings.push("Invalid UnlockConditionsJSON");}
    }
  }
  return {conditions,required:[...required],warnings};
}

const section=(doc:Doc,name:string)=>doc.sections.find(s=>s.name.toLowerCase()===name);
const value=(s:IniSection,key:string)=>field(s,key)?.value ?? "";
export function graphData(doc:Doc):CampaignGraph {
  const title=value(section(doc,"language_en"),"name") ||
    value(doc.sections.find(s=>/^language_/i.test(s.name)),"name") || "Linear campaign";
  const entries:MissionNode[]=[],byId=new Map<number,MissionNode>();
  let notice="";
  if (!isLinearCampaign("campaign.ini",doc)) notice="Open a linear campaign.ini to view its missions.";
  else if (doc.modifiers.length) notice="This file uses INI directives. Only local entries are shown. Edit links in the source.";
  for (const s of doc.sections) {
    const match=/^mission([1-9]\d*)$/i.exec(s.name);
    if (!match) continue;
    const id=Number(match[1]),first=byId.get(id);
    if (first) {
      first.warnings.push("Duplicate section on line "+(s.line+1));
      notice="Duplicate mission numbers. Showing the first definition of each. Resolve duplicates in the source to edit.";
      continue;
    }
    const type=value(s,"type"),raw=value(s,"parents");
    const file=type==="Mission" ? value(s,"missionfile") :
      value(s,"filepath_en") || s.keys.find(k=>/^filepath_/i.test(k.name))?.value || "";
    const parents=[...new Set(raw.split(",").map(n=>n.trim()).filter(n=>/^[1-9]\d*$/.test(n)).map(Number))];
    const node:MissionNode={id,line:s.line,type,file,parents,...unlockRules(s,parents),
      name:(sectionDetail(s) || file.split(/[\\/]/).pop() || s.name).replace(/\\n/g," "),
      result:value(s,"requiredresult"),unlocked:/^true$/i.test(value(s,"isunlocked"))};
    if (raw && !/^[1-9]\d*(\s*,\s*[1-9]\d*)*$/.test(raw)) node.warnings.push("Invalid Parents list");
    if (!file && (type==="Mission" || type==="FreeEvent")) node.warnings.push("Missing "+(type==="Mission" ? "MissionFile" : "event page"));
    byId.set(id,node);
    entries.push(node);
  }
  entries.sort((a,b)=>a.id-b.id);
  for (const n of entries) for (const p of n.required)
    if (!byId.has(p)) n.warnings.push("Missing Mission"+p);
  const counts=section(doc,"missions")?.keys.filter(k=>/^numberofmissions$/i.test(k.name));
  const blank=doc.lines.every(line=>!line.trim());
  const canAppend=blank || (!notice && counts?.length===1 && /^\d+$/.test(counts[0].value) &&
    Number(counts[0].value)===entries.length && entries.every((n,i)=>n.id===i+1));
  return {title,entries,notice,canAppend};
}

function singleLine(raw:string,label:string) {
  const text=raw?.trim();
  if (!text || /[\r\n]/.test(raw) || parse("Key="+text).entries[0]?.value!==text)
    throw Error("Enter a single-line "+label+" without INI comment markers.");
  return text;
}

function entryLines(action:NewEntry,entries:MissionNode[]) {
  const {type,parents,unlocked}=action;
  if (!campaignOptions.campaignEntry.includes(type) || typeof unlocked!=="boolean") throw Error("Invalid campaign entry.");
  if (!Array.isArray(parents) || new Set(parents).size!==parents.length || parents.some(id=>!entries.some(n=>n.id===id)))
    throw Error("Choose distinct prerequisites from this campaign.");
  const lines=["[Mission"+(entries.length+1)+"]","Type="+type,"Name_en="+singleLine(action.name,"name")];
  if (type==="NewspaperEvent") {
    lines.push("NewspaperArticle1Headline_en="+singleLine(action.headline,"headline"));
    if (action.body) lines.push("NewspaperArticle1Body_en="+singleLine(action.body,"article"));
  } else {
    const file=singleLine(action.file,"path").replaceAll("\\","/");
    if (!/^campaigns\/[^/]+\/[^,|]+$/i.test(file) || file.split("/").some(part=>!part || part===".." || part==="."))
      throw Error("Use a file path under campaigns/ without commas or pipes.");
    if (type==="Mission") {
      if (!/\.ini$/i.test(file) || /\/campaign\.ini$/i.test(file)) throw Error("Choose a mission INI.");
      lines.push("MissionFile="+file);
      if (action.result) {
        if (!campaignOptions.campaignResult.includes(action.result)) throw Error("Invalid mission result.");
        lines.push("RequiredResult="+action.result);
      }
    } else {
      if (!/\.x(?:a)?ml$/i.test(file)) throw Error("Choose an XML or XAML page.");
      lines.push("AssetsPath_en="+file.slice(0,file.lastIndexOf("/")),"FilePath_en="+file);
    }
  }
  lines.push("IsUnlocked="+(unlocked ? "True" : "False"),"IsComplete=False");
  if (parents.length) lines.push("Parents="+parents.join(","));
  return lines;
}

export function graphEdit(doc:Doc,action:GraphAction,eol:string,base?:string) {
  const {entries,notice,canAppend}=graphData(doc);
  if (notice) throw Error(notice);
  const replace=(line:number,start:number,end:number,text:string)=>({line,start,end,text});
  if (action.kind==="append") {
    if (!canAppend) throw Error("Check [Missions] and the entry numbers before adding a mission.");
    const lines=entryLines(action,entries);
    const count=field(section(doc,"missions"),"numberofmissions");
    const end=doc.lines.length-1,col=doc.lines[end].length;
    if (!count) {
      const folder=singleLine(base,"campaign folder");
      const header=["[File]","Base="+folder+"/campaign.ini","","[Campaign]","Type=Linear","Difficulty=2","DisplayFormat=Legacy","",
        "[Language_en]","Name="+folder.split("/").pop(),"","[Missions]","NumberOfMissions=1",""];
      return [replace(0,0,doc.lines[0].length,[...header,...lines].join(eol)+eol)];
    }
    return [replace(count.line,count.valueStart,count.valueStart+count.value.length,String(entries.length+1)),
      replace(end,col,col,(col ? eol : "")+eol+lines.join(eol)+eol)];
  }
  const node=entries.find(n=>n.id===action.id);
  if (!node) throw Error("Mission not found.");
  const s=doc.sections.find(s=>s.line===node.line);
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
      const byId=new Map(entries.map(n=>[n.id,n])),seen=new Set<number>(),stack=[parent];
      while (stack.length) {
        const id=stack.pop();
        if (id===node.id) throw Error("That link would create a prerequisite cycle.");
        if (seen.has(id)) continue;
        seen.add(id);
        stack.push(...byId.get(id)?.required ?? []);
      }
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
