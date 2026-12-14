import {field,type IniSection} from "./ini";

export function hullPhysics(section?:IniSection) {
  const read=(key:string,fallback:number)=>{
    const value=field(section,key)?.value.trim();
    return value && Number.isFinite(+value) ? +value : fallback;
  };
  const pair=field(section,"liftvelocityinknots")?.value.split(",").map(s=>s.trim() ? Number(s) : NaN);
  const [from,to]=pair?.length===2 && pair.every(Number.isFinite) ? pair : [15,25];
  const start=Math.max(5,from);
  return {start,end:to<start ? start+10 : to,factor:Math.max(0,read("liftfactor",0)),
    limit:Math.trunc(read("maxseastateforpitchandlift",100))};
}

export function hullLift({start,end,factor,limit}:ReturnType<typeof hullPhysics>,knots:number,sea:number) {
  if (!Number.isFinite(knots) || !Number.isFinite(sea) || sea>limit || knots<=start) return 0;
  const fraction=knots>end ? 1 : (knots-start)/(end-start);
  return factor*fraction*(sea===limit ? .05 : .1);
}
