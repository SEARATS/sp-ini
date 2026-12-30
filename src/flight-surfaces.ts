// Indexed controls understood by AircraftFlightControlSystem. Flaps use
// named animations instead and stay ordinary submodels in this export.
export const surfaces=["Aileron","Elevator","Rudder","Speedbrake","Spoileron","Elevon"] as const;
export type Surface=typeof surfaces[number];
export type FlightBinding={path:string;surface:Surface;axis?:string;side?:string;min?:number;max?:number;base?:number};

export function surfaceDefaults(surface:Surface) {
  return {
    axis:surface==="Elevator"?"X":"Z",
    min:surface==="Speedbrake"||surface==="Spoileron"?0:-45,
    max:45,
    sided:surface==="Aileron"||surface==="Spoileron"||surface==="Elevon"
  };
}

export function flightFields(bindings:readonly FlightBinding[],names:ReadonlyMap<string,string>) {
  const fields:string[]=[],used=new Set<string>();
  for(const b of bindings) {
    const name=names.get(b.path);
    if(!name)throw Error("Choose an exported mesh for each flight control.");
    if(used.has(b.path))throw Error(name+" is already assigned to another flight control.");
    used.add(b.path);
    if(!surfaces.includes(b.surface)||b.axis!==undefined&&!["X","Y","Z"].includes(b.axis)||
       b.side!==undefined&&(!surfaceDefaults(b.surface).sided||!["Left","Right"].includes(b.side)))
      throw Error("Check the flight control for "+name+".");
    if([b.min,b.max,b.base].some(v=>v!==undefined&&!Number.isFinite(v)))
      throw Error("Check the flight control angles for "+name+".");
  }
  for(const surface of surfaces) {
    const rows=bindings.filter(b=>b.surface===surface);
    if(!rows.length)continue;
    fields.push("NumberOf"+surface+"s="+rows.length);
    rows.forEach((b,i)=>{
      const prefix=surface+(i+1)+"_";
      fields.push(prefix+"Model="+names.get(b.path));
      if(b.axis!==undefined)fields.push(prefix+"RotationAxis="+b.axis);
      if(b.side!==undefined)fields.push(prefix+"Side="+b.side);
      // Reversed limits are intentional on mirrored control surfaces.
      if(b.min!==undefined)fields.push(prefix+"MinAngle="+b.min);
      if(b.max!==undefined)fields.push(prefix+"MaxAngle="+b.max);
      if(b.base!==undefined)fields.push(prefix+"BaseAngle="+b.base);
    });
  }
  return fields;
}
