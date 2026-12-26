import {createHash} from "node:crypto";
import {parse} from "./ini";
import {requiredConditions} from "./campaign-effects";
import {graphData} from "./campaign-graph";
import type {VariableFile} from "./campaign-variables";
import {find,get,unitPattern,placement,mapCenter,sides,createItem,editScenario,valid,type Point,type Scenario,type Change} from "./scenario";
import {scenarioLabel,sectionDetail,type UnitInfo} from "./scenario-details";

type Kind="Vessel"|"Submarine";
type Hull={id:string;label:string};
export type ShipPool={name:string;roster:string;kind:Kind;hulls:Hull[]};
type Link={name:string;line:number;condition:string;loss?:boolean};
export type CampaignUnit={
  section:string;side:string;kind:Kind|"Aircraft"|"Helicopter";index?:number;name:string;hull:Hull;line:number;start:number;
  managed?:"Deployment anchor"|"Campaign fleet"|"Replacement slot";
  flight?:{details:ReturnType<typeof sectionDetail>;base?:string;home?:string;loadout?:string};
  dynamic:boolean;roster:string;allowed:string[];links:Link[];position?:Point;spawnConflict?:boolean;
};
export type ShipMission={
  id:number;file:string;ships:CampaignUnit[];aircraft:CampaignUnit[];targets:Record<string,string>;importSides:Record<Kind,string[]>;center?:Point;
  stamp:string;partial:boolean;
};
export type Fleet={missions:ShipMission[];pools:ShipPool[]};
export type ShipChange={
  from:number;section:string;to?:number;side?:string;point?:Point;
  mode:"fixed"|"dynamic"|"keep";hull?:string;roster?:string;allowed?:string[];
  loss?:string;createLoss?:boolean;recordLoss?:boolean;
};
export type PersistShip={
  mode:"persist";from:number;section:string;loss:string;createLoss:boolean;pin:boolean;
  later:{id:number;section:string}[];
};
export type ShipAction=ShipChange|PersistShip;
const split=(s:string,sep=",")=>(s??"").split(sep).map(v=>v.trim()).filter(Boolean);
const yes=(s:string)=>/^true$/i.test(s);
const kindOf=(k:string):Kind=>/^submarine$/i.test(k)?"Submarine":"Vessel";
export const shipStamp=(d:Scenario)=>createHash("sha256").update(d.lines.join("\n")).digest("hex");

// A player ship in the mission file can be a deployment template. The game
// removes all non-ignored surface slots with deployment options, but only
// Vessel1 and placeholders in a plain Generated mission.
function deployment(campaign:Scenario,id:number,doc:Scenario) {
  const entry=find(campaign,"Mission"+id),mission=find(doc,"Mission");
  const enabled=yes(get(find(campaign,"TaskForceMode"),"Enabled"))&&
    !/^false$/i.test(get(entry,"TaskForceModeIncludesTaskForce"));
  const mode=get(entry,"TaskForceModeMissionGenerationType")||"Authored";
  const all=enabled&&yes(get(entry,"TaskForceModeDeploymentOptions"));
  const generated=all||enabled&&/^generated$/i.test(mode);
  const replaced=enabled&&!all&&/^replaced$/i.test(mode);
  const player=(get(mission,"PlayerTaskforce")||"Taskforce1").toLowerCase();
  const anchors=new Set(entry.keys.filter(k=>/^TaskForceModeDeploymentZone\d+_SpawnAnchor$/i.test(k.name))
    .map(k=>k.value.toLowerCase()));
  const anchor=doc.sections.find(s=>s.name.toLowerCase().startsWith(player+"vessel")&&yes(get(s,"TaskForceModeAnchor")));
  if(generated)anchors.add(anchor?.name.toLowerCase()??player+"vessel1");
  function control(s:Scenario["sections"][number],side:string,kind:string):CampaignUnit["managed"] {
    if(side.toLowerCase()!==player||(!generated&&!replaced))return;
    const key=s.name.toLowerCase();
    if(/^submarine$/i.test(kind))return key===player+"submarine1"?"Deployment anchor":"Campaign fleet";
    if(replaced)return Number(get(s,"TaskForceModeReplacedUnitIndex"))>0?"Replacement slot":undefined;
    if(yes(get(s,"TaskForceModeIgnoreUnit")))return;
    if(all||key===player+"vessel1"||yes(get(s,"TaskForceModePlaceholderUnit")))
      return anchors.has(key)?"Deployment anchor":"Campaign fleet";
  }
  // Never offer an import that will be discarded when the mission is built.
  const available=sides(doc),other=available.filter(side=>side.toLowerCase()!==player);
  const importSides={Vessel:all||generated&&!Number(get(mission,"NumberOf"+player+"Vessels"))?other:available,
    Submarine:generated||replaced?other:available};
  return {control,importSides};
}

// Keep the authored identity separate from the candidates for a dynamic slot.
// A variable attached to a slot says nothing about which hull the game drew.
export function campaignShips(campaign:Scenario,docs:Map<string,Scenario>,files:VariableFile[],units:UnitInfo[]=[]):Fleet {
  const names=new Map(units.map(u=>[u.name.toLowerCase(),u]));
  const hull=(type:string,variant:string):Hull=>{
    const info=names.get(type.toLowerCase()),id=[type,variant].filter(Boolean).join(",");
    const name=info?.variants?.[variant?.toLowerCase()];
    return {id,label:name||[info?.title||type,variant].filter(Boolean).join(" · ")};
  };
  const pools:ShipPool[]=[],missions:ShipMission[]=[];
  for(const key of find(campaign,"DynamicUnitGeneration")?.keys??[]) {
    const roster=/^(.+)RosterFile$/i.exec(key.name)?.[1],file=docs.get(key.value);
    if(!roster||!file)continue;
    for(const group of file.sections) {
      if(!/^(Surface(MajorFlagships|Persistent|Reusable)|SubmarinesPersistent)/i.test(group.name))continue;
      const hulls=group.keys.flatMap(k=>split(k.value).map(v=>hull(k.name,v)));
      if(hulls.length)pools.push({roster,name:group.name,kind:/^sub/i.test(group.name)?"Submarine":"Vessel",hulls});
    }
  }
  // Some missions count submarines as Vessels. Preserve their section type
  // when importing, but offer submarine pools for the actual hull.
  const subs=new Set(pools.filter(p=>p.kind==="Submarine").flatMap(p=>p.hulls.map(h=>h.id.split(",")[0].toLowerCase())));
  const uses=new Map(files.map(f=>[f.file,f.uses]));
  for(const {id,type,file} of graphData(campaign).entries) {
    const doc=docs.get(file);
    if(type!=="Mission"||!doc||!find(doc,"Mission"))continue;
    const {control,importSides}=deployment(campaign,id,doc);
    const center=mapCenter(doc),ships:CampaignUnit[]=[],aircraft:CampaignUnit[]=[],targets:Record<string,string>=Object.create(null);
    const bySection=new Map<string,CampaignUnit>(),sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
    for(const s of doc.sections) {
      const match=unitPattern.exec(s.name);
      if(!match)continue;
      const [,side,kind]=match,isShip=/^(vessel|submarine)$/i.test(kind);
      const air=/^(aircraft|helicopter)$/i.test(kind);
      const type=get(s,"Type")||"",name=scenarioLabel(doc,s,names.get(type.toLowerCase()));
      targets[s.name]=name;
      if(!isShip&&!air)continue;
      const or=get(s,"SpawnByVariableOR");
      const variant=air&&get(s,"SquadronReference")||get(s,"VariantReference");
      const ship:CampaignUnit={spawnConflict:or!==undefined&&(get(s,"SpawnByVariableAND")!==undefined||or.includes("|")),
        section:s.name,line:s.line,start:s.start,side,name,
        kind:air?(/^helicopter$/i.test(kind)?"Helicopter":"Aircraft"):subs.has(type.toLowerCase())?"Submarine":kindOf(kind),
        managed:isShip?control(s,side,kind):undefined,
        flight:air?{details:sectionDetail(doc,s,names.get(type.toLowerCase())),base:get(s,"CampaignAirbase"),
          home:get(s,"HomeBase"),loadout:get(s,"LoadoutVariant")}:undefined,
        hull:hull(type,variant),position:placement(s,center)?.point,
        dynamic:yes(get(s,"DynamicGenerationSlot")),roster:get(s,"DynamicGenerationRoster")?.replace(/^tf2$/i,"Taskforce2")||"Catalog",
        allowed:split(get(s,"DynamicGenerationAllowedTypes"),"|"),links:[]};
      (air?aircraft:ships).push(ship);bySection.set(s.name.toLowerCase(),ship);
    }
    for(const use of uses.get(file)??[]) {
      const key=use.section.toLowerCase(),s=sections.get(key);
      if(!s)continue;
      if(use.role==="Read"&&/^spawn /i.test(use.reason)) {
        bySection.get(key)?.links.push({name:use.name,line:use.line,condition:use.reason});
      }
      if(use.role!=="Write"||!/^trigger\d+$/.test(key))continue;
      const required=requiredConditions(s);
      const refs=new Map<CampaignUnit,string>();
      // An optional or negated destruction test can mean the ship survived.
      // Only offer to carry forward an unambiguous single-ship loss.
      const destroyed=required.filter(p=>/^unitdestroyed$/i.test(get(s,p+"Type")));
      const loss=destroyed.length===1&&yes(use.value)&&required.every(p=>p===destroyed[0]||
        /^variablecheck$/i.test(get(s,p+"Type"))&&get(s,p+"Variable")===use.name&&/^isfalse$/i.test(get(s,p+"CheckType")));
      for(const k of s.keys) {
        const prefix=/^(Condition_.+_)Units$/i.exec(k.name)?.[1];
        if(!prefix)continue;
        for(const ref of split(k.value)) {
          const ship=bySection.get(ref.toLowerCase());
          if(ship)refs.set(ship,required.includes(prefix.toLowerCase())?get(s,prefix+"Type"):"Condition");
        }
      }
      for(const [ship,condition] of refs) {
        ship.links.push({name:use.name,line:use.line,condition,
          loss:!ship.managed&&loss&&get(s,destroyed[0]+"Units")?.toLowerCase()===ship.section.toLowerCase()});
      }
    }
    missions.push({id,file,ships,aircraft,targets,importSides,center,stamp:shipStamp(doc),partial:!!doc.modifiers.length});
  }
  return {missions,pools};
}

export function selectShip(fleet:Fleet,action:{from:number;section:string;to?:number}) {
  const source=fleet.missions.find(m=>m.id===action.from);
  const ship=source?.ships.find(s=>s.section===action.section);
  const target=fleet.missions.find(m=>m.id===(action.to??action.from));
  if(!ship||!target)throw Error("The ship or mission is unavailable.");
  if(ship.managed)throw Error("The campaign manages this deployment slot. Select an authored ship instead.");
  if(action.to!==undefined&&(action.to<=source.id||source.file===target.file))throw Error("Choose a later, different mission.");
  if(source.partial||target.partial)throw Error("Edit missions with INI directives in source.");
  return {source,target,ship};
}

const rosterKey=(s:string)=>s.toLowerCase().replace(/^tf2$/,"taskforce2");
export function slotPools(fleet:Fleet,ship:CampaignUnit,roster:string) {
  return fleet.pools.filter(p=>p.kind===ship.kind&&rosterKey(p.roster)===rosterKey(roster));
}

function validateFlag(loss:string) {
  if(!loss)throw Error("Enter a loss variable.");
  if(!/^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(loss))throw Error("Invalid loss variable.");
}
function ensureDefault(loss:string,doc:Scenario,changes:Change[]) {
  const existing=get(find(doc,"CampaignVariables"),loss);
  if(existing===undefined)changes.push({section:"CampaignVariables",key:loss,value:"False"});
  else if(!/^false$/i.test(existing))throw Error("This flag already has a different default.");
}
function recordLoss(loss:string,doc:Scenario,changes:Change[],unit:string,name:string) {
  const trigger=createItem(doc,"Trigger","",loss,{lat:0,lon:0});
  changes.push(...trigger.changes.filter(c=>c.section==="Mission"));
  const fields={Name:name+" lost",Condition_Destroyed_Type:"UnitDestroyed",Condition_Destroyed_Units:unit,
    Condition_Unrecorded_Type:"VariableCheck",Condition_Unrecorded_CheckType:"IsFalse",Condition_Unrecorded_Variable:loss,
    ConditionsCompleted:"<Destroyed> AND <Unrecorded>",Action_VariableSet:loss+",True"};
  for(const [key,value] of Object.entries(fields))changes.push({section:trigger.section,key,value});
}

const slotKeys=["DynamicGenerationRoster","DynamicGenerationAllowedTypes","DynamicGenerationFallbackTypes","DynamicGenerationPriority"];
function pinShip(changes:Change[],section:string) {
  changes.push({section,key:"DynamicGenerationSlot",value:"False"});
  for(const key of slotKeys)changes.push({section,key,value:null});
}

// Sea Power reads AND first and ignores OR when both exist. A single OR term
// can safely become an AND term, but a disjunction cannot be nested.
function gateSpawn(doc:Scenario,ship:CampaignUnit,loss:string,changes:Change[]) {
  const section=ship.section,s=find(doc,section);
  const and=get(s,"SpawnByVariableAND"),or=get(s,"SpawnByVariableOR");
  if(or!==undefined&&(and!==undefined||or.includes("|")))throw Error("Review the existing OR spawn rule for "+section+" in source first.");
  const prior=and??or;
  const terms=prior?.split("|")??[];
  if(terms.some(t=>!t.trim()))throw Error("Review the empty spawn condition on "+section+".");
  const existing=terms.map(t=>t.split(",")).filter(([key])=>key.toLowerCase()===loss.toLowerCase());
  if(existing.length) {
    if(existing.every(([name,op])=>name===loss&&/^isfalse$/i.test(op)))return;
    throw Error(section+" already has a conflicting condition for "+loss+".");
  }
  const key=or!==undefined?"SpawnByVariableOR":"SpawnByVariableAND";
  changes.push({section,key,value:[...terms,loss+",IsFalse"].join("|"),rename:or!==undefined?"SpawnByVariableAND":undefined});
}

export function persistenceTargets(fleet:Fleet,action:PersistShip) {
  const {from,section}=action;
  const {source,ship}=selectShip(fleet,{from,section});
  const targets=[{mission:source,ship}];
  const seen=new Set([source.file]);
  for(const {id,section} of action.later) {
    const {source:mission,ship:next}=selectShip(fleet,{from:id,section});
    if(id<=from||seen.has(mission.file)||ship.kind!==next.kind)throw Error("Choose one matching ship per later mission file.");
    seen.add(mission.file);
    targets.push({mission,ship:next});
  }
  return targets;
}

export function persistenceEdits(fleet:Fleet,action:PersistShip,texts:Map<string,string>) {
  const {loss}=action,targets=persistenceTargets(fleet,action);
  validateFlag(loss);
  if(!action.createLoss&&!targets[0].ship.links.some(l=>l.loss&&l.name===loss))throw Error("That loss trigger no longer exists.");
  const result=new Map<string,string>();
  for(const {mission,ship} of targets) {
    const text=texts.get(mission.file),doc=text!==undefined&&parse(text);
    if(!doc||shipStamp(doc)!==mission.stamp)throw Error("Mission #"+mission.id+" changed. Reopen the ship to review it.");
    if(doc.sections.filter(s=>s.name.toLowerCase()===ship.section.toLowerCase()).length!==1)
      throw Error("Resolve duplicate ship sections in mission #"+mission.id+" first.");
    const changes:Change[]=[];
    if(action.createLoss&&get(find(doc,"CampaignVariables"),loss)!==undefined)throw Error("Choose a new loss variable.");
    ensureDefault(loss,doc,changes);
    if(ship.dynamic&&action.pin)pinShip(changes,ship.section);
    if(mission.id!==action.from)gateSpawn(doc,ship,loss,changes);
    if(!ship.links.some(l=>l.loss&&l.name===loss))recordLoss(loss,doc,changes,ship.section,ship.name);
    if(changes.length)result.set(mission.file,editScenario(text,changes));
  }
  return result;
}

// Recompute all INI edits from the current documents. The webview supplies
// identifiers and choices, never paths, section bodies or arbitrary INI keys.
export function shipEdits(fleet:Fleet,action:ShipChange,fromText:string,toText=fromText) {
  const {source,target,ship}=selectShip(fleet,action);
  const from=parse(fromText),to=source===target?from:parse(toText);
  if(source.stamp!==shipStamp(from)||target.stamp!==shipStamp(to))throw Error("Mission changed. Reopen the ship to review the updated data.");
  const original=find(from,ship.section),importing=target!==source,side=action.side??ship.side;
  if(!original||from.sections.filter(s=>s.name.toLowerCase()===ship.section.toLowerCase()).length!==1)
    throw Error("Resolve duplicate ship sections in the source first.");
  const keep=action.mode==="keep"&&ship.dynamic,dynamic=action.mode==="dynamic";
  if(!keep&&!dynamic&&action.mode!=="fixed")throw Error("Choose a ship assignment.");
  const roster=action.roster??ship.roster;
  const candidates=slotPools(fleet,ship,roster).flatMap(p=>p.hulls.map(h=>h.id));
  const allowed=[...new Set(action.allowed??[])];
  if(dynamic&&(!allowed.length||!candidates.length||allowed.some(id=>!candidates.includes(id))))
    throw Error("Select eligible hulls from the campaign roster.");
  const hull=dynamic||keep?ship.hull.id:(action.hull??ship.hull.id);
  if(!hull||hull!==ship.hull.id&&!candidates.includes(hull))throw Error("Choose a known hull.");
  const [type,variant]=hull.split(",");
  const src:Change[]=[],dst:Change[]=[];
  let section=ship.section;
  function put(key:string,value:string|null) {dst.push({section,key,value});}
  if(importing) {
    const kind=kindOf(unitPattern.exec(ship.section)[2]);
    if(!target.importSides[kind].includes(side))throw Error("Choose a side that accepts authored ships in this mission.");
    if(!action.point||!Number.isFinite(action.point.lat)||!Number.isFinite(action.point.lon)||!valid(action.point))
      throw Error("Choose a destination side and valid latitude and longitude.");
    const added=createItem(to,kind,side,type,action.point);
    section=added.section;
    for(const c of added.changes) {
      if(c.section===section&&c.key==="VariantReference"&&!variant)continue;
      if(c.section===section&&c.key==="VariantReference")c.value=variant;
      if(["CrewSkill","Telegraph","Heading"].includes(c.key))c.value=get(original,c.key)??c.value;
      dst.push(c);
    }
    if(hull===ship.hull.id) {
      for(const key of ["LoadoutVariant","Nation","Morale","WeaponStatus","RadarsActive","UnlimitedFuel"]) {
        const value=get(original,key);
        if(value)put(key,value);
      }
      for(const lang of from.sections.filter(s=>/^language_\w+$/i.test(s.name)))for(const suffix of ["NameOverride","ShortNameOverride"]) {
        const name=get(lang,ship.section+suffix);
        if(name)dst.push({section:lang.name,key:section+suffix,value:name});
      }
    }
  } else if(!dynamic&&hull!==ship.hull.id) {
    put("Type",type);put("VariantReference",variant??null);
    for(const lang of from.sections.filter(s=>/^language_\w+$/i.test(s.name)))for(const suffix of ["NameOverride","ShortNameOverride"]) {
      if(get(lang,section+suffix))dst.push({section:lang.name,key:section+suffix,value:null});
    }
  }
  const same=keep||dynamic&&ship.dynamic&&rosterKey(roster)===rosterKey(ship.roster)&&
    allowed.length===ship.allowed.length&&ship.allowed.every(id=>allowed.includes(id));
  if(same) {
    if(importing)for(const key of ["DynamicGenerationSlot",...slotKeys]) {
      const value=get(original,key);
      if(value)put(key,value);
    }
  } else if(dynamic) {
    put("DynamicGenerationSlot","True");put("DynamicGenerationRoster",roster);
    put("DynamicGenerationAllowedTypes",allowed.join("|"));
    // A previous pool's fallbacks could otherwise bypass the new selection.
    if(!importing)put("DynamicGenerationFallbackTypes",null);
    else if(ship.dynamic&&get(original,"DynamicGenerationPriority"))put("DynamicGenerationPriority",get(original,"DynamicGenerationPriority"));
  } else if(!importing&&ship.dynamic) {
    pinShip(dst,section);
  }
  const loss=action.loss;
  if(!loss&&(action.createLoss||action.recordLoss))throw Error("Enter a loss variable.");
  if(loss&&importing) {
    validateFlag(loss);
    if(action.createLoss) {
      if(get(find(from,"CampaignVariables"),loss)!==undefined||get(find(to,"CampaignVariables"),loss)!==undefined)
        throw Error("Choose a new loss variable.");
      ensureDefault(loss,from,src);
      recordLoss(loss,from,src,ship.section,ship.name);
    } else if(!ship.links.some(l=>l.loss&&l.name===loss))throw Error("That loss trigger no longer exists.");
    ensureDefault(loss,to,dst);
    put("SpawnByVariableAND",loss+",IsFalse");
    if(action.recordLoss)recordLoss(loss,to,dst,section,hull===ship.hull.id?ship.name:section);
  }
  return {section,source:src.length?editScenario(fromText,src):undefined,target:editScenario(toText,dst)};
}
