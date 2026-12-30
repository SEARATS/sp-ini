import {describeOrder,ordersIn,waypointContext} from "./scenario-waypoint-orders";
import {deploymentFocus} from "./scenario-focus";
import {scenarioBounds} from "./scenario-bounds";
import type {IniSection} from "./ini";
import {unitChoices,percentages} from "./scenario-choices";
import {scenarioUnit,find,get,geo,mapCenter,placement,route,unitPattern,type Point,type Scenario} from "./scenario";

export interface UnitInfo {
  name:string;
  kinds:string[];
  title?:string;
  classification?:string;
  category?:string; // Stable English vessel class even when labels are localized.
  speeds?:number[];
  steering?:import("./scenario-speeds").Steering;
  length?:number;
  beam?:number;
  english?:Record<string,string>;
  source?:string;
  alternatives?:string[];
  flightDeck?:boolean;
  loadouts?:string[];
  variants?:Record<string,string>;
  blur?:import("./preview-blur").CardBlur;
}
export type Detail={title:string;subtitle?:string;description?:string;rows:[string,string][];note?:string};
export type MissionPreview={
  name:string;description:string;date:string;time:string;weather:string;center?:Point;
  sides:{name:string;role:"player"|"enemy"|"other";count:number}[];
  points:(Point & {side:number;heading?:number})[];
  focus?:Point[];
  triggers:number;objectives:string[];partial:boolean;
};
const language=(doc:Scenario)=>find(doc,"Language_en")??doc.sections.find(s=>/^language_/i.test(s.name));
const compact=(text:string)=>text?.replace(/\\n|\s+/g," ").trim().slice(0,260)??"";
const join=(...values:string[])=>values.filter(Boolean).join(" · ");
const count=(n:number,noun:string)=>n+" "+noun+(n===1?"":"s");
const pointText=(p:Point)=>geo(p).replace(",",", ");
const kinds:Record<string,string>={landunit:"Land unit",aircraft:"Aircraft",helicopter:"Helicopter",vessel:"Vessel",submarine:"Submarine",biologic:"Biologic"};
const role=(mission:IniSection,side:string)=>get(mission,"PlayerTaskforce")?.toLowerCase()===side.toLowerCase()?"player":
  get(mission,"EnemyTaskforce")?.toLowerCase()===side.toLowerCase()?"enemy":"other";

export function missionPreview(doc:Scenario):MissionPreview|undefined {
  const mission=find(doc,"Mission");
  if(!mission)return;
  const lang=language(doc),env=find(doc,"Environment"),center=mapCenter(doc);
  const sides:MissionPreview["sides"]=[],points:MissionPreview["points"]=[];
  let triggers=0;
  const objectives:string[]=[];
  for(const s of doc.sections) {
    if(/^Trigger\d+$/i.test(s.name))triggers++;
    if(s.name.toLowerCase()===get(mission,"PlayerTaskforce")?.toLowerCase()+"_objectives")
      for(const k of s.keys)objectives.push(compact(get(lang,"Objective_"+k.name)||k.name));
    const match=unitPattern.exec(s.name);
    if(!match)continue;
    const name=match[1];
    let side=sides.findIndex(t=>t.name.toLowerCase()===name.toLowerCase());
    if(side===-1)side=sides.push({name,role:role(mission,name),count:0})-1;
    sides[side].count++;
    const p=placement(s,center)?.point;
    if(!p)continue;
    const heading=Number(get(s,"Heading"));
    points.push({side,lat:p.lat,lon:p.lon,heading:Number.isFinite(heading)?heading:undefined});
  }
  const date=get(env,"Date")?.split(",").map(part=>part.trim().padStart(2,"0")).join("-")??"";
  const time=get(env,"Time")?.split(",").map(part=>part.trim().padStart(2,"0")).join(":")??"";
  const state=get(env,"SeaState");
  return {name:compact(get(lang,"Name")),description:compact(get(lang,"Description")),date,time,
    weather:join(get(env,"Clouds"),state&&"Sea state "+state),center,points,focus:deploymentFocus(points,scenarioBounds(doc)),sides,triggers,objectives,partial:!!doc.modifiers.length};
}
export const totalUnits=(m:MissionPreview)=>m.sides.reduce((sum,s)=>sum+s.count,0);
export function missionRows(m:MissionPreview):Detail["rows"] {
  const total=totalUnits(m);
  return [
    ["Start",join(m.date,m.time)],["Weather",m.weather],
    ["Forces",m.sides.map(s=>s.name+"\u00a0×\u00a0"+s.count).join(" · ")],
    ["Scenario",join(count(total,"unit"),count(m.triggers,"trigger"),m.points.length<total?m.points.length+" mapped":"")],
    [m.objectives.length>1?"Objectives":"Objective",m.objectives.slice(0,2).join(" · ")]
  ];
}

// Keep user-facing names separate from the section and type IDs used for edits.
export function scenarioLabel(doc:Scenario,s:IniSection,info?:UnitInfo) {
  const lang=language(doc);
  if(unitPattern.test(s.name)) {
    const variant=scenarioUnit(s)?.appearance;
    return get(lang,s.name+"NameOverride")||get(lang,s.name+"ShortNameOverride")||
      info?.variants?.[variant?.toLowerCase()]||info?.title||scenarioUnit(s)?.shotUnit||s.name;
  }
  const key=get(s,"LabelKey");
  const locale=lang?.name.replace(/^language_/i,"");
  const translated=key&&lang&&(get(lang,key+"_"+locale)||get(lang,key)||get(lang,key+"_en"));
  const arrow=/^threatarrow$/i.test(get(s,"Kind"))&&"Threat arrow · "+(get(s,"Bearing")||"0")+"°";
  return get(s,"Name")||translated||arrow||s.name;
}

export function sectionDetail(doc:Scenario,s:IniSection,info?:UnitInfo):Detail {
  const unit=unitPattern.exec(s.name),title=scenarioLabel(doc,s,info);
  const read=(key:string)=>get(s,key);
  const rows:Detail["rows"]=[];
  if(!unit) {
    const parent=s.name.replace(/_WeaponSystem\d+$/i,"");
    if(parent!==s.name)rows.push(["Mounted on",get(find(doc,parent),"Type")]);
    for(const k of s.keys) {
      if(/^name$/i.test(k.name)||!k.value)continue;
      rows.push([k.name.replace(/^Condition_Condition(\d+)_/i,"#$1 ").replace(/^Action_/i,"Action · "),compact(k.value)]);
      if(rows.length===6)break;
    }
    return {title,subtitle:title!==s.name?s.name:undefined,rows,note:s.keys.length+(s.keys.length===1?" property":" properties")};
  }
  const [,side,kind]=unit,choice=scenarioUnit(s);
  const type=choice?.shotUnit||read("Type"),variant=choice?.appearance;
  if(/[,|]/.test(read("Type"))){
    try{
      const choices=unitChoices(read("Type")),odds=percentages(choices);
      choices.forEach((r,i)=>rows.push([odds[i]+"%",join(r.type,r.variants,r.loadout,r.count&&"×"+r.count)]));
    }catch(e){rows.push(["Invalid choices",e.message]);}
  }
  const affiliation=role(find(doc,"Mission"),side);
  const loc=placement(s,mapCenter(doc));
  const wp=read("Waypoints"),points=wp?route(wp,mapCenter(doc)).filter(w=>w.point).length:0;
  const heading=read("Heading"),telegraph=read("Telegraph");
  const base=info?.title!==title?info?.title:"";
  const height=loc?.point.height;
  rows.push(["Class",base],["Definition",join(type!==title?type:"",variant)],
    ["Position",loc?pointText(loc.point):read("PositionRelativeTo")?"Relative to "+read("PositionRelativeTo"):"Unresolved"],
    [/submarine/i.test(kind)?"Depth":"Altitude",height!=="0" || /aircraft|helicopter|submarine/i.test(kind)?height:""],
    ["Course",join(heading&&heading+"°",telegraph&&"Telegraph "+telegraph,points?count(points,"waypoint"):"",/\|Loop$/i.test(wp)?"Loop":"")],
    ["Loadout",choice?.loadout],["Orders",join(read("MissionType"),read("WeaponStatus"),read("RadarsActive")&&(/^true$/i.test(read("RadarsActive"))?"Radar on":"Radar off"))],
    ["Crew",join(read("CrewSkill"),read("Morale")&&"Morale "+read("Morale"))],
    ["Spawn",join(read("RandomSpawnRange")&&read("RandomSpawnRange").replace(",","–")+" nm",/^true$/i.test(read("Disabled"))?"Disabled":"")]);
  return {title,subtitle:join(info?.classification||kinds[kind.toLowerCase()],read("Nation")?.toUpperCase(),side,affiliation==="player"?"Player":affiliation==="enemy"?"Enemy":""),rows,
    note:join(s.name,loc?.legacy?"Legacy position":loc?"GeoPosition":"")};
}
export function waypointDetail(doc:Scenario,s:IniSection,key:string,index:number,info?:UnitInfo,value=get(s,key),
  label:(unit:IniSection)=>string=unit=>scenarioLabel(doc,unit)):Detail {
  const wp=route(value,mapCenter(doc))[index];
  const orders=ordersIn(wp?.suffix??""),{speeds}=waypointContext(s);
  const triggered=/^Action_UnitWaypoints$/i.test(key);
  const subtitle=triggered?get(s,"Name")||s.name:scenarioLabel(doc,s,info);
  return {title:"Waypoint "+(index+1)+(orders.length?" · "+count(orders.length,"order"):""),subtitle,
    rows:[...orders.map(o=>describeOrder(o,doc,label,speeds)),
      ["Position",wp?.point&&pointText(wp.point)],["Height / depth",wp?.point?.height]],
    note:triggered?"Triggered route · "+s.name:undefined};
}

// Shown on labels, so help never obscures the field being edited.
export const fieldHelp:Record<string,string>={
  onboardfuelstate:"Starting fuel as a percentage, from 0 to 100. Defaults to full.",
  cargofuelstate:"Starting transferable fuel on aircraft with a separate refuelling supply, from 0 to 100.",
  fogamount:"Fog intensity from 0 to 4. Requires Fog in Weather. Defaults to Moderate.",
  missionbriefingmaptheme:"Controls the briefing map. Falls back to the English setting, then Auto.",
  domain:"Chooses the tactical map symbol for a ship, aircraft, submarine or ground contact.",
  bearing:"Clockwise degrees from north. Rotates a threat arrow or area on the map.",
  visiblein:"Map views where Sea Power displays this symbol. The editor shows all views together.",
  lockposition:"Prevents the symbol from being dragged on the map.",
  fillstyle:"Pattern drawn inside the marked area.",
  fillopacity:"Fill opacity from 0 (transparent) to 1 (solid).",
  type:"The unit definition used by this placement. Start typing to choose from indexed units of the same kind.",
  variantreference:"Selects a variant of the unit. Name overrides in the mission take precedence in this editor.",
  squadronreference:"Selects the aircraft squadron for this placement.",
  loadoutvariant:"The named weapons and stores configuration for this aircraft.",
  heading:"Direction in degrees, clockwise from north. Negative headings turn counterclockwise.",
  telegraph:"Initial engine order. The number represents a telegraph setting.",
  disabled:"Start this unit or event disabled. A trigger can enable it later.",
  radarsactive:"Whether the unit starts with its radar active.",
  weaponstatus:"Initial rules of engagement.",
  waypoints:"Route points separated by |. Move a point on the map to keep its attached orders. Loop repeats the route.",
  randomspawnrange:"Random spawn radius in nautical miles. Two values set the inner and outer radii.",
  randomspawncenter:"Center of the random spawn area. Check it separately when moving the base position.",
  positionrelativeto:"The placement is anchored to another unit. Automatic conversion would lose that relationship.",
  mapcenterlatitude:"Latitude of the scenario origin. Legacy north/south offsets depend on it.",
  mapcenterlongitude:"Longitude of the scenario origin. Legacy east/west offsets depend on it.",
  action_units:"Units that receive this trigger's unit actions. Variable updates and messages do not use this list.",
  action_unitsfromcondition:"Select units inside a matching UnitsInTheArea condition. If no units match, the trigger does not run.",
  conditionscompleted:"Expression combining named trigger conditions, for example <Condition1> AND <Condition2>.",
  geoposition:"Latitude, longitude, then altitude or depth.",
  relativepositioninnm:"Legacy placement in east offset, height or depth, north offset order. The horizontal offsets are nautical miles.",
  date:"Scenario start date in year, month, day order.",
  time:"Scenario start time in hour, minute order."
};
