import {rewardTerm} from "./variable-checks";
import {isScalar,parseDocument} from "yaml";
import {pageElements} from "./event-xml";
import {field,parse,type IniEntry} from "./ini";

type Doc=ReturnType<typeof parse>;
type Position={line:number;start:number;width:number};
type DefaultTarget=Position & {choices?:string[];insert?:boolean};
export type VariableUse=Position & {
  name:string; role:"Default"|"Write"|"Read"; value:string; reason:string;
  section:string; entry?:number; target?:DefaultTarget;
};
type Insertion=Position & {before:string;after:string};
export type VariableFile={file:string;uri:string;uses:VariableUse[];partial?:boolean;insertion?:Insertion};
export type VariableRow=VariableUse & {file:string;index:number};
export type VariableMission={file:string;entries:number[];problem?:string};
export type VariableReport={rows:VariableRow[];missing:string[];partial:string[];missions:VariableMission[]};
export type VariableAction=
  | {kind:"rename"|"default";index:number;value:string;all?:boolean}
  | {kind:"create";index?:number;name:string;value:string;missions:number[]};
export type VariableScan=Awaited<ReturnType<typeof variableReport>>;

function comparison(op:string,arg:string) {
  const symbols={IsTrue:"True",IsFalse:"False",StringEqual:"=",NumberEqual:"=",NumberGreaterThan:">",
    NumberLessThan:"<",NumberGreaterThanOrEqual:">=",NumberLessThanOrEqual:"<=",StringNotEqual:"≠",NumberNotEqual:"≠"};
  return [symbols[op]??op,arg].filter(Boolean).join(" ");
}

// A snapshot selects the mission whose values a rule reads. Its number isn't a variable.
export function variableLinks(doc:Doc) {
  const links:{file:string;entry?:number;snapshot?:string;mission?:boolean}[]=[];
  for(const k of doc.entries) {
    const id=/^mission([1-9]\d*)$/i.exec(k.section?.name)?.[1];
    if(!k.value)continue;
    if(id && /^(filepath|oncompletepath)_\w+$/i.test(k.name) && /\.x(?:a)?ml$/i.test(k.value))
      links.push({file:k.value,entry:Number(id),snapshot:field(k.section,"campaignvariablesmission")?.value});
    if((/^(?:mission|(?:taskforce\d+)?roster|theaterorbat|ports|airbases|formations|commandersettings|campaignlocalization)file$/i.test(k.name)
        || /^dynamicunitgeneration$/i.test(k.section?.name)&&/^.+rosterfile$/i.test(k.name))
        && /\.ini$/i.test(k.value)) {
      const mission=!!id&&field(k.section,"type")?.value==="Mission"&&field(k.section,"missionfile")===k;
      links.push({file:k.value,entry:id?Number(id):undefined,mission});
    }
  }
  return links;
}

// An insertion is relative to the same parsed snapshot as the other uses.
function insertionPoint(doc:Doc):Insertion|undefined {
  const sections=doc.sections.filter(s=>/^campaignvariables$/i.test(s.name));
  if(doc.modifiers.length||sections.length>1)return;
  const section=sections[0];
  if(section) {
    const line=section.keys.at(-1)?.line??section.line;
    return {line,start:doc.lines[line].length,width:0,before:"\n",after:""};
  }
  const line=doc.lines.length-1,start=doc.lines[line].length;
  const gap=start?"\n\n":line&&doc.lines[line-1].trim()?"\n":"";
  return {line,start,width:0,before:gap+"[CampaignVariables]\n",after:start?"":"\n"};
}

// Keep spans in VS Code's UTF-16 coordinates. Only the key of a JSON pair,
// the first field of a rule and the name inside a binding are rename targets.
export function variableUses(doc:Doc,campaign=false) {
  const uses:VariableUse[]=[];
  let partial=!!doc.modifiers.length;
  for(const s of doc.sections) {
    const id=campaign&&/^mission([1-9]\d*)$/i.exec(s.name)?.[1];
    const entry=id?Number(id):undefined;
    const setting=/^campaignsetting_(.+)$/i.exec(s.name);
    const defaults=/^(campaignvariables|persistentdata)$/i.test(s.name);
    const trigger=/^trigger\d+$/i.test(s.name)?field(s,"name")?.value:"";
    const add=(raw:string,role:VariableUse["role"],value:string,reason:string,line:number,start:number,
        target?:DefaultTarget,width=raw.trim().length)=>{
      const name=raw.trim();
      if(name)uses.push({name,role,value,reason,line,start:start+raw.indexOf(name),width,section:s.name,entry,target});
    };
    const target=(k:IniEntry):DefaultTarget=>({line:k.line,start:k.valueStart,width:k.value.length});
    if(setting) {
      const key=field(s,"default");
      const pos:DefaultTarget=key?target(key):{line:s.line,start:doc.lines[s.line].length,width:0,insert:true};
      pos.choices=field(s,"options")?.value.split("|").map(t=>t.trim()).filter(Boolean);
      if(s.keys.filter(k=>/^default$/i.test(k.name)).length>1)partial=true;
      add(setting[1],"Default",key?.value??"","Campaign setting",s.line,s.start+"CampaignSetting_".length,pos);
    }
    for(const k of s.keys) {
      const {name:key,value,line,valueStart}=k;
      if(defaults) {
        add(key,"Default",value,s.name,line,k.start,target(k));
        continue;
      }
      if(/^campaignsettings$/i.test(s.name)&&/^settings$/i.test(key)) {
        for(const m of value.matchAll(/[^,|]+/g))add(m[0],"Read","","Settings list",line,valueStart+m.index);
        continue;
      }
      if(!value || !/variable|^(unlockconditions|oncompleteaction)json$/i.test(key))continue;
      const gate=/^(.+?)ByVariable(AND|OR)$/i.exec(key);
      const action=/^(?:Action_|Campaign)Variable(Set|Add)(?:_\d+)?$/i.exec(key);
      const reward=/^Reward(Points|Cap)ByVariable$/i.exec(key);
      if(gate||action||reward) {
        for(const term of value.matchAll(/[^|]+/g)) {
          const [name,...args]=term[0].split(","),start=valueStart+term.index;
          if(reward) {
            const {valid,amount}=rewardTerm(term[0]);
            if(!valid){partial=true;continue;}
            args.pop();
            add(name,"Read",comparison(args.shift()?.trim(),args.join(",").trim()),"Reward "+reward[1]+" +"+amount,line,start);
          } else if(gate) {
            const snapshot=/^unlock$/i.test(gate[1])&&field(s,"unlockvariablesmission")?.value;
            const label=gate[1].replace(/^TaskForceMode/i,"")+" "+gate[2].toUpperCase()+(snapshot?" · from #"+snapshot:"");
            add(name,"Read",comparison(args.shift()?.trim(),args.join(",").trim()),label,line,start);
          } else {
            const arg=args.join(",").trim(),increment=/add/i.test(action[1]);
            add(name,"Write",increment && !/^[+-]/.test(arg)?"+"+arg:arg,trigger||(increment?"Add":"Set"),line,start);
          }
        }
      } else if(/^(unlockconditions|oncompleteaction)json$/i.test(key)) {
        const write=/^on/i.test(key),list=write?"setPersistentOnComplete":"persistentEquals";
        try {
          const pairs=JSON.parse(value)[list]??[];
          if(!Array.isArray(pairs))throw Error();
          if(!pairs.length)continue;
          // JSON is a YAML subset. The existing parser supplies lossless scalar ranges.
          const tree=parseDocument(value,{schema:"json"});
          if(tree.errors.length)throw Error();
          for(const [i,pair] of pairs.entries()) {
            const token=tree.getIn([list,i,"key"],true);
            if(!isScalar(token)||!token.range||typeof pair?.key!=="string"||token.value!==pair.key||
                !pair.key.trim()||pair.key!==pair.key.trim()||!["string","number","boolean"].includes(typeof pair.value)) {
              partial=true;continue;
            }
            const [a,b]=token.range;
            add(pair.key,write?"Write":"Read",String(pair.value),write?"On completion":"Unlock · JSON",
              line,valueStart+a+1,undefined,b-a-2);
          }
        } catch {partial=true;}
      } else if(/^condition_.+_variable$/i.test(key)) {
        const prefix=key.slice(0,-8).toLowerCase();
        add(value,"Read",comparison(field(s,prefix+"checktype")?.value,field(s,prefix+"compareto")?.value),trigger||"Condition",line,valueStart);
      } else if(/variable$/i.test(key)) {
        add(value,"Read","",key,line,valueStart);
      }
    }
  }
  return {uses,partial,insertion:campaign?undefined:insertionPoint(doc)};
}

export function pageVariables(xml:string) {
  const uses:VariableUse[]=[];
  if(!/CampaignVariables\[/i.test(xml))return uses;
  let line=0,lineStart=0;
  const newline=/\r\n?|\n/g;
  for(const el of pageElements(xml))for(const [key,span] of el.fields) {
    const attr=xml.slice(span.start,span.end);
    if(!/^\s*\{(?:\w+:)?Binding\b/i.test(attr)&&!/^(path|binding)$/i.test(key))continue;
    for(const m of attr.matchAll(/CampaignVariables\[\s*([^\]\s]+)\s*\](?:\.(\w+))?/gi)) {
      const offset=span.start+m.index+m[0].indexOf(m[1],"CampaignVariables[".length);
      newline.lastIndex=lineStart;
      while(newline.exec(xml)&&newline.lastIndex<=offset) {line++;lineStart=newline.lastIndex;}
      uses.push({name:m[1],role:"Read",value:m[2]??"",reason:"Page binding",line,section:"XML",
        start:offset-lineStart,width:m[1].length});
    }
  }
  return uses;
}

// Retain source URIs in the host. The webview can only request a row from this report.
export async function variableReport(local:VariableFile,links:ReturnType<typeof variableLinks>,
    files:VariableFile[],pageUris:[string,string][],read:(uri:string)=>Promise<string>,cancelled:()=>boolean) {
  const inputs=new Map(files.map(f=>[f.file,f])),pages=new Map(pageUris);
  const locations:(VariableUse & {uri:string;file:string})[]=[],rows:VariableRow[]=[];
  const missing=new Set<string>(),partial=new Set<string>(),seen=new Set<string>();
  function include(f:VariableFile,entry?:number,snapshot?:string) {
    if(f.partial)partial.add(f.file);
    for(const use of f.uses) {
      const index=locations.length;
      locations.push({...use,uri:f.uri,file:f.file});
      rows.push({...use,file:f.file,index,entry:entry??use.entry,
        reason:snapshot?use.reason+" · from #"+snapshot:use.reason});
    }
  }
  include(local);
  const missions=new Map<string,VariableMission>();
  for(const {file,entry,snapshot,mission} of links) {
    if(mission) {
      const target=inputs.get(file),key=target?.uri??file;
      const problem=!target?"File unavailable":target.uri===local.uri?"Campaign file":
        target.partial?"Incomplete scan":!target.insertion?"Multiple variable sections":undefined;
      if(!missions.has(key))missions.set(key,{file,problem,entries:[]});
      missions.get(key).entries.push(entry);
    }
    if(cancelled())break;
    const id=JSON.stringify([entry,file]);
    if(seen.has(id))continue;
    seen.add(id);
    const uri=pages.get(file);
    if(uri&&!inputs.has(file)) {
      try {inputs.set(file,{uri,file,uses:pageVariables(await read(uri))});}
      catch {missing.add(file);}
    }
    const source=inputs.get(file);
    if(source)include(source,entry,snapshot);
    else missing.add(file);
  }
  return {locations,sources:[local,...inputs.values()],report:{rows,missions:[...missions.values()],missing:[...missing],partial:[...partial]}};
}

export function variableChanges(scan:VariableScan,edit:VariableAction) {
  const {locations,report}=scan,selected=locations[edit.index],value=edit.value?.trim();
  if(!value||/[\r\n]/.test(edit.value))throw Error("Enter a single-line value.");
  const changes:{uri:string;file:string;position:Position;text:string;insert?:boolean}[]=[];
  if(edit.kind!=="rename"&&(parse("Key="+value).entries[0]?.value!==value||/[|,]/.test(value)))
    throw Error("Avoid INI comment markers and list separators.");
  if(edit.kind==="create"||edit.kind==="rename") {
    const name=edit.kind==="create"?edit.name?.trim():value;
    if(!name||!/^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(name))throw Error("Use letters, digits, underscores, dots or hyphens.");
    if(locations.some(r=>r.name!==selected?.name&&r.name.toLowerCase()===name.toLowerCase()))
      throw Error("Another variable already uses this name.");
  }
  if(edit.kind==="create") {
    const name=edit.name.trim();
    if(edit.index!==undefined&&(!Number.isInteger(edit.index)||selected?.name!==name))
      throw Error("Choose an existing variable to add to more missions.");
    if(!Array.isArray(edit.missions)||!edit.missions.length)throw Error("Choose at least one mission.");
    for(const index of new Set(edit.missions)) {
      const mission=report.missions[index];
      if(!Number.isInteger(index)||!mission||mission.problem)throw Error("Choose an available mission.");
      const source=scan.sources.find(s=>s.file===mission.file);
      if(!source?.insertion)throw Error("Mission is no longer available.");
      if(source.uses.some(r=>r.role==="Default"&&r.name.toLowerCase()===name.toLowerCase()))
        throw Error(name+" is already defined in "+mission.file+".");
      const {before,after,...position}=source.insertion;
      changes.push({uri:source.uri,file:mission.file,position,text:before+name+"="+value+after});
    }
    return changes;
  }
  if(!selected||!Number.isInteger(edit.index))throw Error("Variable no longer available.");
  const rename=edit.kind==="rename",all=rename||edit.all;
  if(all&&(report.missing.length||report.partial.length))throw Error("Resolve the incomplete campaign files before applying a campaign-wide change.");
  const name=selected.name;
  if(!rename&&(edit.kind!=="default"||!selected.target))throw Error("Select an editable default.");
  const seen=new Set<string>();
  for(const use of all?locations:[selected]) {
    if(use.name!==name||!rename&&!use.target)continue;
    const pos=rename?use:use.target;
    const key=JSON.stringify([use.uri,pos.line,pos.start]);
    if(seen.has(key))continue;
    seen.add(key);
    if(!rename) {
      const options=use.target.choices;
      if(options?.length&&!options.includes(value))throw Error("Choose a valid setting for "+use.file+".");
      if(/^true$|^false$/i.test(use.value)&&!/^(true|false)$/i.test(value))throw Error("Choose True or False for "+use.file+".");
      if(use.value&&Number.isFinite(Number(use.value))&&!Number.isFinite(Number(value)))throw Error("Enter a number for "+use.file+".");
    }
    if(value!==(rename?name:use.value)||!rename&&use.target.insert)
      changes.push({uri:use.uri,file:use.file,position:pos,text:value,insert:!rename&&use.target.insert});
  }
  if(!changes.length)throw Error("Enter a different "+(rename?"name.":"value."));
  return changes;
}
