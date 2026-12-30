import {parse} from "./ini";
import {editScenario,find,get,unitPattern} from "./scenario";

// Inspired by null's reference report. Restrict rewrites to known reference
// positions. A missed ID after compaction can silently point to another ship.
export function deletionPlan(text:string,id:string,others:string[]=[]) {
  return renumber(text,id,others);
}

// Move a whole generated group in one pass, including references to units that
// slide down to fill the gap. Never let a newly assigned ID match twice.
export function transferTraffic(text:string,ids:string[],side:string,kind:string){
  const plan=renumber(text,ids[0],ids.slice(1),{side,kind});
  if(plan.blocked.length)throw Error("Review references before moving traffic · "+plan.blocked.join(", "));
  return plan.result;
}

function renumber(text:string,id:string,others:string[],destination?:{side:string;kind:string}) {
  const doc=parse(text),parts=unitPattern.exec(id);
  if(!parts||!find(doc,id)||doc.modifiers.length)throw Error("Choose a unit in a complete scenario.");
  const [,side,kind]=parts,prefix=side+kind;
  const countKey="NumberOf"+prefix+(/^aircraft$/i.test(kind)?"":"s");
  const count=Number(get(find(doc,"Mission"),countKey));
  const family=doc.sections.filter(s=>unitPattern.exec(s.name)?.slice(1,3).join("")===prefix);
  if(!Number.isSafeInteger(count)||family.length!==count||family.some((_,i)=>!find(doc,prefix+(i+1))))
    throw Error("Repair unit numbering first.");
  const moves=new Map<string,string>();
  const selected=new Set([id,...others]);
  const removed=destination?new Set<string>():selected;
  let skipped=0;
  for(let i=1;i<=count;i++){
    if(selected.has(prefix+i))skipped++;
    else if(skipped)moves.set(prefix+i,prefix+(i-skipped));
  }
  if(skipped!==selected.size)throw Error("Choose units of one side and type.");
  let targetKey:string,targetCount:number;
  if(destination){
    const target=destination.side+destination.kind;
    targetKey="NumberOf"+target+(destination.kind==="Aircraft"?"":"s");
    targetCount=Number(get(find(doc,"Mission"),targetKey)??0);
    const existing=doc.sections.filter(s=>unitPattern.exec(s.name)?.slice(1,3).join("").toLowerCase()===target.toLowerCase());
    if(existing.length!==targetCount||existing.some((_,i)=>!find(doc,target+(i+1))))throw Error("Repair numbering for "+target+" first.");
    for(const source of selected)moves.set(source,target+(++targetCount));
  }
  const ids=[...removed,...moves.keys()];
  const token=new RegExp("(?<![a-z0-9])("+ids.map(x=>x.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&")).join("|")+")(?![a-z0-9])","gi");
  const lines=text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g),blocked:string[]=[],updates:string[]=[];
  const seen=new Set<string>();
  for(const s of doc.sections) {
    if(seen.has(s.name.toLowerCase()))throw Error("Duplicate section "+s.name);
    seen.add(s.name.toLowerCase());
    const owner=ids.find(t=>s.name===t||s.name.startsWith(t+"_"));
    if(removed.has(owner)) {
      if(lines[s.line+1]?.trimStart().startsWith("; @sp-ini:traffic-unit "))lines[s.line+1]="";
      for(const k of [s,...s.keys])lines[k.line]="";
      updates.push("Remove "+s.name);continue;
    }
    if(owner){
      const name=moves.get(owner)+s.name.slice(owner.length);
      lines[s.line]=lines[s.line].replace(s.name,()=>name);
      updates.push(s.name+" → "+name);
    } else if(s.name.match(token))blocked.push(s.name);
    const lang=/^Language_/i.test(s.name);
    for(const k of s.keys) {
      const loc=s.name+" · "+k.name;
      if(lang){
        const target=ids.find(t=>k.name.startsWith(t)&&/^(?:Short)?NameOverride(?:_\w+)?$/i.test(k.name.slice(t.length)));
        if(target){
          lines[k.line]=removed.has(target)?"":lines[k.line].replace(target,()=>moves.get(target));
          updates.push(loc);
        } else if(k.name.match(token))blocked.push(loc);
        continue;
      }
      if(k.name.match(token))blocked.push(loc);
      const counter=/^mission$/i.test(s.name)&&k.name.toLowerCase()===countKey.toLowerCase();
      if(!counter&&!k.value.match(token))continue;
      if(/^Name$|Description$|Message$/i.test(k.name))continue;
      if(k.repeated)throw Error("Resolve duplicate key "+loc);
      let value=String(count-skipped);
      if(!counter) {
        const formation=/_Formation\d+$/i.test(k.name);
        if(destination&&formation&&k.value.split("|")[0].split(",").some(v=>selected.has(v.trim()))){
          blocked.push(loc);continue;
        }
        const refs=formation||/^(?:Action_(?:Target)?Units|Condition_(?:.+_)?Units|AttachedUnits|AttachedAirbases|AllowedTargetForMissiles)$/i.test(k.name);
        const single=/^(HomeBase|RecoveryPoint|SpawnFrom|DespawnAt|PositionRelativeTo|ParentUnit|TargetUnit)$/i.test(k.name);
        if(!refs&&!single){blocked.push(loc);continue;}
        const [head,...metadata]=formation?k.value.split("|"):[k.value];
        const before=head.split(","),after=before.filter(v=>!removed.has(v.trim()));
        if(!after.length||single&&before.length!==after.length||formation&&(after.length<2||removed.has(before[0].trim()))){
          blocked.push(loc);continue;
        }
        if(after.some(v=>v.match(token)&&!moves.has(v.trim()))) {blocked.push(loc);continue;}
        if(before.length!==after.length&&/^Condition_/i.test(k.name)&&
          Number(get(s,k.name.replace(/_Units$/i,"_MinimumUnits")))>after.length){blocked.push(loc);continue;}
        value=[after.map(v=>moves.has(v.trim())?v.replace(v.trim(),()=>moves.get(v.trim())):v).join(","),...metadata].join("|");
      }
      const raw=lines[k.line];
      lines[k.line]=raw.slice(0,k.valueStart)+value+raw.slice(k.valueStart+k.value.length);
      updates.push(loc+" → "+value);
    }
  }
  let result=lines.join("");
  if(destination)result=editScenario(result,[
    {section:"Mission",key:targetKey,value:String(targetCount)},
    ...(count===skipped?[{section:"Mission",key:countKey,value:null}]:[])
  ]);
  const names=parse(result).sections.map(s=>s.name.toLowerCase());
  if(new Set(names).size!==names.length)throw Error("Renumbering would duplicate a section.");
  return {result,blocked,updates};
}
