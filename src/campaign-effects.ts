import {field,type IniEntry,type IniSection,type parse} from "./ini";
import {campaignOptions} from "./campaign-fields";

export type Doc=ReturnType<typeof parse>;
// Absent and unknown differ. A missing variable fails even an IsFalse test.
// An unknown value admits both paths, e.g. a value supplied by campaign settings.
export type Values=Map<string,string|undefined>;
export const get=(s:IniSection,k:string)=>field(s,k)?.value;
export const yes=(s:IniSection,k:string)=>/^true$/i.test(get(s,k));
export const signature=(vars:Values)=>JSON.stringify([...vars].sort(([a],[b])=>a<b?-1:a>b?1:0));
export const names=(raw:string)=>raw?.split(",").map(v=>v.trim().toLowerCase()).filter(Boolean)??[];
export type Test={name:string;op:string;arg?:string};

export function tests(raw:string):Test[] {
  if(!raw?.trim())return [];
  return raw.split("|").map(term=>{
    const [name,op="istrue",arg]=term.split(",").map(v=>v.trim().toLowerCase());
    return {name,op,arg};
  });
}

export function matches(vars:Values,t:Test,prefix="") {
  const key=prefix+t.name;
  if(!vars.has(key))return false;
  const value=vars.get(key);
  if(value===undefined)return true;
  const bool=value.toLowerCase()==="true";
  if(t.op==="istrue")return bool;
  if(t.op==="isfalse")return !bool;
  if(t.arg===undefined)return true;
  const arg=vars.has(prefix+t.arg)?vars.get(prefix+t.arg):t.arg;
  if(arg===undefined)return true;
  if(t.op==="stringequal")return value.toLowerCase()===arg.toLowerCase();
  if(t.op==="boolequal")return bool===(arg.toLowerCase()==="true");
  const a=Math.fround(Number(value)),b=Math.fround(Number(arg));
  if(!Number.isFinite(a)||!Number.isFinite(b))return true;
  switch(t.op) {
    case "numberequal":return a===b;
    case "numberlessthan":return a<b;
    case "numbergreaterthan":return a>b;
    default:return true;
  }
}

type Change={key:IniEntry;op:string;name:string;value:string};
function changes(section:IniSection) {
  const result:Change[]=[];
  for(const key of section.keys) {
    const op=/^(?:action_|campaign)variable(set|add|multiply|divide|invertbool)(?:_\d+)?$/i.exec(key.name)?.[1].toLowerCase();
    if(!op)continue;
    for(const term of key.value.split("|")) {
      const [name,...rest]=term.split(",");
      result.push({key,op,name:name.trim().toLowerCase(),value:rest.join(",").trim()});
    }
  }
  return result;
}

function apply(vars:Values,{op,name,value}:Change,repeatable:boolean) {
  const prior=vars.get(name);
  let next:string;
  if(op==="set")next=value;
  else if(!repeatable&&prior!==undefined) {
    if(op==="invertbool")next=/^true$/i.test(prior)?"False":"True";
    else {
      const a=Number(prior),b=Number(value);
      const n=Math.fround(op==="add"?a+b:op==="multiply"?a*b:a/b);
      if(Number.isFinite(n))next=String(n);
    }
  }
  vars.set(name,next);
}

// Only mandatory conditions constrain a path. Timing, combat and unsupported
// expressions are nondeterministic. Never require an optional OR operand.
export function requiredConditions(s:IniSection) {
  const raw=get(s,"conditionscompleted")?.toLowerCase().trim();
  if(!raw||!/^<[^<>]+>(?:\s*and\s*<[^<>]+>)*$/.test(raw))return [];
  return Array.from(raw.matchAll(/<([^<>]+)>/g),m=>"condition_"+m[1]+"_");
}

function guards(s:IniSection) {
  const checks:Test[]=[],requires:string[]=[];
  for(const prefix of requiredConditions(s)) {
    const type=get(s,prefix+"type")?.toLowerCase();
    if(type==="variablecheck"&&get(s,prefix+"variable"))
      checks.push({name:get(s,prefix+"variable").toLowerCase(),op:get(s,prefix+"checktype")?.toLowerCase()??"istrue",
        arg:get(s,prefix+"compareto")?.toLowerCase()});
    if(type==="triggercompleted") {
      const refs=names(get(s,prefix+"triggers"));
      if(refs.length===1)requires.push(refs[0]);
    }
  }
  return {checks,requires};
}

export function missionEffects(doc:Doc,result:string) {
  const section=doc.sections.find(s=>/^mission$/i.test(s.name));
  const player=get(section,"playertaskforce")?.toLowerCase(),enemy=get(section,"enemytaskforce")?.toLowerCase();
  const ranks=campaignOptions.campaignResult;
  const needsWin=ranks.indexOf(result)>=ranks.indexOf("PyrrhicVictory");
  const defaults=doc.sections.filter(s=>/^campaignvariables$/i.test(s.name)).flatMap(s=>s.keys);
  const triggers=doc.sections.filter(s=>/^trigger\d+$/i.test(s.name)).map(s=>{
    const winner=get(s,"action_victory")?.toLowerCase(),end=yes(s,"action_endmission");
    return {section:s,id:s.name.toLowerCase(),...guards(s),changes:changes(s),end,
      win:!!player&&winner===player,defeat:needsWin&&end&&!!enemy&&winner===enemy};
  });
  return {defaults,triggers};
}
export type Effects=ReturnType<typeof missionEffects>;

export type Outcome={vars:Values;failed:boolean};

// Enumerate trigger orders only for writes and prerequisites observable by
// campaign gates. A normal completion is always possible through unmodelled
// score/mission logic. An explicit terminal action cannot precede another one.
export function outcomes(model:Effects,input:Values,keys:Set<string>,reached:Set<string>) {
  const start=new Map(input);
  for(const k of model.defaults) {
    const name=k.name.toLowerCase();
    if(keys.has(name)&&!start.has(name))start.set(name,/[,{}]/.test(k.value)?undefined:k.value);
  }
  const triggers=model.triggers;
  const required=new Set(triggers.flatMap(t=>t.requires));
  const active=triggers.filter(t=>t.win||t.defeat||required.has(t.id)||t.changes.some(c=>keys.has(c.name)));
  // For a large trigger network, admit every affected value instead of
  // enumerating all permutations or treating unexplored outcomes as impossible.
  function widen():Outcome[] {
    const vars=new Map(start);
    for(const t of active) {
      reached.add(t.id);
      for(const c of t.changes)if(keys.has(c.name))vars.set(c.name,undefined);
    }
    const result=[{vars,failed:false}];
    if(active.some(t=>t.defeat))result.push({vars,failed:true});
    return result;
  }
  if(active.length>14)return widen();
  const bits=new Map(active.map((t,i)=>[t.id,1n<<BigInt(i)]));
  const work=[{vars:start,fired:0n}],seen=new Set<string>(),results=new Map<string,Outcome>();
  function emit(vars:Values,failed:boolean) {
    results.set(Number(failed)+signature(vars),{vars,failed});
  }
  for(let i=0;i<work.length;i++) {
    const {vars,fired}=work[i];
    emit(vars,false);
    for(const t of active) {
      const bit=bits.get(t.id);
      if((fired&bit)||t.requires.some(r=>bits.has(r)&&!(fired&bits.get(r)))||!t.checks.every(g=>matches(vars,g)))continue;
      reached.add(t.id);
      if(!t.defeat&&!required.has(t.id)&&!t.changes.some(c=>keys.has(c.name)))continue;
      const next=new Map(vars);
      for(const c of t.changes)if(keys.has(c.name))apply(next,c,yes(t.section,"repeatable"));
      if(t.end)emit(next,t.defeat);
      else {
        const done=fired|bit,key=done+signature(next);
        if(seen.has(key))continue;
        if(seen.size>=512)return widen();
        seen.add(key);
        work.push({vars:next,fired:done});
      }
    }
  }
  return [...results.values()];
}
