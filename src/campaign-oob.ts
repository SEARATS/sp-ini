import {parse} from "./ini";
import {editIniSections,find,get,type Scenario,type Change} from "./scenario";

export const oobPools=[
  "SurfacePersistent","SurfaceReusable","SurfaceMajorFlagships","SubmarinesPersistent","AircraftReusable","HelicoptersReusable"
];
export const oobKinds=["Vessel","Submarine","Aircraft","Helicopter"] as const;
export type OobKind=typeof oobKinds[number];
export type OobGroup={section:string;kind:OobKind;side:number;pool?:string;nation?:string};
export type OobRow=OobGroup&{unit:string;value:string};
export type OobChoice=OobGroup&{unit:string;reference:string;count?:number};
export type OobRole="player"|"opfor"|"both"|"none";
export type OobEdit={section:string;unit:string;value:string|null;add?:boolean};

export function oobFiles(doc:Scenario) {
  const force=find(doc,"TaskForceMode");
  return {player:get(force,"TheaterOrbatFile")||get(force,"RosterFile")||"",
    opfor:get(find(doc,"DynamicUnitGeneration"),"Taskforce2RosterFile")||""};
}
export function oobGroup(section:string):OobGroup|undefined {
  const match=/^(Allowed)?(Vessels|Submarines|Aircraft|Helicopters)(?:_Side([12]))?$/i.exec(section);
  if(match&&(match[1]||match[3])) {
    const kind=oobKinds.find(k=>match[2].toLowerCase().startsWith(k.toLowerCase()));
    return {section,side:Number(match[3]||1),kind};
  }
  const pool=oobPools.find(p=>section.toLowerCase().startsWith(p.toLowerCase()+"_"));
  if(pool)return {section,side:2,pool,nation:section.slice(pool.length+1),
    kind:pool.startsWith("Surface")?"Vessel":pool.startsWith("Sub")?"Submarine":pool.startsWith("Air")?"Aircraft":"Helicopter"};
}
export function orderOfBattle(doc:Scenario) {
  const groups:OobGroup[]=[],rows:OobRow[]=[];
  for(const s of doc.sections) {
    const group=oobGroup(s.name);
    if(!group)continue;
    groups.push(group);
    for(const k of s.keys)rows.push({...group,unit:k.name,value:k.value});
  }
  return {groups,rows,player:get(find(doc,"Side1"),"Nations")??"",enemy:get(find(doc,"Side2"),"Nations")??""};
}
export type OrderOfBattle=ReturnType<typeof orderOfBattle>;
export function oobChoices(row:OobRow):OobChoice[] {
  const {unit,section,kind,side,pool,nation,value}=row;
  const base={unit,section,kind,side,pool,nation};
  const air=kind==="Aircraft"||kind==="Helicopter";
  // An aircraft pool may contain Squadron1,4|Squadron2,6. Surface rows carry tags after the first pipe.
  const choices:OobChoice[]=[];
  for(const part of air?value.split("|"):[value.split("|")[0]]) {
    const tokens=part.split(",").map(t=>t.trim());
    for(let i=0;i<tokens.length;i++) {
      const reference=tokens[i];
      if(!reference||/^\d+$/.test(reference))continue;
      const count=air&&/^\d+$/.test(tokens[i+1])?Number(tokens[++i]):undefined;
      choices.push({...base,reference,count});
    }
  }
  return choices;
}

export const standardRosters=["enemy_theater_roster.ini","player_task_force_roster.ini"];
export type OobStyle="enemy"|"taskForce"|"combined";
export function newOob(player:string,enemy:string,eol:string,style:OobStyle="combined") {
  const lines:string[]=[];
  if(!["enemy","taskForce","combined"].includes(style))throw Error("Choose a roster style.");
  if(style!=="taskForce"&&!/^[\w.-]+$/.test(enemy||""))throw Error("Enter an OPFOR nation ID, such as Argentina.");
  if(style==="combined") {
    if(!/^[\w.-]+$/.test(player||""))throw Error("Enter a player nation ID, such as UK.");
    lines.push("[Side1]","Nations="+player,"");
  }
  if(style!=="enemy")lines.push("[AllowedVessels]","","[AllowedSubmarines]","","[LoadoutPrices]","","[AllowedHelicopters]","","[AllowedAircraft]","");
  if(style==="combined") {
    lines.push("[Side2]","Nations="+enemy,"");
    for(const name of ["Vessels","Submarines","Helicopters","Aircraft"])lines.push("["+name+"_Side2]","");
  }
  if(style!=="taskForce")for(const pool of oobPools)lines.push("["+pool+"_"+enemy+"]","");
  return lines.join(eol);
}
export function linkOob(doc:Scenario,file:string,role:OobRole,eol:string) {
  if(!["player","opfor","both","none"].includes(role))throw Error("Choose a roster assignment.");
  const changes:Change[]=[];
  if(role==="player"||role==="both")changes.push({section:"TaskForceMode",key:get(find(doc,"TaskForceMode"),"TheaterOrbatFile")?"TheaterOrbatFile":"RosterFile",value:file});
  if(role==="opfor"||role==="both")changes.push({section:"DynamicUnitGeneration",key:"Taskforce2RosterFile",value:file});
  return editIniSections(doc.lines.join(eol),doc,changes);
}
export function editOob(text:string,edit:OobEdit) {
  const doc=parse(text),{section,unit,value}=edit,group=oobGroup(section);
  if(!group||!/^[-\w.]+$/.test(section)||!/^[-\w.]+$/.test(unit))throw Error("Choose a roster section and unit ID.");
  const exists=get(find(doc,section),unit)!==undefined;
  if(edit.add&&exists)throw Error("This type is already listed. Edit its variants or squadrons instead.");
  if(!edit.add&&!exists)throw Error("The entry has changed. Refresh the roster.");
  if(value!==null) {
    const air=["Aircraft","Helicopter"].includes(group.kind);
    const refs=air?value.split("|"):[value.split("|")[0]];
    if(!refs.every(part=>part.split(",").every(t=>/^[-\w.]+$/.test(t.trim()))))throw Error("Check the unit references.");
    for(const ref of refs) {
      const ids=ref.split(",").map(t=>t.trim());
      if(ids.some((id,i)=>/^\d+$/.test(id)&&(!air||i===0||!Number(id)||/^\d+$/.test(ids[i-1]))))
        throw Error("Use a positive aircraft count after its squadron.");
    }
    if(group.pool&&group.kind==="Vessel") {
      const selected=new Set(oobChoices({...group,unit,value}).map(c=>c.reference.toLowerCase()));
      const conflict=orderOfBattle(doc).rows.find(r=>r.pool&&r.section.toLowerCase()!==section.toLowerCase()&&
        r.unit.toLowerCase()===unit.toLowerCase()&&oobChoices(r).some(c=>selected.has(c.reference.toLowerCase())));
      if(conflict)throw Error("A selected variant is already assigned to ["+conflict.section+"].");
    }
  }
  return editIniSections(text,doc,[{section,key:unit,value}]);
}
