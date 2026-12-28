import {get,mapCenter,placement,unitPattern,type Scenario} from "./scenario";
import {fleetFromUnits,formations,measure,heading,type Fleet} from "./scenario-placement";

// Derive reusable placements from indexed INIs. Never import mission-specific
// orders, trigger IDs or relationships to the source scenario.
export function missionPresets(doc:Scenario,source:string){
  const groups:Fleet[]=[],origin=mapCenter(doc),assigned=new Set<string>();
  const units=new Map(doc.sections.filter(s=>unitPattern.test(s.name)).map(s=>[s.name.toLowerCase(),s]));
  function add(ids:string[],name:string,inferred=false,shape?:string,spacing?:number){
    const missing=ids.filter(id=>!get(units.get(id.toLowerCase()),"Type"));
    const members=ids.filter(id=>!missing.includes(id)).map(id=>units.get(id.toLowerCase()));
    if(!members.length||members.length>500)return;
    const leader=members[0],course=Number(get(leader,"Heading"))||0;
    const location=placement(leader,origin)?.point;
    const fleet=fleetFromUnits(doc,members.map(s=>s.name),name,"Loose",true);
    // OverrideSpawnPositions flights commonly share one authored coordinate.
    // Reconstruct their pattern instead of placing an entire flight in one spot.
    if(fleet.units.length>1&&!fleet.units.some(u=>u.range)){
      fleet.shape=["Vic","Circle","LineAbreast","LineAstern"].find(v=>v.toLowerCase()===shape?.toLowerCase())??"LineAstern";
      if(spacing>=.1&&spacing<=500)fleet.spacing=spacing;
      for(const m of fleet.units){delete m.bearing;delete m.range;}
    }
    for(const [i,s] of members.entries()){
      assigned.add(s.name);
      if(fleet.units[i].kind==="LandUnit")fleet.units[i].facing=heading((Number(get(s,"Heading"))||0)-course);
    }
    groups.push({...fleet,location,fictional:true,sources:[source],inferred,missing});
  }
  for(const f of formations(doc))add(f.ids,f.name,false,f.shape,f.spacing);

  // Some missions place site components separately. Only suggest nearby
  // same-side land objects around an air-defence asset, never across formations.
  const loose=[...units.values()].flatMap(s=>{
    const [,side,kind]=unitPattern.exec(s.name),p=kind.toLowerCase()==="landunit"&&!assigned.has(s.name)&&placement(s,origin)?.point;
    return p&&get(s,"Type")?[{s,p,side,type:get(s,"Type")}]:[];
  });
  const airDefence=/_((sam|aaa)_|sa-\d|mim-)/i;
  for(const anchor of loose){
    if(assigned.has(anchor.s.name)||!airDefence.test(anchor.type))continue;
    const nearby=loose.filter(u=>u!==anchor&&u.side===anchor.side&&!assigned.has(u.s.name)&&measure(anchor.p,u.p).range<=2);
    if(nearby.length)add([anchor.s.name,...nearby.map(u=>u.s.name)],"Air defence site · "+anchor.type,true);
  }
  return groups;
}

export function uniquePresets(groups:Fleet[]){
  const unique=new Map<string,Fleet>();
  for(const group of groups){
    const key=JSON.stringify([group.name,group.shape,group.spacing,group.units,group.missing],(_,v)=>typeof v==="number"?+v.toFixed(4):v);
    const existing=unique.get(key);
    if(!existing)unique.set(key,{...group,sources:[...group.sources]});
    else if(!existing.sources.includes(group.sources[0]))existing.sources.push(group.sources[0]);
  }
  return [...unique.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
