import {get,mapCenter,placement,unitPattern,type Scenario} from "./scenario";
import {airDefenceSystem} from "./scenario-symbols";
import {fleetFromUnits,formations,measure,heading,rad,type Fleet} from "./scenario-placement";

// Derive reusable placements from indexed INIs. Never import mission-specific
// orders, trigger IDs or relationships to the source scenario.
export function missionPresets(doc:Scenario,source:string){
  // Red Madagascar repeats its Environment. Accept an unambiguous origin
  // for read-only imports without relaxing the scenario editor's write checks.
  const environments=doc.sections.filter(s=>/^environment$/i.test(s.name));
  if(environments.length>1){
    const centers=environments.map(s=>mapCenter({...doc,sections:[s]}));
    if(centers.every(p=>p&&p.lat===centers[0]?.lat&&p.lon===centers[0]?.lon)){
      doc={...doc,sections:doc.sections.filter(s=>s===environments[0]||!environments.includes(s))};
    }
  }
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
  const airDefence=/_((sam|aaa)_|sa-\d|mim-|rapier_)/i;
  for(const anchor of loose){
    if(assigned.has(anchor.s.name)||!airDefence.test(anchor.type))continue;
    const nearby=loose.filter(u=>u!==anchor&&u.side===anchor.side&&!assigned.has(u.s.name)&&measure(anchor.p,u.p).range<=2);
    if(nearby.length)add([anchor.s.name,...nearby.map(u=>u.s.name)],"Air defence site · "+anchor.type,true);
  }
  return groups;
}

function siteName(group:Fleet){
  if(!group.inferred&&!/\b(?:sam|air defen[cs]e)\b/i.test(group.name))return group.name;
  const systems=new Set(group.units.map(u=>airDefenceSystem(u.type)).filter(Boolean));
  if(!systems.size&&group.inferred){
    const gun=group.units.find(u=>/_aaa_/i.test(u.type));
    if(gun)return gun.type.split("_").pop().toUpperCase()+" AAA site";
  }
  if(!systems.size)return group.name;
  const title=[...systems].sort().join(" / ")+(/\bAAA\b/i.test(group.name)?" / AAA":"")+" site";
  return group.inferred||/^(?:(?:red|blue)\s+)?SAM(?:\/AAA)?(?:\s+(?:site|position))?\s*\d*$/i.test(group.name)?title:title+" · "+group.name;
}

// Compare translated layouts in local nautical miles. The same legacy offsets
// can differ by a few metres when projected at different latitudes.
function siteLayout(group:Fleet){
  const points=group.units.map(({range,bearing,...unit})=>({
    id:JSON.stringify(unit).toLowerCase(),x:range*Math.sin(bearing*rad),y:range*Math.cos(bearing*rad)
  }));
  const cx=points.reduce((sum,p)=>sum+p.x,0)/points.length,cy=points.reduce((sum,p)=>sum+p.y,0)/points.length;
  return points.map(({id,x,y})=>({id,x:x-cx,y:y-cy}));
}
function sameLayout(left:ReturnType<typeof siteLayout>,right:ReturnType<typeof siteLayout>){
  const remaining=right.slice();
  return left.every(p=>{
    const i=remaining.findIndex(q=>q.id===p.id&&Math.hypot(q.x-p.x,q.y-p.y)<.005);
    if(i<0)return false;
    remaining.splice(i,1);
    return true;
  });
}

export function uniquePresets(groups:Fleet[]){
  const unique:Fleet[]=[],exact=new Map<string,Fleet>();
  const sites=new Map<string,{layout:ReturnType<typeof siteLayout>;group:Fleet}[]>();
  for(const group of groups){
    const land=group.units.every(u=>u.kind==="LandUnit");
    const name=land?siteName(group):group.name;
    const candidate={...group,name,sources:[...group.sources]};
    let existing:Fleet;
    if(land&&!group.missing?.length&&group.units.every(u=>u.range!==undefined&&u.bearing!==undefined)){
      const layout=siteLayout(group);
      const key=JSON.stringify(layout.map(p=>p.id).sort());
      const matches=sites.get(key)??[];
      existing=matches.find(m=>sameLayout(m.layout,layout))?.group;
      if(!existing){matches.push({layout,group:candidate});sites.set(key,matches);}
    }else{
      const key=JSON.stringify([name,group.shape,group.spacing,group.units,group.missing],(_,v)=>typeof v==="number"?+v.toFixed(4):v);
      existing=exact.get(key);
      if(!existing)exact.set(key,candidate);
    }
    if(!existing)unique.push(candidate);
    const target=existing??candidate;
    for(const source of group.sources)if(!target.sources.includes(source))target.sources.push(source);
    if(group.name!==target.name&&!target.aliases?.includes(group.name))(target.aliases??=[]).push(group.name);
  }
  return unique.sort((a,b)=>a.name.localeCompare(b.name));
}
