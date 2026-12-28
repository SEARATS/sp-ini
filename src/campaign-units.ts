import {enemyShip,enemyPoolOptions,rosterHull,fixedChoices,flightLoadouts,rosterKey,slotPools} from "./campaign-unit-options";
import {createHash} from "node:crypto";
import {parse} from "./ini";
import {requiredConditions} from "./campaign-effects";
import {graphData} from "./campaign-graph";
import {oobGroup,oobChoices,oobFiles,orderOfBattle,type OobChoice} from "./campaign-oob";
import type {VariableFile} from "./campaign-variables";
import {percentages,unitChoices} from "./scenario-choices";
import {scenarioUnit,find,get,unitPattern,placement,mapCenter,sides,createItem,editScenario,editIniSections,valid,geo,type Position,type Point,type Scenario,type Change} from "./scenario";
import {scenarioLabel,sectionDetail,type UnitInfo} from "./scenario-details";

type Kind="Vessel"|"Submarine"|"Aircraft"|"Helicopter"|"LandUnit";
export type UnitTab="ships"|"aircraft"|"ground";
type EnemyRoster={file:string;stamp:string;sections:string[];nations:string[];problem?:string};
type Hull={id:string;label:string;count?:number};
export type UnitPool={name:string;roster:string;kind:Kind;hulls:Hull[]};
type Link={name:string;line:number;condition:string;loss?:boolean};
export type CampaignUnit={
  alternatives?:string[];section:string;side:string;kind:Kind;sectionKind:Kind;index?:number;name:string;hull:Hull;line:number;start:number;
  role:"Player"|"OPFOR"|"Friendly"|"Neutral"|"Other";nation?:string;
  theater?:{pool:string;persistent:boolean};formation?:string;zone?:string;
  managed?:"Deployment anchor"|"Campaign fleet"|"Replacement slot";
  flight?:{details:ReturnType<typeof sectionDetail>;base?:string;home?:string;loadout?:string};
  dynamic:boolean;roster:string;allowed:string[];links:Link[];position?:Position;spawnConflict?:boolean;
};
export type UnitMission={
  id:number;file:string;ships:CampaignUnit[];aircraft:CampaignUnit[];ground:CampaignUnit[];targets:Record<string,string>;importSides:Record<Kind,string[]>;center?:Point;
  stamp:string;partial:boolean;
};
export type Fleet={taskForceMode:boolean;playerRoster?:OobChoice[];enemyRoster?:EnemyRoster;missions:UnitMission[];pools:UnitPool[];loadouts:Record<string,string[]>};
export type UnitChange={
  from:number;section:string;to?:number;side?:string;point?:Point;
  mode:"fixed"|"dynamic"|"keep";hull?:string;altitude?:number;loadout?:string;roster?:string;allowed?:string[];
  loss?:string;createLoss?:boolean;recordLoss?:boolean;
};
export type PersistUnit={
  mode:"persist";from:number;section:string;loss:string;createLoss:boolean;pin:boolean;
  later:{id:number;section:string}[];
};
export type RosterAction={mode:"roster";from:number;section:string;pool:string};
export type UnitAction=UnitChange|PersistUnit|RosterAction;
const split=(s:string,sep=",")=>(s??"").split(sep).map(v=>v.trim()).filter(Boolean);
const yes=(s:string)=>/^true$/i.test(s);
const kinds:Kind[]=["Vessel","Submarine","Aircraft","Helicopter","LandUnit"];
export const unitStamp=(d:Scenario)=>createHash("sha256").update(d.lines.join("\n")).digest("hex");

// A player ship in the mission file can be a deployment template. The game
// removes all non-ignored surface slots with deployment options, but only
// Vessel1 and placeholders in a plain Generated mission.
function deployment(campaign:Scenario,id:number,doc:Scenario,taskForceMode:boolean) {
  const entry=find(campaign,"Mission"+id),mission=find(doc,"Mission");
  const enabled=taskForceMode&&!/^false$/i.test(get(entry,"TaskForceModeIncludesTaskForce"));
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
    Submarine:generated||replaced?other:available,Aircraft:available,Helicopter:available};
  const enemy=(get(mission,"EnemyTaskforce")||"Taskforce2").toLowerCase();
  const neutral=(get(mission,"NeutralTaskforce")||"Neutral").toLowerCase();
  const relations=find(doc,"Relations");
  function role(side:string):CampaignUnit["role"] {
    if(side===player)return "Player";
    if(side===enemy)return "OPFOR";
    if(side===neutral)return "Neutral";
    const relation=get(relations,player+","+side)||get(relations,side+","+player);
    return /^friendly$/i.test(relation)?"Friendly":/^neutral$/i.test(relation)?"Neutral":"Other";
  }
  return {control,role,importSides:{...importSides,LandUnit:available}};
}

// Keep the authored identity separate from the candidates for a dynamic slot.
// A variable attached to a slot says nothing about which hull the game drew.
export function campaignUnits(campaign:Scenario,docs:Map<string,Scenario>,files:VariableFile[],units:UnitInfo[]=[]):Fleet {
  const names=new Map(units.map(u=>[u.name.toLowerCase(),u]));
  const hull=(type:string,variant:string):Hull=>{
    const info=names.get(type.toLowerCase()),id=[type,variant].filter(Boolean).join(",");
    const name=info?.variants?.[variant?.toLowerCase()];
    return {id,label:name||[info?.title||type,variant].filter(Boolean).join(" · ")};
  };
  const pools:UnitPool[]=[],missions:UnitMission[]=[];
  const {entries,settings}=graphData(campaign),taskForceMode=settings.switches.Enabled;
  const rosterFiles=find(campaign,"DynamicUnitGeneration")?.keys??[];
  const enemyFiles=rosterFiles.filter(k=>/^taskforce2rosterfile$/i.test(k.name));
  const path=enemyFiles[0]?.value,rosterDoc=docs.get(path);
  const nationalities=new Set<string>();
  const enemyRoster:EnemyRoster=path&&{
    file:path,stamp:rosterDoc&&unitStamp(rosterDoc),sections:[],nations:[],
    problem:enemyFiles.length>1?"Resolve duplicate Taskforce2RosterFile entries.":
      !rosterDoc?"Cannot read "+path+".":rosterDoc.modifiers.length?"Edit rosters with INI directives in source.":undefined
  };
  const tracked=new Map<string,CampaignUnit["theater"]>();
  for(const key of rosterFiles) {
    const roster=/^(.+)RosterFile$/i.exec(key.name)?.[1],file=docs.get(key.value);
    if(!roster||!file)continue;
    for(const group of file.sections) {
      const pool=oobGroup(group.name);
      if(!pool?.pool)continue;
      const {kind,pool:family}=pool;
      const hulls=group.keys.flatMap(k=>oobChoices({...pool,unit:k.name,value:k.value}).map(choice=>{
        const unit=hull(k.name,choice.reference);
        if(kind==="Aircraft"||kind==="Helicopter")unit.count=choice.count||1;
        return unit;
      }));
      if(key===enemyFiles[0]) {
        const nation=group.name.slice(group.name.lastIndexOf("_")+1);
        if(nation)nationalities.add(nation);
        if(kind==="Vessel"||kind==="Submarine") {
          const persistent=!/^SurfaceReusable/i.test(family);
          if(persistent&&!/MajorFlagships/i.test(family))enemyRoster.sections.push(group.name);
          for(const h of hulls) {
            const id=h.id.toLowerCase();
            if(!tracked.get(id)?.persistent)tracked.set(id,{pool:group.name,persistent});
          }
        }
      }
      if(hulls.length)pools.push({roster,name:group.name,kind,hulls});
    }
  }
  const nationFor=(side:string)=>get(find(campaign,"CampaignAirbases"),side.replace(/^taskforce/i,"Side")+"Nation");
  if(enemyRoster) {
    for(const nation of split(nationFor("Taskforce2")))nationalities.add(nation);
    enemyRoster.nations=[...nationalities];
  }
  // Some missions count submarines as Vessels. Preserve their section type
  // when importing, but offer submarine pools for the actual hull.
  const subs=new Set(pools.filter(p=>p.kind==="Submarine").flatMap(p=>p.hulls.map(h=>h.id.split(",")[0].toLowerCase())));
  const uses=new Map(files.map(f=>[f.file,f.uses]));
  for(const {id,type,file} of entries) {
    const doc=docs.get(file);
    if(type!=="Mission"||!doc||!find(doc,"Mission"))continue;
    const {control,role,importSides}=deployment(campaign,id,doc,taskForceMode);
    const center=mapCenter(doc),ships:CampaignUnit[]=[],aircraft:CampaignUnit[]=[],ground:CampaignUnit[]=[],targets:Record<string,string>=Object.create(null);
    const bySection=new Map<string,CampaignUnit>(),sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
    for(const s of doc.sections) {
      const match=unitPattern.exec(s.name);
      if(!match)continue;
      const [,side,kind]=match,sectionKind=kinds.find(k=>k.toLowerCase()===kind.toLowerCase());
      const air=sectionKind==="Aircraft"||sectionKind==="Helicopter";
      const raw=get(s,"Type")||"",choice=scenarioUnit(s),type=choice?.shotUnit||raw;
      const name=scenarioLabel(doc,s,names.get(type.toLowerCase()));
      targets[s.name]=name;
      if(!sectionKind)continue;
      const or=get(s,"SpawnByVariableOR");
      const variant=choice?.appearance;
      const unit:CampaignUnit={spawnConflict:or!==undefined&&(get(s,"SpawnByVariableAND")!==undefined||or.includes("|")),
        section:s.name,line:s.line,start:s.start,side,name,role:role(side.toLowerCase()),nation:nationFor(side),
        sectionKind,kind:sectionKind==="Vessel"&&subs.has(type.toLowerCase())?"Submarine":sectionKind,
        managed:air||sectionKind==="LandUnit"?undefined:control(s,side,kind),
        flight:air?{details:sectionDetail(doc,s,names.get(type.toLowerCase())),base:get(s,"CampaignAirbase"),
          home:get(s,"HomeBase"),loadout:choice?.loadout}:undefined,
        hull:hull(type,variant),position:placement(s,center)?.point,
        dynamic:yes(get(s,"DynamicGenerationSlot")),roster:get(s,"DynamicGenerationRoster")?.replace(/^tf2$/i,"Taskforce2")||"Catalog",
        allowed:split(get(s,"DynamicGenerationAllowedTypes"),"|"),links:[]};
      if(/[,|]/.test(raw)){
        try{
          const choices=unitChoices(raw),odds=percentages(choices);
          if(choices.length>1||choices.some(c=>c.variants))unit.alternatives=choices.map((c,i)=>
            odds[i]+"% · "+hull(c.type,c.variants||variant).label+(c.loadout&&c.loadout!=="Default"?" · "+c.loadout:""));
        }catch(e){unit.alternatives=[e.message];}
      }
      if(!unit.alternatives&&enemyShip(unit)&&!unit.dynamic&&/^taskforce2$/i.test(side))
        unit.theater=tracked.get(rosterHull(unit).toLowerCase());
      if(unit.dynamic) {
        const points=Number(get(s,"DynamicGenerationPointBudget")),min=get(s,"DynamicGenerationMinUnits"),max=get(s,"DynamicGenerationMaxUnits");
        unit.formation=points>0?points+" point budget":min||max?(min??"1")+"–"+(max??min)+" units":get(s,"DynamicGenerationFormation");
        unit.zone=get(s,"DynamicGenerationSpawnZone");
      }
      (air?aircraft:sectionKind==="LandUnit"?ground:ships).push(unit);bySection.set(s.name.toLowerCase(),unit);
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
      // An optional or negated destruction test can mean the unit survived.
      // Only offer to carry forward an unambiguous single-unit loss.
      const destroyed=required.filter(p=>/^unitdestroyed$/i.test(get(s,p+"Type")));
      const loss=destroyed.length===1&&yes(use.value)&&required.every(p=>p===destroyed[0]||
        /^variablecheck$/i.test(get(s,p+"Type"))&&get(s,p+"Variable")===use.name&&/^isfalse$/i.test(get(s,p+"CheckType")));
      for(const k of s.keys) {
        const prefix=/^(Condition_.+_)Units$/i.exec(k.name)?.[1];
        if(!prefix)continue;
        for(const ref of split(k.value)) {
          const unit=bySection.get(ref.toLowerCase());
          if(unit)refs.set(unit,required.includes(prefix.toLowerCase())?get(s,prefix+"Type"):"Condition");
        }
      }
      for(const [unit,condition] of refs) {
        unit.links.push({name:use.name,line:use.line,condition,
          loss:!unit.managed&&loss&&get(s,destroyed[0]+"Units")?.toLowerCase()===unit.section.toLowerCase()});
      }
    }
    missions.push({id,file,ships,aircraft,ground,targets,importSides,center,stamp:unitStamp(doc),partial:!!doc.modifiers.length});
  }
  const loadouts=Object.fromEntries(units.filter(u=>u.loadouts?.length&&u.kinds.some(k=>/^(aircraft|helicopter)$/i.test(k)))
    .map(u=>[u.name.toLowerCase(),u.loadouts]));
  const roster=docs.get(oobFiles(campaign).player);
  const playerRoster=roster&&orderOfBattle(roster).rows.filter(r=>r.side===1).flatMap(oobChoices);
  return {missions,pools,loadouts,enemyRoster,taskForceMode,playerRoster};
}

export function selectUnit(fleet:Fleet,action:{from:number;section:string;to?:number}) {
  const source=fleet.missions.find(m=>m.id===action.from);
  const unit=source&&[...source.ships,...source.aircraft,...source.ground].find(s=>s.section===action.section);
  const target=fleet.missions.find(m=>m.id===(action.to??action.from));
  if(!unit||!target)throw Error("The unit or mission is unavailable.");
  if(unit.alternatives)throw Error("Edit the unit choices in the scenario before assigning a fixed hull.");
  if(unit.managed)throw Error("The campaign manages this deployment slot. Select an authored unit instead.");
  if(action.to!==undefined&&(action.to<=source.id||source.file===target.file))throw Error("Choose a later, different mission.");
  if(source.partial||target.partial)throw Error("Edit missions with INI directives in source.");
  return {source,target,unit};
}

// A theater loss follows type + variant across all missions, irrespective of
// display names. Only the roster is edited. Never leave the same variant in
// a reusable pool where the generator could draw it again.
export function rosterEdit(fleet:Fleet,action:RosterAction,missionText:string,text:string) {
  const {unit,source}=selectUnit(fleet,action),roster=fleet.enemyRoster;
  if(!enemyPoolOptions(fleet,unit).includes(action.pool))throw Error("Choose an eligible persistent OPFOR pool.");
  const doc=parse(text);
  if(unitStamp(doc)!==roster.stamp||unitStamp(parse(missionText))!==source.stamp)
    throw Error("The roster or mission changed. Reopen the ship to review it.");
  const [type,variant]=rosterHull(unit).split(",");
  if(!type||!variant||/[|,]/.test(type+variant)||unit.hull.id.split(",").length>2)
    throw Error("Check the ship type and variant in the mission.");
  const changes:Change[]=[];
  let tags="";
  function entry(section:string) {
    const matches=doc.sections.filter(s=>s.name.toLowerCase()===section.toLowerCase());
    const keys=matches[0]?.keys.filter(k=>k.name.toLowerCase()===type.toLowerCase())??[];
    if(matches.length>1||keys.length>1)throw Error("Resolve duplicates in ["+section+"] first.");
    const [list,...suffix]=(keys[0]?.value??"").split("|");
    return {key:keys[0]?.name??type,variants:split(list),tags:suffix.length?"|"+suffix.join("|"):""};
  }
  for(const {name} of doc.sections.filter(s=>/^SurfaceReusable.*_/i.test(s.name))) {
    const row=entry(name),remaining=row.variants.filter(v=>v.toLowerCase()!==variant.toLowerCase());
    if(remaining.length===row.variants.length)continue;
    if(changes.length)throw Error("This variant is listed in multiple reusable pools. Resolve it in source.");
    tags=row.tags;
    changes.push({section:name,key:row.key,value:remaining.length?remaining.join(",")+tags:null});
  }
  const dest=entry(action.pool);
  if(dest.variants.length&&tags&&tags!==dest.tags)throw Error("The pools use different tags for this type. Review them in source.");
  changes.push({section:action.pool,key:dest.key,value:[...dest.variants,variant].join(",")+(dest.tags||tags)});
  return editIniSections(text,doc,changes);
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

const formationKeys=["DynamicGenerationFormation","DynamicGenerationMinUnits","DynamicGenerationMaxUnits","DynamicGenerationPointBudget"];
const slotKeys=[...formationKeys,"DynamicGenerationSpawnZone","DynamicGenerationRoster","DynamicGenerationAllowedTypes","DynamicGenerationFallbackTypes","DynamicGenerationPriority"];
function pinUnit(changes:Change[],section:string) {
  changes.push({section,key:"DynamicGenerationSlot",value:"False"});
  for(const key of slotKeys)changes.push({section,key,value:null});
}

// Sea Power reads AND first and ignores OR when both exist. A single OR term
// can safely become an AND term, but a disjunction cannot be nested.
function gateSpawn(doc:Scenario,unit:CampaignUnit,loss:string,changes:Change[]) {
  const section=unit.section,s=find(doc,section);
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

export function persistenceTargets(fleet:Fleet,action:PersistUnit) {
  const {from,section}=action;
  const {source,unit}=selectUnit(fleet,{from,section});
  if(enemyShip(unit))throw Error("Use the OPFOR roster for ship persistence.");
  const targets=[{mission:source,unit}];
  const seen=new Set([source.file]);
  for(const {id,section} of action.later) {
    const {source:mission,unit:next}=selectUnit(fleet,{from:id,section});
    if(id<=from||seen.has(mission.file)||unit.kind!==next.kind||enemyShip(next))throw Error("Choose one matching unit per later mission file.");
    seen.add(mission.file);
    targets.push({mission,unit:next});
  }
  return targets;
}

export function persistenceEdits(fleet:Fleet,action:PersistUnit,texts:Map<string,string>) {
  const {loss}=action,targets=persistenceTargets(fleet,action);
  validateFlag(loss);
  if(!action.createLoss&&!targets[0].unit.links.some(l=>l.loss&&l.name===loss))throw Error("That loss trigger no longer exists.");
  const result=new Map<string,string>();
  for(const {mission,unit} of targets) {
    const text=texts.get(mission.file),doc=text!==undefined&&parse(text);
    if(!doc||unitStamp(doc)!==mission.stamp)throw Error("Mission #"+mission.id+" changed. Reopen the unit to review it.");
    if(doc.sections.filter(s=>s.name.toLowerCase()===unit.section.toLowerCase()).length!==1)
      throw Error("Resolve duplicate unit sections in mission #"+mission.id+" first.");
    const changes:Change[]=[];
    if(action.createLoss&&get(find(doc,"CampaignVariables"),loss)!==undefined)throw Error("Choose a new loss variable.");
    ensureDefault(loss,doc,changes);
    if(unit.dynamic&&action.pin)pinUnit(changes,unit.section);
    if(mission.id!==action.from)gateSpawn(doc,unit,loss,changes);
    if(!unit.links.some(l=>l.loss&&l.name===loss))recordLoss(loss,doc,changes,unit.section,unit.name);
    if(changes.length)result.set(mission.file,editScenario(text,changes));
  }
  return result;
}

// Recompute all INI edits from the current documents. The webview supplies
// identifiers and choices, never paths, section bodies or arbitrary INI keys.
export function unitEdits(fleet:Fleet,action:UnitChange,fromText:string,toText=fromText) {
  const {source,target,unit}=selectUnit(fleet,action);
  const from=parse(fromText),to=source===target?from:parse(toText);
  if(source.stamp!==unitStamp(from)||target.stamp!==unitStamp(to))throw Error("Mission changed. Reopen the unit to review the updated data.");
  const original=find(from,unit.section),importing=target!==source,side=action.side??unit.side;
  if(!original||from.sections.filter(s=>s.name.toLowerCase()===unit.section.toLowerCase()).length!==1)
    throw Error("Resolve duplicate unit sections in the source first.");
  const keep=action.mode==="keep"&&unit.dynamic,dynamic=action.mode==="dynamic";
  if(!keep&&!dynamic&&action.mode!=="fixed")throw Error("Choose a unit assignment.");
  const roster=action.roster??unit.roster;
  const candidates=slotPools(fleet,unit,roster).flatMap(p=>p.hulls.map(h=>h.id));
  const allowed=[...new Set(action.allowed??[])];
  if(dynamic&&(!allowed.length||!candidates.length||allowed.some(id=>!candidates.includes(id))))
    throw Error("Select eligible units from the campaign roster.");
  const hull=dynamic||keep?unit.hull.id:(action.hull??unit.hull.id);
  if(!hull||!fixedChoices(fleet,unit,roster).has(hull))throw Error("Choose a known unit and variant.");
  const [type,variant]=hull.split(","),reference=unit.flight?"SquadronReference":"VariantReference";
  if(action.loadout!==undefined&&(!unit.flight||dynamic||keep||
    (action.loadout!==""&&!flightLoadouts(fleet,unit,hull).includes(action.loadout))))throw Error("Choose a loadout for this aircraft.");
  if(action.altitude!==undefined&&(!unit.flight||!importing||!Number.isFinite(action.altitude)||action.altitude<0))
    throw Error("Choose a valid flight altitude.");
  const src:Change[]=[],dst:Change[]=[];
  let section=unit.section;
  function put(key:string,value:string|null) {dst.push({section,key,value});}
  if(importing) {
    const kind=unit.sectionKind;
    if(!target.importSides[kind].includes(side))throw Error("Choose a side that accepts authored units in this mission.");
    if(!action.point||!Number.isFinite(action.point.lat)||!Number.isFinite(action.point.lon)||!valid(action.point))
      throw Error("Choose a destination side and valid latitude and longitude.");
    const added=createItem(to,kind,side,type,action.point);
    section=added.section;
    for(const c of added.changes) {
      if(c.section===section&&c.key===reference) {
        if(!variant)continue;
        c.value=variant;
      }
      if(unit.flight&&c.key==="GeoPosition")
        c.value=geo(action.point)+","+(action.altitude??unit.position?.height??"1000");
      if(["CrewSkill","Telegraph","Heading"].includes(c.key))c.value=get(original,c.key)??c.value;
      dst.push(c);
    }
    if(hull===unit.hull.id) {
      for(const key of ["Nation","Morale","WeaponStatus","RadarsActive","UnlimitedFuel"]) {
        const value=get(original,key);
        if(value)put(key,value);
      }
      for(const lang of from.sections.filter(s=>/^language_\w+$/i.test(s.name)))for(const suffix of ["NameOverride","ShortNameOverride"]) {
        const name=get(lang,unit.section+suffix);
        if(name)dst.push({section:lang.name,key:section+suffix,value:name});
      }
    }
  } else if(!dynamic&&hull!==unit.hull.id) {
    put("Type",type);put(reference,variant??null);
    if(unit.flight&&get(original,"VariantReference")!==undefined)put("VariantReference",null);
    for(const lang of from.sections.filter(s=>/^language_\w+$/i.test(s.name)))for(const suffix of ["NameOverride","ShortNameOverride"]) {
      if(get(lang,section+suffix))dst.push({section:lang.name,key:section+suffix,value:null});
    }
  }
  const originalLoadout=get(original,"LoadoutVariant"),sameType=type===get(original,"Type");
  const loadout=action.loadout??(sameType?originalLoadout:undefined);
  if(importing?!!loadout:unit.flight&&loadout!==originalLoadout)put("LoadoutVariant",loadout||null);
  const same=keep||dynamic&&unit.dynamic&&rosterKey(roster)===rosterKey(unit.roster)&&
    allowed.length===unit.allowed.length&&unit.allowed.every(id=>allowed.includes(id));
  if(same) {
    if(importing)for(const key of ["DynamicGenerationSlot",...slotKeys]) {
      const value=get(original,key);
      if(value)put(key,value);
    }
  } else if(dynamic) {
    put("DynamicGenerationSlot","True");put("DynamicGenerationRoster",roster);
    put("DynamicGenerationAllowedTypes",allowed.join("|"));
    // A previous pool's fallbacks could otherwise bypass the new selection.
    if(!importing) {
      put("DynamicGenerationFallbackTypes",null);
      if(unit.formation)for(const key of formationKeys)put(key,null);
    }
    else if(unit.dynamic&&get(original,"DynamicGenerationPriority"))put("DynamicGenerationPriority",get(original,"DynamicGenerationPriority"));
  } else if(!importing&&unit.dynamic) {
    pinUnit(dst,section);
  }
  const loss=action.loss;
  if(action.createLoss&&enemyShip(unit))throw Error("Use the OPFOR roster for ship persistence.");
  if(!loss&&(action.createLoss||action.recordLoss))throw Error("Enter a loss variable.");
  if(loss&&importing) {
    validateFlag(loss);
    if(action.createLoss) {
      if(get(find(from,"CampaignVariables"),loss)!==undefined||get(find(to,"CampaignVariables"),loss)!==undefined)
        throw Error("Choose a new loss variable.");
      ensureDefault(loss,from,src);
      recordLoss(loss,from,src,unit.section,unit.name);
    } else if(!unit.links.some(l=>l.loss&&l.name===loss))throw Error("That loss trigger no longer exists.");
    ensureDefault(loss,to,dst);
    put("SpawnByVariableAND",loss+",IsFalse");
    if(action.recordLoss)recordLoss(loss,to,dst,section,hull===unit.hull.id?unit.name:section);
  }
  return {section,source:src.length?editScenario(fromText,src):undefined,target:editScenario(toText,dst)};
}
