import {field,type IniSection} from "./ini";

export type Steering={rate:number;force:number;acceleration:number};

export function steering(doc:{sections:IniSection[]}):Steering|undefined{
  const physics=doc.sections.find(s=>/^Physics$/i.test(s.name));
  if(!physics||!field(physics,"maxforwardvelocity"))return;
  const read=(key:string,fallback:number)=>{
    const v=Number(field(physics,key)?.value);
    return Number.isFinite(v)&&v>0?v:fallback;
  };
  return {rate:read("rudderturnrate",.5),force:read("rudderforce",1),acceleration:read("maxaccelerationfactor",.5)};
}

// Index once alongside hull dimensions. Index 0 means reverse, 1 means stop,
// and indices 2–6 are the five forward telegraph settings. Values are knots.
export function telegraphKnots(doc:{sections:IniSection[]},kind:string):number[]|undefined{
  const physics=doc.sections.find(s=>/^Physics$/i.test(s.name));
  const value=(key:string)=>Number(field(physics,key)?.value);
  const table=field(physics,"telegraphvelocities")?.value.split(",").map(v=>v.trim()?Number(v):NaN);
  if(table?.length===7&&table.every(Number.isFinite)){
    table[1]=0;
    return table;
  }
  if(kind==="aircraft"||kind==="vtol"){
    const performance=doc.sections.find(s=>/^Performance$/i.test(s.name));
    const read=(key:string)=>{
      const v=Number(field(performance,"speedandrange_"+key)?.value.split(",")[0]);
      // Sea Power accepts either Mach or knots. Estimate at sea level.
      return v>10?v:v*666.739;
    };
    const cruise=read("cruise");
    if(!(cruise>0&&Number.isFinite(cruise)))return;
    const max=read("max")||cruise;
    return [0,0,read("landing")||cruise/2,read("loiter")||cruise*.65,cruise,max,read("afterburner")||max];
  }
  if(kind==="helicopter"){
    const max=value("maxspeedatsealevel");
    if(max>0&&Number.isFinite(max))return [0,0,0,max*.5,max*.8,max,max];
    return;
  }
  const max=value("maxforwardvelocity");
  if(!(max>0&&Number.isFinite(max)))return;
  return [-(value("maxbackwardvelocity")||6),0,max/5,2*max/5,3*max/5,4*max/5,max];
}
