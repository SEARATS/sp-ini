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
export type GraphAction=
  | {kind:"connect"|"disconnect";id:number;parent:number}
  | {kind:"IsUnlocked"|"RequiredResult";id:number;value:string}
  | {kind:"append";id?:number;file:string};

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
  const canAppend=!notice && counts?.length===1 && Number(counts[0].value)===entries.length &&
    entries.every((n,i)=>n.id===i+1);
  return {title,entries,notice,canAppend};
}

export function graphEdit(doc:Doc,action:GraphAction,eol:string) {
  const {entries,notice,canAppend}=graphData(doc);
  if (notice) throw Error(notice);
  const node=entries.find(n=>n.id===action.id);
  const replace=(line:number,start:number,end:number,text:string)=>({line,start,end,text});
  if (action.kind==="append") {
    if (!canAppend) throw Error("Check [Missions] and the entry numbers before adding a mission.");
    if (action.id!==undefined && !node) throw Error("Parent not found.");
    const file=action.file;
    if (!/^campaigns\/[^/]+\/.+\.(ini|xml|xaml)$/i.test(file) || /[\r\n#;,|]|\/\//.test(file))
      throw Error("Choose a mission or story page with an INI-safe file path.");
    const mission=/\.ini$/i.test(file);
    const count=field(section(doc,"missions"),"numberofmissions"),id=String(entries.length+1);
    const lines=["[Mission"+id+"]","Type="+(mission ? "Mission" : "FreeEvent"),
      (mission ? "MissionFile=" : "FilePath_en=")+file,
      "Name_en="+file.split("/").pop().replace(/\.[^.]+$/,""),
      "IsUnlocked="+(node ? "False" : "True"),"IsComplete=False"];
    if (node) lines.push("Parents="+node.id);
    const end=doc.lines.length-1,col=doc.lines[end].length;
    return [replace(count.line,count.valueStart,count.valueStart+count.value.length,id),
      replace(end,col,col,(col ? eol : "")+eol+lines.join(eol)+eol)];
  }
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
