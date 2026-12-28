import type {IniSection} from "./ini";

export const comparisons={
  IsTrue:"Is true",IsFalse:"Is false",BoolEqual:"Boolean equals",NumberEqual:"Number equals",
  NumberGreaterThan:"Greater than",NumberLessThan:"Less than",StringEqual:"Text equals"
};
export function rewardTerm(raw:string) {
  const split=raw.lastIndexOf(",");
  const condition=split<0?raw:raw.slice(0,split);
  const amount=split<0?"":raw.slice(split+1).trim();
  const valid=!!condition.split(",")[0].trim()&&/^\+?\d+$/.test(amount)&&+amount>0&&+amount<=2147483647;
  return {condition,amount,valid};
}
export const variableActions=["Spawn","Rearm","Repair"] as const;
export const variableAction=/^Action_Variable(Set|Add|Multiply|Divide|InvertBool)(?:_\d+)?$/i;
export const variableKey=/^(Spawn|Rearm|Repair)ByVariable(AND|OR)$/i;

export function oppositeKey(key:string) {
  const parts=variableKey.exec(key);
  if(parts)return parts[1]+"ByVariable"+(parts[2].toUpperCase()==="AND"?"OR":"AND");
}

export function comparisonName(op:string) {
  return Object.keys(comparisons).find(k=>k.toLowerCase()===op.trim().toLowerCase());
}
// A bare name means IsTrue. Unknown checks must round-trip verbatim.
export function variableTerm(text:string) {
  const parts=text.split(","),[name,op="IsTrue",value=""]=parts;
  const check=comparisonName(op);
  if(!check||!name.trim()||parts.length>3||name!==name.trim())return;
  if(check.startsWith("Is")?parts.length===3:parts.length!==3)return;
  return {name,check,value};
}

export function comparisonValue(check:string,value:string) {
  switch(comparisonName(check)) {
    case "IsTrue":return "= True";
    case "IsFalse":return "= False";
    case "NumberGreaterThan":return "> "+value;
    case "NumberLessThan":return "< "+value;
    case "StringEqual":return "= "+JSON.stringify(value);
    case "NumberEqual":case "BoolEqual":return "= "+value;
    default:return "· "+check;
  }
}

export function scenarioVariables(sections:IniSection[]) {
  const names=new Set<string>();
  for(const section of sections) {
    if(/^language_/i.test(section.name))continue;
    for(const {name,value} of section.keys) {
      if(/^CampaignVariables$/i.test(section.name))names.add(name);
      else if(/^Condition_.*Variable$/i.test(name))names.add(value);
      else if(variableKey.test(name)||variableAction.test(name)) {
        for(const term of value.split("|"))names.add(term.split(",",1)[0].trim());
      }
    }
  }
  names.delete("");
  return names;
}
