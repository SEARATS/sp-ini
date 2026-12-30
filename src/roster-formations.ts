import {parse} from "./ini";
import {editIniSections,find,get,type Change,type Scenario} from "./scenario";
import {stationOffset} from "./campaign-waves";

export type RosterStation={index:number;types:string;offset:string;tags:string;fields:string};
export type RosterFormation={id:string;nation:string;minimum:string;pattern:string;spacing:string;fields:string;
  stations:RosterStation[];duplicates:string[]};

export function rosterFormations(doc:Scenario):RosterFormation[]{
  return doc.sections.filter(s=>/^Formation_.+/i.test(s.name)).map(s=>{
    const seen=new Set<string>(),duplicates=new Set<string>(),stations:RosterStation[]=[];
    for(const k of s.keys){
      const key=k.name.toLowerCase();
      if(seen.has(key)){duplicates.add(k.name);continue;}
      seen.add(key);
      const m=/^station(\d+)$/i.exec(key);
      if(!m)continue;
      const index=Number(m[1]);
      stations.push({index,types:k.value,offset:get(s,"Offset"+index)??"",
        tags:get(s,"Station"+index+"Tags")??"",fields:get(s,"Station"+index+"CustomFields")??""});
    }
    return {id:s.name.slice("Formation_".length),nation:get(s,"Nation")??"",minimum:get(s,"MinStations")??"1",
      pattern:get(s,"GeneratedFormation")??"Loose",spacing:get(s,"GeneratedFormationSpacing")??"1",
      fields:get(s,"CustomFields")??"",stations:stations.sort((a,b)=>a.index-b.index),duplicates:[...duplicates]};
  });
}

export function rosterScales(doc:Scenario){
  const force=find(doc,"TaskForceMode"),key="DynamicGenerationFormationMultiplier";
  const names=(get(force,"TaskForceDifficultyPresets")??"").split("|").map(n=>n.trim()).filter(Boolean);
  const fallback=get(force,key)||"1";
  const levels=names.map(id=>{
    const s=find(doc,"TaskForceModeDifficulty_"+id);
    return {id,label:get(s,"Name")||id,value:get(s,key)||fallback};
  });
  return {levels,initial:get(force,"DefaultTaskForceDifficultyPreset"),fallback};
}

// The generator scales the highest station number, then applies the minimum.
// A valid offset is required even for Circle. Candidate selection happens later in game.
export function stationLimit(recipe:RosterFormation,multiplier:number){
  const valid=recipe.stations.filter(s=>stationOffset(s.offset));
  const highest=Math.max(0,...valid.map(s=>s.index));
  const minimum=Math.min(valid.length,Math.max(1,Number(recipe.minimum)||1));
  const scaled=Math.round(Math.fround(highest*Math.fround(Math.max(0,multiplier))));
  return Math.min(highest,Math.max(minimum,scaled));
}

export function editRosterFormation(text:string,recipe:RosterFormation,create:boolean){
  const doc=parse(text),{id,nation,minimum,pattern,spacing,fields,stations}=recipe;
  if(typeof id!=="string"||!/^[-\w. ]+$/.test(id)||!id.trim())throw Error("Enter a formation ID without the Formation_ prefix.");
  const section="Formation_"+id,existing=find(doc,section);
  if(create&&existing)throw Error("That formation ID is already in use.");
  if(!create&&!existing)throw Error("Refresh the roster before editing this formation.");
  if(!stations.length||!/^\d+$/.test(minimum)||Number(minimum)<1||Number(minimum)>stations.length)
    throw Error("Minimum stations must be between 1 and the station count.");
  if(!/^(Loose|Circle)$/i.test(pattern)||!Number.isFinite(+spacing)||+spacing<=0)
    throw Error("Use Loose or Circle with a positive spacing.");
  const changes:Change[]=[];
  function write(key:string,value:string,defaultValue=""){
    const original=get(existing,key);
    if((original??defaultValue)===value)return;
    if(typeof value!=="string"||/[\r\n]/.test(value))throw Error("Expected a single line for "+key+".");
    if(value&&/CustomFields$/i.test(key)&&value.split("|").some(item=>item.indexOf(",")<1))
      throw Error("Use key,value pairs separated by | for "+key+".");
    changes.push({section,key,value:value||null});
  }
  write("Nation",nation);
  write("MinStations",minimum,"1");
  write("GeneratedFormation",pattern,"Loose");
  write("GeneratedFormationSpacing",spacing,"1");
  write("CustomFields",fields);
  const keep=new Set<number>();
  for(const {index,types,offset,tags,fields} of stations){
    if(!Number.isSafeInteger(index)||index<1||index>2147483647||keep.has(index))throw Error("Invalid station number.");
    if(!stationOffset(offset))throw Error("Set both coordinates for station "+index+".");
    keep.add(index);
    if(typeof types!=="string"||types&&types.split("|").some(item=>!item.split(",")[0].trim()||item.split(",").length>2))
      throw Error("Enter types or type,variant pairs for station "+index+".");
    const key="Station"+index;
    // An empty selector means any eligible type, so keep the key itself.
    if(get(existing,key)!==types)changes.push({section,key,value:types});
    write("Offset"+index,offset);
    write(key+"Tags",tags);
    write(key+"CustomFields",fields);
  }
  if(existing){
    const previous=rosterFormations(doc).find(f=>f.id.toLowerCase()===id.toLowerCase());
    for(const {index} of previous.stations)if(!keep.has(index))
      for(const key of ["Station"+index,"Offset"+index,"Station"+index+"Tags","Station"+index+"CustomFields"])
        if(get(existing,key)!==undefined)changes.push({section,key,value:null});
  }
  return editIniSections(text,doc,changes);
}
