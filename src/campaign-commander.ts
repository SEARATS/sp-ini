import {parse} from "./ini";
import {find,get,editIniSections,type Scenario} from "./scenario";
import type {ConfigAction,ConfigGroup} from "./campaign-config";

const settings="CommanderSettings";
const nations=(s:string)=>(s||"").split("|").map(n=>n.trim()).filter(Boolean);
export const commanderFile=(doc:Scenario)=>get(find(doc,"TaskForceMode"),"CommanderSettingsFile");
export const inlineCommander=(doc:Scenario)=>doc.sections.some(s=>/^(CommanderSettings|OfficerRanks|TaskForceRibbons|MissionRewards|Ribbon_.+)$/i.test(s.name));

export function commanderGroups(doc:Scenario) {
  const groups:ConfigGroup[]=[];
  function add(section:string,title:string,defaults:string[]=[]) {
    const s=find(doc,section);
    const names=new Map<string,string>();
    for(const key of [...defaults,...s?.keys.map(k=>k.name)??[]]) {
      if(!names.has(key.toLowerCase()))names.set(key.toLowerCase(),key);
    }
    const keys=[...names.values()];
    if(keys.length)groups.push({section,title,keys,values:Object.fromEntries(keys.map(k=>[k,get(s,k)??""]))});
  }
  const countries=nations(get(find(doc,settings),"CommanderNations"));
  add(settings,"Commander and navies",["CommanderNations","CommanderDefaultNation","CommanderStartingRankLevel","SameNationUnitDiscount",
    ...countries.flatMap(n=>["CommanderNameDefault","CommanderNamePool","NavyName","NavyEmblem"].map(key=>key+n))]);
  add("OfficerRanks","Officer ranks",countries);
  add("TaskForceRibbons","Ribbon order",["RibbonIds"]);
  add("MissionRewards","Mission rewards");
  for(const s of doc.sections)if(/^Ribbon_.+/i.test(s.name))
    add(s.name,get(s,"Name_en")||s.name.slice(7).replaceAll("_"," "));
  return groups;
}

export function editCommander(text:string,action:ConfigAction) {
  const doc=parse(text),{section,values}=action;
  const group=commanderGroups(doc).find(g=>g.section===section);
  if(!group)throw Error("Choose a commander section.");
  const changes=Object.entries(values).map(([key,value])=>{
    if(!group.keys.includes(key)||typeof value!=="string")throw Error("Unknown commander option.");
    if(value) {
      if(key==="CommanderStartingRankLevel"&&(!/^\d+$/.test(value)||Number(value)>2147483647))throw Error("Use a nonnegative whole rank level.");
      if(key==="SameNationUnitDiscount"&&!(Number.isFinite(Number(value))&&Number(value)>=0))throw Error("Use a nonnegative discount.");
      if(key==="StripeColors"&&!/^#[\da-f]{6}(?:[\da-f]{2})?(?:\s*\|\s*#[\da-f]{6}(?:[\da-f]{2})?)*$/i.test(value))throw Error("Separate hex colors with |.");
      if(key==="CommanderNations"&&nations(value).some(n=>!/^[\p{L}\d ._-]+$/u.test(n)))throw Error("Separate nation names with |.");
    }
    return {section,key,value:value||null};
  });
  if(section===settings&&("CommanderDefaultNation" in values||"CommanderNations" in values)) {
    const all={...group.values,...values};
    if(all.CommanderDefaultNation&&!nations(all.CommanderNations).includes(all.CommanderDefaultNation))throw Error("List the default nation in Commander Nations.");
  }
  return editIniSections(text,doc,changes,true);
}
