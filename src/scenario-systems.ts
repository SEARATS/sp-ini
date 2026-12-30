// Inspired by null's unit reference and range rings. Resolve using SP.ini's
// active catalog and material cache so overlays respect local replacements.
import type {Catalog} from "./catalog";
import type {Materials} from "./materials";
import {readEntityDefinition,selectEntity} from "./entity-selection";
import {environmentDefaults,scenarioUnit,find,get,unitPattern,type Scenario} from "./scenario";
import {readWing} from "./scenario-placement";
import {carried,type Equipment,type Ring} from "./scenario-equipment";
import {routeId} from "./scenario-operations";

async function platform(doc:Scenario,id:string,catalog:Catalog,materials:Materials) {
  const unit=find(doc,id),{shotUnit:type,appearance}=scenarioUnit(unit)??{};
  const file=catalog.preferred(catalog.units.get(type?.toLowerCase())??[])[0]?.file;
  if(!file)throw Error("No indexed definition for "+type);
  const definition=await readEntityDefinition(file,catalog,materials);
  if(!definition)throw Error("Could not read "+type);
  const {paint}=await selectEntity({uri:file.uri,text:"",shotUnit:type,appearance},catalog,materials);
  const wing=carried(unit,readWing(/^true$/i.test(get(paint.selected,"CustomAirGroup"))?paint.selected:find(definition,"AirGroup")));
  return {unit,definition,wing};
}

// Resolve only referenced flight decks. Diagnostics don't need the sensors,
// magazines and ammunition definitions used by the equipment inspector.
export async function launchWings(doc:Scenario,catalog:Catalog,materials:Materials){
  const bases=new Set<string>();
  for(const route of doc.sections){
    if(!routeId.test(route.name)||!get(route,"AllowedUnits")||!/^(aircraft|helicopter)$/i.test(get(route,"UnitType")))continue;
    const id=get(route,"SpawnFrom"),base=id&&find(doc,id);
    if(base&&unitPattern.test(base.name)&&!/^true$/i.test(get(base,"CustomAirGroup")))bases.add(base.name);
  }
  const wings:Record<string,Equipment["wing"]>={};
  for(const id of bases){
    const data=await platform(doc,id,catalog,materials).catch(()=>undefined);
    if(data)wings[id]=data.wing;
  }
  return wings;
}

export async function equipment(doc:Scenario,id:string,catalog:Catalog,materials:Materials):Promise<Equipment> {
  const {unit,definition,wing}=await platform(doc,id,catalog,materials);
  const year=Number((get(find(doc,"Environment"),"Date")??environmentDefaults.Date).split(",")[0]);
  const load=scenarioUnit(unit)?.loadout||"Default",systems=find(definition,"WeaponSystems");
  const rings=new Map<string,Ring>(),stores:Equipment["stores"]=[],magazines=new Set<string>();
  const ammo=new Set<string>(),munitions:Equipment["munitions"]=[];
  function resolve(value:string) {
    const raw=value?.split("|")[0]?.trim();
    if(!/^DateBased_/i.test(raw))return raw;
    const dates=get(systems,raw)?.split("|").map(pair=>pair.split(",")).filter(([date])=>Number(date)<=year);
    return dates?.sort(([a],[b])=>+b-+a)[0]?.[1];
  }
  // Preserve every distinct weapon. Sensors still use the longest reach for each role.
  const add=(category:string,name:string,nm:number,source:string,title?:string,min?:number)=>{
    const key=title?category+":"+name.toLowerCase():category;
    if(Number.isFinite(nm)&&nm>(rings.get(key)?.nm||0))
      rings.set(key,{name,title,category,nm,min:min>0&&min<nm?min:undefined,source});
  };
  const lookups=new Map<string,ReturnType<typeof readEntityDefinition>>();
  async function lookup(domain:string,name:string) {
    const ref=catalog.ordered(catalog.references.get(domain)?.get(name?.toLowerCase())??[])[0]?.file;
    if(!ref)return;
    if(!lookups.has(ref.uri))lookups.set(ref.uri,readEntityDefinition(ref,catalog,materials));
    const data=await lookups.get(ref.uri);
    if(data)return {data,source:ref.source+" / "+ref.rel};
  }
  const removed=get(systems,load+"_SensorsToRemove")?.split(",")??[];
  for(const sensor of definition.sections){
    const ix=/^SensorSystem(\d+)$/i.exec(sensor.name)?.[1];
    if(!ix||removed.includes(ix))continue;
    const name=get(sensor,"SystemName"),file=await lookup("sensors",name);
    if(!file)continue;
    const s=find(file.data,name);
    if(/^Radar$/i.test(get(s,"Kind"))&&/^(Directed)?Search$/i.test(get(s,"Type"))){
      for(const role of ["Air","Surface"])if(get(s,"Role")?.toLowerCase().includes(role.toLowerCase()))
        add(role+" radar",name,+get(s,"MaxRange")/1.852,file.source);
    }else if(/^Sonar$/i.test(get(s,"Kind")))for(const role of ["Active","Passive"])
      add(role+" sonar",name,+get(s,role+"Range")/1.852,file.source);
  }
  const total=Math.min(512,+get(systems,"NumberOfWeaponSystems"));
  for(let i=1;i<=total;i++){
    const key="WeaponSystem"+i,base=find(definition,key),mount=find(definition,key+load)??base;
    if(!mount)continue;
    const section=id+"_"+mount.name,override=find(doc,section);
    const name=get(mount,"SystemName")??get(base,"SystemName")??key;
    const ammunition=resolve(get(mount,"Ammunition"));
    const loaded=get(override,"LoadedAmmunitions")?.split(",");
    const mag=(get(mount,"AssociatedMagazine")??get(base,"AssociatedMagazine"))?.split(",")??[];
    for(const station of mount.keys)if(/^Station\d+$/i.test(station.name))ammo.add(resolve(station.value));
    if(ammunition||loaded||mag.length){
      const count=Number(get(mount,"NumberOfContainers")??get(base,"NumberOfContainers"))||1;
      stores.push({section,key:"LoadedAmmunitions",ammo:ammunition||"",count,loaded:true,mount:name});
      if(loaded?Number(loaded[1])>0:ammunition)ammo.add(loaded?.[0]||ammunition);
    }
    for(const ref of mag) {
      if(magazines.has(ref))continue;
      magazines.add(ref);
      const magazine=find(definition,ref.trim());
      for(const k of magazine?.keys??[]){
        if(!/^Ammunition\d+$/i.test(k.name))continue;
        const value=resolve(k.value),count=Number(get(magazine,k.name+"_Count")??1);
        if(!value)continue;
        stores.push({section,key:k.name,ammo:value,count,loaded:false,mount:name});
        if(Number(get(override,k.name+"_Count")??count)>0)ammo.add(get(override,k.name)??value);
      }
    }
  }
  for(const name of ammo){
    if(!name)continue;
    const file=await lookup("ammunition",name);
    if(!file)continue;
    const g=find(file.data,"Guidance"),type=get(find(file.data,"General"),"Type");
    const names=catalog.cardDictionaries.get("language_en/ammunition_names");
    const entry=(section:string)=>names?.get(section)?.get(name.toLowerCase())?.split(",").map(s=>s.trim())??[];
    const [title,alias,role=""]=entry("ammunitionnames");
    const nato=entry("ammunitionnames_nato").slice(0,2).join(" ");
    const display=nato||[title,alias].filter(Boolean).join(" ")||name;
    const physics=find(file.data,"Physics"),general=find(file.data,"General");
    // Guidance values are nautical miles. Projectile ranges are metres.
    const launch=Number(get(g,"MaxLaunchRange")),gun=Number(get(physics,"MaxRange"))/1852;
    const endurance=Math.max(0,...(get(g,"SpeedSettingRanges")?.split(",").map(Number).filter(Number.isFinite)??[]));
    const max=launch||gun||endurance,min=Number(get(g,"MinLaunchRange"))||0;
    const targets=["TargetType","SecondaryTargetType"].map(k=>get(general,k)?.trim().toLowerCase()).filter(Boolean);
    munitions.push({id:name,title:title||name,targets,
      knots:/^missile$/i.test(type)?Number(get(g,"MaxVelocity"))||undefined:undefined,
      min,max:max||undefined});
    if(/^Projectile$/i.test(type)){
      add("Guns",name,gun,file.source,display);
      add("Anti-air",name,Number(get(physics,"MaxAARange"))/1852,file.source,display);
    }else if(/^(Torpedo|ASROC|RBU)$/i.test(type)||targets[0]==="asw"||/ASW/i.test(role))
      add("ASW",name,max,file.source,display,min);
    else if(/^missile$/i.test(type)||/ASM|ASUW|ARM|SAM|AAM/i.test(role)){
      const air=targets[0]?targets[0]==="aaw":/SAM|AAM/i.test(role)||Number(get(g,"MaxAttackAltitude"))>1000&&!/ASM|ASUW|ARM/i.test(role);
      add(air?"Anti-air":"Anti-surface",name,max,file.source,display,min);
    }
  }
  return {stores,wing,munitions,rings:[...rings.values()],ammunition:[...ammo].filter(Boolean).sort()};
}

export async function equipmentBatch(doc:Scenario,ids:string[],catalog:Catalog,materials:Materials){
  const requested=new Set(ids);
  const results:Record<string,Equipment>={};
  const units=doc.sections.filter(s=>unitPattern.test(s.name)&&requested.has(s.name));
  // Bound simultaneous asset reads even when a whole side is selected.
  for(let i=0;i<units.length;i+=4)await Promise.all(units.slice(i,i+4).map(async s=>{
    const data=await equipment(doc,s.name,catalog,materials).catch(()=>undefined);
    if(data)results[s.name]=data;
  }));
  return results;
}
