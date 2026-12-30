import {DiagnosticSeverity as Severity} from "vscode-languageserver/node";
import {field,type IniEntry,type IniSection} from "./ini";
import type {CampaignGraph,MissionNode} from "./campaign-graph";
import {get,yes,names,tests,matches,missionEffects,outcomes,signature,
  type Values,type Doc,type Outcome,type Test} from "./campaign-effects";

class Limit extends Error {}
type Pair={key:string;value:string|number|boolean};
type Unlock={completedMissions?:number[];persistentEquals?:Pair[];variablesAND?:string;variablesOR?:string;variablesMission?:number};
type State={done:bigint;open:bigint;spent:bigint;vars:Values;loss?:number;last?:number;previous?:State};
export type CampaignTrace={
  states:number;
  limited:boolean;
  paths:Record<number,{id:number;failed:boolean}[]>;
};
type Link={mission?:number;key:IniEntry;label:string};
export type Finding={id:number;key:IniEntry;code:string;message:string;links?:Link[];severity?:Severity};
const keyOf=(s:IniSection,...names:string[])=>names.map(n=>field(s,n)).find(Boolean)??s.keys[0];
const persistent=(name:string)=>"persistent:"+name;
const mask=(ids:number[],bits:Map<number,bigint>)=>ids.reduce((m,id)=>m|(bits.get(id)??0n),0n);
const split=(list:string)=>names(list).map(Number).filter(Number.isSafeInteger);

function compile(node:MissionNode,s:IniSection,bits:Map<number,bigint>,mission?:Doc) {
  // ParseUnlock uses Parents as a fallback only when there is no JSON.
  const json=get(s,"unlockconditionsjson");
  const rule:Unlock=json?JSON.parse(json):{completedMissions:node.parents};
  if([rule.variablesAND,rule.variablesOR].some(value=>value!=null&&typeof value!=="string"))
    throw new SyntaxError("Invalid campaign condition");
  const action=get(s,"oncompleteactionjson");
  const sets:Pair[]=action?JSON.parse(action)?.setPersistentOnComplete??[]:[];
  if(!Array.isArray(sets)||sets.some(p=>typeof p?.key!=="string"))throw new SyntaxError("Invalid completion action");
  const source=Number(rule.variablesMission||get(s,"unlockvariablesmission")||0);
  const prefix=source?source+":":"";
  const all=tests(rule.variablesAND?.trim()||get(s,"unlockbyvariableand"));
  const any=tests(rule.variablesOR?.trim()||get(s,"unlockbyvariableor"));
  const equal=rule.persistentEquals??[];
  function allows(vars:Values) {
    return equal.every(p=>vars.get(persistent(p.key))===String(p.value))&&
      all.every(g=>matches(vars,g,prefix))&&(!any.length||any.some(g=>matches(vars,g,prefix)));
  }
  return {node,s,bit:bits.get(node.id),source,all,any,equal,sets,allows,
    needs:mask(rule.completedMissions??[],bits),
    expires:mission?mask(split(get(s,"expiresaftermissioncomplete")),bits):0n,
    once:yes(s,"singleattempt"),final:yes(s,"taskforcemodefinalmission"),
    model:mission&&missionEffects(mission,node.result),reached:new Set<string>(),cache:new Map<string,Outcome[]>()};
}
type Entry=ReturnType<typeof compile>;

// Backward slice from unlocks, campaign victory and scripted victory triggers.
// Aircraft losses used only by SpawnByVariable need no independent state bits.
function tracked(entries:Entry[],victory:Test[]) {
  const keys=new Set<string>(),required=new Set<string>();
  function watch(t:Test) {
    keys.add(t.name);
    if(t.arg)keys.add(t.arg);
  }
  victory.forEach(watch);
  for(const e of entries)[...e.all,...e.any].forEach(watch);
  let size=-1;
  while(size!==keys.size+required.size) {
    size=keys.size+required.size;
    for(const e of entries)for(const t of e.model?.triggers??[]) {
      if(t.win||t.defeat||required.has(e.node.id+":"+t.id)||t.changes.some(c=>keys.has(c.name))) {
        t.checks.forEach(watch);
        for(const r of t.requires)required.add(e.node.id+":"+r);
      }
    }
  }
  return keys;
}

function initial(doc:Doc,keys:Set<string>) {
  const vars:Values=new Map();
  for(const s of doc.sections) {
    const setting=/^campaignsetting_(.+)$/i.exec(s.name)?.[1].toLowerCase();
    if(setting&&keys.has(setting))vars.set(setting,undefined);
    if(/^persistentdata$/i.test(s.name))for(const k of s.keys)vars.set(persistent(k.name),k.value);
    if(/^campaignvariables$/i.test(s.name))for(const k of s.keys) {
      const name=k.name.toLowerCase();
      if(keys.has(name))vars.set(name,k.value);
    }
  }
  return vars;
}

function objectiveConflicts(e:Entry,findings:Finding[]) {
  const triggers=e.model.triggers;
  for(const t of triggers.filter(t=>t.win)) {
    const needed=new Set([t.id]);
    for(const id of needed)for(const r of triggers.find(x=>x.id===id)?.requires??[])needed.add(r);
    const path=triggers.filter(x=>needed.has(x.id));
    const completed=path.flatMap(x=>names(get(x.section,"action_objectivescompleted")));
    const conflict=path.find(x=>names(get(x.section,"action_objectivesfailed")).some(id=>completed.includes(id)));
    if(!conflict)continue;
    const id=names(get(conflict.section,"action_objectivesfailed")).find(id=>completed.includes(id));
    const success=path.find(x=>names(get(x.section,"action_objectivescompleted")).includes(id));
    findings.push({id:e.node.id,key:field(e.s,"missionfile"),code:"campaign-objectives",
      message:t.section.name+" requires actions that both complete and fail objective '"+id+"'. Check the victory sequence.",
      links:[{mission:e.node.id,key:field(success.section,"action_objectivescompleted"),label:"Completes "+id},
        {mission:e.node.id,key:field(conflict.section,"action_objectivesfailed"),label:"Fails "+id}]});
  }
}

export function executeCampaign(doc:Doc,graph:CampaignGraph,missions:Map<number,Doc>,cancelled=()=>false) {
  const findings:Finding[]=[],reachable=new Set<number>(),withoutFailure=new Set<number>();
  // The breadth-first search already has a predecessor chain for every
  // reached state. Only materialize its steps for the campaign webview.
  const examples=new Map<number,State>();
  function trace():CampaignTrace {
    const paths:CampaignTrace["paths"]={};
    for(const [id,example] of examples) {
      const steps:CampaignTrace["paths"][number]=[];
      for(let st=example;st.previous;st=st.previous)
        steps.push({id:st.last,failed:st.previous.done===st.done});
      paths[id]=steps.reverse();
    }
    return {states:result.states,limited:result.limited,paths};
  }
  const result={findings,reachable,withoutFailure,states:0,limited:false,trace};
  const bits=new Map(graph.entries.map(({id},i)=>[id,1n<<BigInt(i)]));
  const sections=new Map(doc.sections.map(s=>[s.line,s]));
  if(!graph.canAnalyze||graph.entries.some(n=>n.warnings.some(w=>/^Invalid|^Missing Mission\d/.test(w))||n.type==="Mission"&&!missions.has(n.id)))return result;
  if(graph.entries.length>512){result.limited=true;return result;}
  let entries:Entry[];
  try {entries=graph.entries.map(n=>compile(n,sections.get(n.line),bits,missions.get(n.id)));}
  catch(error) {if(error instanceof SyntaxError)return result;throw error;}
  const mode=doc.sections.find(s=>/^taskforcemode$/i.test(s.name));
  const taskForce=yes(mode,"enabled");
  // On a fresh task-force campaign with airbases, a failed attempt saves global
  // variables but neither completes the entry nor writes a mission snapshot.
  const keepLoss=taskForce&&!!get(mode,"airbasesfile")?.trim();
  const victory=taskForce?tests(get(mode,"victorybyvariableand")):[];
  const keys=tracked(entries,victory),start=initial(doc,keys);
  const snapshots=new Map<number,Set<string>>();
  for(const e of entries)if(e.source) {
    if(!snapshots.has(e.source))snapshots.set(e.source,new Set());
    for(const t of [...e.all,...e.any]) {
      snapshots.get(e.source).add(t.name);
      if(t.arg)snapshots.get(e.source).add(t.arg);
    }
  }
  const needed=entries.reduce((m,e)=>m|e.needs|e.expires,0n);
  const terminalPages=entries.reduce((m,e)=>!e.model&&!(e.bit&needed)&&!e.sets.length?m|e.bit:m,0n);
  const losses=new Map<number,State>(),eligible=new Set<number>();
  const queue:State[]=[],seen=new Set<string>();
  let victoryPossible=false,stalled:State,steps=0;
  const scripted=entries.filter(e=>e.model?.triggers.some(t=>t.win));
  // A completion mask alone cannot distinguish mutually exclusive variable
  // histories, sticky unlocks or a failed single attempt.
  const initialState:State={done:0n,spent:0n,open:0n,vars:start};
  for(const e of entries) {
    if(yes(e.s,"iscomplete"))initialState.done|=e.bit;
    if(e.node.unlocked)initialState.open|=e.bit;
  }

  function enqueue(st:State) {
    for(const e of entries) {
      if(st.done&e.bit||st.open&e.bit||(st.done&e.needs)!==e.needs)continue;
      eligible.add(e.node.id);
      if(e.allows(st.vars))st.open|=e.bit;
    }
    st.open&=~(st.done|st.spent);
    const id=[st.done,st.open,st.spent,Number(!!st.loss),signature(st.vars)].join("/");
    if(seen.has(id))return;
    if(seen.size>=8192)throw new Limit();
    seen.add(id);queue.push(st);
  }

  try {
    enqueue(initialState);
    for(let i=0;i<queue.length;i++) {
      if(cancelled())return result;
      const st=queue[i];
      result.states++;
      let available=false;
      const won=victory.length>0&&victory.every(g=>matches(st.vars,g));
      if(won)victoryPossible=true;
      for(const e of entries) {
        const {bit,node,model}=e,id=node.id;
        if(!(st.open&bit)||st.done&e.expires)continue;
        available=true;
        // Prefer a path without defeats even if a retry is found first.
        if(!reachable.has(id)||(!st.loss&&!withoutFailure.has(id)))examples.set(id,st);
        reachable.add(id);
        if(!st.loss)withoutFailure.add(id);
        else if(!losses.has(id))losses.set(id,st);
        // We have observed this leaf. If it can neither change state nor
        // affect any later prerequisite, there is no ordering left to explore.
        if(bit&terminalPages)continue;
        const sig=signature(st.vars);
        let actions=e.cache.get(sig);
        if(!actions) {
          actions=model?outcomes(model,st.vars,keys,e.reached):[{vars:st.vars,failed:false}];
          e.cache.set(sig,actions);
        }
        for(const action of actions) {
          if(++steps>50000)throw new Limit();
          const override=action.failed&&victory.length>0&&victory.every(g=>matches(action.vars,g));
          if(action.failed&&!override) {
            if(keepLoss||e.once)enqueue({...st,previous:st,spent:e.once?st.spent|bit:st.spent,
              vars:keepLoss?action.vars:st.vars,loss:st.loss??id,last:id});
            continue;
          }
          const vars=new Map(action.vars);
          for(const pair of e.sets)vars.set(persistent(pair.key),String(pair.value));
          if(model&&snapshots.has(id))for(const key of snapshots.get(id))if(vars.has(key))vars.set(id+":"+key,vars.get(key));
          if(!(needed&bit)&&signature(vars)===sig)continue;
          enqueue({...st,previous:st,vars,done:st.done|bit,last:id});
        }
      }
      if(!available&&!won&&st.last&&!stalled&&entries.some(n=>n.needs&bits.get(st.last))&&
          !entries.some(n=>n.final&&(st.done&n.bit)))stalled=st;
      // Reaching every entry on some path doesn't rule out a dead end on
      // another. Stop early only if no pending path can add a new finding.
      if(withoutFailure.size===entries.length&&(!victory.length||victoryPossible)&&
          scripted.every(e=>e.model.triggers.some(t=>t.win&&e.reached.has(t.id)))&&
          (stalled||queue.slice(i+1).every(p=>p.open&terminalPages)))break;
    }
  } catch(error) {
    if(!(error instanceof Limit))throw error;
    result.limited=true;
    return result;
  }

  for(const e of entries) {
    const {node,s,model}=e,id=node.id;
    const key=keyOf(s,"unlockconditionsjson","unlockbyvariableand","unlockbyvariableor","parents","missionfile");
    const attempted=losses.get(id);
    if(model&&reachable.has(id)) {
      objectiveConflicts(e,findings);
      const wins=model.triggers.filter(t=>t.win);
      if(wins.length&&!wins.some(t=>e.reached.has(t.id)))
        findings.push({id,key:field(s,"missionfile"),code:"campaign-victory",
          message:"No modeled path satisfies the prerequisites of a scripted victory in #"+id+". Check variable and trigger conditions.",
          links:wins.map(t=>({mission:id,key:field(t.section,"action_victory"),label:t.section.name}))});
    }
    if(withoutFailure.has(id)||initialState.done&e.bit)continue;
    const expiry=field(s,"expiresaftermissioncomplete");
    if(!reachable.has(id)&&expiry&&(eligible.has(id)||e.node.unlocked)&&!(e.all.length||e.any.length||e.equal.length)) {
      findings.push({id,key:expiry,code:"campaign-expired",message:"Entry #"+id+" is already expired whenever its prerequisites are met."});
      continue;
    }
    // Report the first blocked gate, not every dependent mission behind it.
    if(!eligible.has(id)&&!e.final&&entries.some(p=>(p.bit&e.needs)&&!reachable.has(p.node.id)&&!(initialState.done&p.bit)))continue;
    const gates=[...e.all,...e.any];
    const writers=entries.flatMap(parent=>parent.model?.triggers.flatMap(t=>t.changes
      .filter(c=>gates.some(g=>g.name===c.name)).map(c=>({parent,t,c})))??[]);
    const links:Link[]=writers.slice(0,4).map(({parent,t,c})=>({mission:parent.node.id,key:c.key,
      label:"#"+parent.node.id+" · "+t.section.name+" · "+(get(t.section,"name")||c.name)}));
    const defeat=writers.find(w=>w.t.defeat&&(!attempted||w.parent.node.id===attempted.loss)&&
      gates.some(g=>g.name===w.c.name&&matches(new Map([[g.name,w.c.value]]),g)));
    if(defeat)links.push({key:field(defeat.parent.s,"requiredresult"),label:"Minimum result for #"+defeat.parent.node.id});
    if(attempted) {
      if(entries.some(p=>(p.bit&e.needs)&&losses.has(p.node.id)&&!withoutFailure.has(p.node.id)))continue;
      const path:string[]=[];
      for(let st=attempted;st?.previous;st=st.previous) {
        const failed=st.previous.done===st.done;
        path.push("#"+st.last+(failed?" (failed)":" (completed)"));
        if(failed&&st.last===attempted.loss)break;
      }
      const saved=field(mode,"airbasesfile");
      if(saved)links.push({key:saved,label:"Airbases enable saving variables on defeat"});
      // A defeat branch can be intentional. Requiring a completed mission
      // and a flag set by its losing trigger forces a fail-then-retry route.
      const conflict=writers.length===1&&defeat?.c.op==="set"&&!!(e.needs&defeat.parent.bit);
      const reason=conflict ? "Entry #"+id+" requires completing #"+attempted.loss+" ("+defeat.parent.node.result+
        " or better), but only "+defeat.t.section.name+" sets "+defeat.c.key.value.replace(",","=")+" and it ends in defeat. "+
        "The modeled route relies on task-force airbases preserving that flag across a retry." :
        "Entry #"+id+" only unlocks after a failed attempt in this model.";
      findings.push({id,key,code:"campaign-retry",links,severity:conflict?Severity.Error:Severity.Hint,
        message:reason+" One path is "+path.reverse().concat("#"+id).join(" → ")});
    } else if(defeat&&writers.length===1) {
      findings.push({id,key,code:"campaign-outcome",links,
        message:"Entry #"+id+" cannot unlock in the modeled paths. "+defeat.t.section.name+" in #"+defeat.parent.node.id+
          " sets "+defeat.c.key.value.replace(",","=")+" but ends below the required "+defeat.parent.node.result+"."});
    } else {
      findings.push({id,key,code:"campaign-unreachable",links,
        message:"No modeled path unlocks "+(e.final?"final ":"")+"entry #"+id+". "+
          (eligible.has(id)?"Once its prerequisites are met, no reachable state satisfies "+key.name+"="+key.value+".":"Its prerequisites never complete together.")});
    }
  }
  if(victory.length&&!victoryPossible) {
    const id=entries.find(e=>e.final)?.node.id??entries.at(-1)?.node.id;
    if(id)findings.push({id,key:field(mode,"victorybyvariableand"),code:"campaign-victory",
      message:"No reachable combination of campaign variables satisfies VictoryByVariableAND."});
  }
  if(stalled) {
    const e=entries.find(e=>e.node.id===stalled.last);
    if(!findings.some(f=>f.severity!==Severity.Hint&&(entries.find(n=>n.node.id===f.id).needs&e.bit)))
      findings.push({id:stalled.last,key:keyOf(e.s,"missionfile","oncompleteactionjson","type"),code:"campaign-dead-end",severity:Severity.Hint,
        message:"After #"+stalled.last+" a modeled path leaves no playable successor. Check the branch conditions and expiry rules."});
  }
  return result;
}
