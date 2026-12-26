import {field,type IniEntry,type IniSection,type parse} from "./ini";
import {triggerClauses,type Clause} from "./trigger-logic";
import {unitPattern} from "./scenario";

// Sea Power enables these actions by key presence. False still means
// "disable" for SetEnabledStatus, and zero is a valid heading or speed.
const switches=new Set([
  "setenabledstatus","setforcelasedstatus","enableflightdeckai","enableflightdeck",
  "onoffsensorsystems","enabledisablepropulsionsystems","enabledisablesensorsystems",
  "enabledisableweaponsystems","disablesystems","enablesystems",
  "unitheading","unittelegraph","unitvelocityinknots"
]);
const commands=new Set(["rearmunits","repairunits","unitsretreat","despawnunits","destroyunits",
  "unitreformformation","unitdisbandformation","teleporttoposition"]);
const enabled=(v:string)=>/^true$/i.test(v);

export const actionGroups=["Unit actions","Trigger actions","Campaign actions","Mission actions"] as const;
export function actionGroup(name:string) {
  const key=name.slice(7).toLowerCase();
  if(switches.has(key)||commands.has(key)||/^(unit|airstrike|attack|allowpartialairstrike|targetunits|delivertroops|forceemcon|prepareflightdeck)/.test(key))
    return "Unit actions";
  if(/^(enable|disable|reactivate|complete|fail)triggers$/.test(key))return "Trigger actions";
  if(/^(variable|campaign)/.test(key))return "Campaign actions";
  return "Mission actions";
}

export function affectedUnits(s:IniSection) {
  const list=field(s,"action_units"),mode=field(s,"action_unitsmatchingcondition"),from=field(s,"action_unitsfromcondition");
  const matching=mode?enabled(mode.value):!!from?.value;
  let required:IniEntry,strike:IniEntry,optional=false;
  for(const k of s.keys) {
    if(!/^action_/i.test(k.name))continue;
    const key=k.name.slice(7).toLowerCase(),v=k.value;
    if(switches.has(key)||commands.has(key)&&enabled(v)||
       key==="delivertroops"&&Number(v)>0||
       key==="forceemcon"&&v&&!/^nochange$/i.test(v)||
       /^(unitwaypoints|unittransfertotaskforce|unitrevealtotaskforce|targetunits)$/.test(key)&&v)
      required??=k;
    // Flight deck prep can fall back to the player task force. Strikes can
    // use a fixed position. Show a picker for a newly added, empty route too.
    if(key==="prepareflightdeck"&&enabled(v)||key==="unitwaypoints")optional=true;
    if(key==="airstrike"&&v&&!/^none$/i.test(v)) {
      if(field(s,"action_airstrikepositionnm")?.value)optional=true;
      else strike=k;
    }
  }
  // SceneCreator needs a strike position or a static unit at load time,
  // even if the units will be resolved from an area when the trigger runs.
  return {list,mode,from,matching,strike,required:required??strike,show:!matching&&(!!required||!!strike||optional)};
}

function positive(terms:Clause[],name:string):boolean {
  return terms.some(({operator,target})=>!operator.endsWith(" NOT")&&
    (typeof target==="string"?target===name:positive(target,name)));
}

function conditionProblem(s:IniSection,name:string) {
  if(!name)return "Choose a UnitsInTheArea condition in Action_UnitsFromCondition or turn off condition matching.";
  const prefix="condition_"+name.toLowerCase()+"_";
  const type=field(s,prefix+"type");
  if(!type||!/^unitsinthearea$/i.test(type.value))
    return "Action_UnitsFromCondition needs a UnitsInTheArea condition in this trigger. '"+name+"' does not select an area.";
  const raw=field(s,"conditionscompleted")?.value??"";
  const terms=triggerClauses(raw);
  if(terms?!positive(terms,name):!raw.includes("<")&&raw!==name)
    return "Use <"+name+"> outside NOT in ConditionsCompleted. Sea Power cannot select units from an absent or negated condition.";
  if(!field(s,prefix+"positionnm")?.value)
    return "Condition '"+name+"' needs a PositionNM or position anchor to select affected units.";
}

export function affectedUnitIssues(doc:ReturnType<typeof parse>) {
  const issues:{key:IniEntry;message:string;hint:boolean;offset:number;length:number}[]=[];
  // Patches and templates may obtain the action or unit definitions elsewhere.
  if(doc.modifiers.length)return issues;
  const units=new Set(doc.sections.filter(s=>unitPattern.test(s.name)||/Weapon\d+$/i.test(s.name)).map(s=>s.name));
  function report(key:IniEntry,message:string,hint=false,offset=0,length=key.value.length) {
    issues.push({key,message,hint,offset,length});
  }
  for(const s of doc.sections) {
    if(!/^Trigger\d+$/i.test(s.name)||s.keys.some(k=>k.repeated||/[{}]/.test(k.value)&&/^(Action_Units|ConditionsCompleted)/i.test(k.name)))continue;
    const {list,mode,from,matching,required,strike,show}=affectedUnits(s);
    if(matching) {
      // An empty match aborts the whole trigger, even for a variable action.
      const problem=conditionProblem(s,from?.value);
      if(problem)report(from??mode,problem);
    }
    if(!show&&!strike) {
      if(list)report(list,matching?"Condition matching overrides this affected unit list.":
        "No active action in this trigger uses Action_Units. Remove the unused list or add a unit action.",true);
      continue;
    }
    if(!list?.value.split(",").some(t=>t.trim())) {
      if(strike)report(list??strike,"Action_AirStrike needs Action_AirStrikePositionNM or explicit affected units at load time.");
      else if(required)report(list??required,required.name+" needs affected units. Select units in Action_Units or use a matching area condition.");
      continue;
    }
    for(const match of list.value.matchAll(/[^,]+/g)) {
      const id=match[0];
      if(!id.trim()||units.has(id))continue;
      const message=units.has(id.trim())?"Remove spaces around '"+id.trim()+"' in Action_Units. Sea Power looks up each ID exactly.":
        "No scenario unit matches '"+id+"' in Action_Units. Check the section name and capitalization.";
      report(list,message,false,match.index,id.length);
    }
  }
  return issues;
}
