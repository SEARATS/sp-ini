import {rewardTerm} from "./variable-checks";
import {posix as path} from "node:path";
import {CompletionItemKind,InsertTextFormat,DiagnosticSeverity,Range,type Diagnostic} from "vscode-languageserver/node";
import {normalize,uriKey,type Catalog,type IndexedRef} from "./catalog";
import {unlockRules} from "./campaign-graph";
import {campaignKeys} from "./campaign-fields";
import {field,sectionDetail,tokens,type IniSection,type parse} from "./ini";

type Doc=ReturnType<typeof parse>;
export const missionId=/^mission([1-9]\d*)$/i;
export const missionLink=/^(parents|unlockvariablesmission|campaignvariablesmission)$/i;

// A workspace can be the mod root, campaigns/, or an individual campaign folder.
// Keep game paths in the INI while resolving them against the indexed prefix.
export function campaignFolder(uri:string,catalog:Catalog) {
  const rel=catalog.filesByUri.get(uriKey(uri))?.rel;
  const full=uri.startsWith("file:") ? decodeURIComponent(new URL(uri).pathname) : uri;
  const base=/(?:^|\/)(campaigns\/[^/]+)\/campaign\.ini$/i.exec(full)?.[1];
  const dir=rel ? path.dirname(rel) : base;
  return {dir,base:base ?? dir};
}

export function campaignPath(value:string,folder:ReturnType<typeof campaignFolder>) {
  const base=normalize(folder.base ?? "");
  if (base && value.startsWith(base+"/")) return path.join(normalize(folder.dir),value.slice(base.length+1));
  if (value.startsWith("campaigns/")) {
    if (folder.dir && base && normalize(folder.dir)===path.basename(base)) return value.slice("campaigns/".length);
    return value;
  }
  return path.join(normalize(folder.dir ?? "."),value);
}

export function campaignFiles(uri:string,catalog:Catalog,section:string,key:string) {
  const page=/^(filepath|oncompletepath)_\w+$/i.test(key) && missionId.test(section);
  const art=/^tileimagepath_\w+$/i.test(key) && missionId.test(section) || key==="backgroundimage" && /^campaign$/i.test(section);
  if (!page && !art && campaignKeys(section)?.get(key)?.type!=="path") return;
  const mission=key==="missionfile";
  const {dir,base}=campaignFolder(uri,catalog);
  if (!dir) return [];
  const prefix=dir==="." ? "" : normalize(dir)+"/";
  const files:IndexedRef[]=[];
  const index=art || page ? catalog.assets : catalog.paths;
  const pattern=page ? /\.(xml|xaml)$/ : art ? /\.(png|jpe?g|webp|gif|bmp|dds|tga)$/ :
    key==="base" ? /^campaign\.ini$/ : mission ? /^missions\/.+\.ini$/ : /^(?!campaign\.ini$)[^/]+\.ini$/;
  for (const [rel,refs] of index) {
    if (!rel.startsWith(prefix)) continue;
    const local=rel.slice(prefix.length);
    if (!pattern.test(local)) continue;
    for (const ref of refs) {
      const tail=ref.file.rel.slice(prefix.length);
      const name=mission || page || art || key==="base" ? path.join(base,tail) : tail;
      files.push({...ref,name});
    }
  }
  return files;
}

export function missionSuggestions(doc:Doc,uri:string,owner:IniSection,key:string,raw:string,start:number,end:number,cursor:number) {
  const list=key==="parents";
  const from=list ? Math.max(start,raw.lastIndexOf(",",cursor-1)+1) : start;
  const comma=list ? raw.indexOf(",",cursor) : -1;
  const to=comma>=0 && comma<end ? comma : end;
  const used=new Set(tokens(raw.slice(start,from)+","+raw.slice(to,end),0).map(t=>t.name));
  const items=doc.sections.flatMap(s=>{
    const name=missionId.exec(s.name)?.[1];
    if (!name || used.has(name) || (s===owner && list)) return [];
    return [{name,line:s.line,start:s.start,targetName:s.name,file:{uri,rel:s.name,source:"Document"},
      detail:[s.name,sectionDetail(s),field(s,"type")?.value].filter(Boolean).join(" · ")}];
  });
  return {items,start:from+raw.slice(from,cursor).match(/^\s*/)[0].length,end:from+raw.slice(from,to).trimEnd().length};
}

// Offer a starter only in a blank campaign file. Use the actual directory even
// when the containing mod has not been indexed yet.
export function campaignStarter(uri:string,doc:Doc) {
  if (!uri.startsWith("file:") || !/\/campaign\.ini$/i.test(uri) || doc.lines.some(line=>line.trim())) return;
  const base=/(?:^|\/)(campaigns\/[^/]+)\/campaign\.ini$/i.exec(decodeURIComponent(new URL(uri).pathname))?.[1];
  if (!base) return;
  const folder=base.replace(/[\\$}]/g,"\\$&");
  return {
    label:"Linear campaign",kind:CompletionItemKind.Snippet,insertTextFormat:InsertTextFormat.Snippet,
    detail:"Start with two linked missions",
    insertText:[
      "[File]","Base="+folder+"/campaign.ini","",
      "[Campaign]","Type=Linear","Difficulty=2","DisplayFormat=Legacy","",
      "[Language_en]","Name=${1:New campaign}","Description=${2:Campaign description}","",
      "[Missions]","NumberOfMissions=2","",
      "[Mission1]","Type=Mission","MissionFile="+folder+"/missions/${3:01 Departure}.ini",
      "Name_en=${4:Departure}","IsUnlocked=True","IsComplete=False","RequiredResult=CostlyVictory","",
      "[Mission2]","Type=Mission","MissionFile="+folder+"/missions/${5:02 Return}.ini",
      "Name_en=${6:Return}","IsUnlocked=False","IsComplete=False","Parents=1","RequiredResult=CostlyVictory","$0"
    ].join("\n")
  };
}

export function campaignDiagnostics(doc:Doc):Diagnostic[] {
  if (doc.modifiers.length) return [];
  const issues:Diagnostic[]=[];
  const nodes=new Map<string,IniSection>();
  const warn=(s:IniSection,code:string,message:string)=>{
    issues.push({source:"Sea Power INI",severity:DiagnosticSeverity.Warning,code,message,
      range:Range.create(s.line,s.start,s.line,s.start+s.name.length)});
  };
  const missions=doc.sections.find(s=>/^missions$/i.test(s.name));
  for (const section of doc.sections) {
    if (!/^mission\d+$/i.test(section.name)) continue;
    const id=missionId.exec(section.name)?.[1];
    if (!id) {
      warn(section,"campaign-index","Use [Mission1], [Mission2] and so on, without leading zeros.");
      continue;
    }
    if (nodes.has(id)) warn(section,"campaign-duplicate","["+section.name+"] is already defined on line "+(nodes.get(id).line+1)+".");
    else nodes.set(id,section);
    const type=field(section,"type")?.value;
    if (!type) warn(section,"campaign-type","Choose a Type for this campaign entry.");
    const battle=field(section,"missionfile");
    if (type==="Mission" && !battle?.value)
      warn(section,"campaign-file","A battle needs a MissionFile pointing to its mission INI.");
    else if (type==="Mission" && !/^campaigns[\\/].+\.ini$/i.test(battle.value))
      issues.push({source:"Sea Power INI",severity:DiagnosticSeverity.Warning,code:"campaign-path",
        message:"Use a mission INI path starting at campaigns/ under the mod root.",
        range:Range.create(battle.line,battle.valueStart,battle.line,battle.valueStart+battle.value.length)});
    if (type==="FreeEvent" && !section.keys.some(k=>/^filepath_\w+$/i.test(k.name) && k.value))
      warn(section,"campaign-file","A FreeEvent needs a localized page such as FilePath_en.");
    for(const k of section.keys)if(/^Reward(Points|Cap)ByVariable$/i.test(k.name)&&k.value){
      let start=k.valueStart;
      for(const term of k.value.split("|")){
        if(!rewardTerm(term).valid)issues.push({source:"Sea Power INI",severity:DiagnosticSeverity.Warning,code:"campaign-reward",
          message:"This reward will be skipped. Enter a variable condition followed by a positive whole amount.",
          range:Range.create(k.line,start,k.line,start+term.length)});
        start+=term.length+1;
      }
    }
    const parents=field(section,"parents");
    if (parents?.value && !/^[1-9]\d*(\s*,\s*[1-9]\d*)*$/.test(parents.value))
      issues.push({source:"Sea Power INI",severity:DiagnosticSeverity.Warning,code:"campaign-parents",
        message:"List parent numbers separated by commas, for example Parents=1,2.",
        range:Range.create(parents.line,parents.valueStart,parents.line,parents.valueStart+parents.value.length)});
  }
  if (!field(missions,"numberofmissions")) {
    const anchor=missions ?? doc.sections.find(s=>/^campaign$/i.test(s.name)) ?? nodes.values().next().value;
    if (anchor) warn(anchor,"campaign-count","Set NumberOfMissions in [Missions]. Count battles and story events.");
  }

  // Snapshot references never block progression.
  const prerequisites=new Map<string,string[]>();
  for (const [id,node] of nodes) {
    const {parents,required,warnings}=unlockRules(node);
    prerequisites.set(id,required.map(String));
    const json=field(node,"unlockconditionsjson");
    if (!json) continue;
    for (const target of required) if (!parents.includes(target) && !nodes.has(String(target)))
      warnings.push("Missing [Mission"+target+"] in UnlockConditionsJSON.");
    for (const message of warnings) issues.push({source:"Sea Power INI",severity:DiagnosticSeverity.Warning,
      code:"campaign-unlock",message,range:Range.create(json.line,json.valueStart,json.line,json.valueStart+json.value.length)});
  }
  // Walk iteratively so a long chain cannot overflow the language server stack.
  const done=new Set<string>(),active=new Set<string>();
  for (const id of nodes.keys()) {
    const stack=[id];
    while (stack.length) {
      const current=stack.at(-1),node=nodes.get(current);
      if (!node || done.has(current) || active.has(current)) {
        active.delete(current);
        done.add(current);
        stack.pop();
        continue;
      }
      active.add(current);
      for (const parent of prerequisites.get(current)) {
        if (active.has(parent)) warn(node,"campaign-cycle",
          "Unlock rules create a prerequisite cycle through [Mission"+parent+"]. Check the unlock sequence.");
        else if (!done.has(parent)) stack.push(parent);
      }
    }
  }
  return issues;
}
