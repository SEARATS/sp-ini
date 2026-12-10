import {Vector3} from "three";
import {PNG} from "pngjs";
import {field} from "./entity-model";
import type {IniSection} from "./ini";
import {markdown,sectionHeading} from "./ini-hover";
import {imageMarkdown} from "./materials";
import {sensorArcColors,weaponArcColors} from "./preview-colors";
import {sensorAxes} from "./sensor-arcs";
import {animatedPng} from "./animated-png";
import {manualDefaults,scanScale} from "./game-settings";
import {angles,bearingRanges,sensorRanges} from "./system-arcs";

export const arcField=/^(?:firingarcs|elevationarc|restangles|viewarcs)$/i;
type ArcColors={bearing:number;elevation:number};
type Range=[number,number];
const degrees=180/Math.PI;
const signed=(n:number)=>((n+180)%360+360)%360-180;

function diagram(vertical:boolean,ranges:Range[],rest:number | undefined,colors:ArcColors=weaponArcColors) {
  const size=124,r=50,mid=(size-1)/2,image=new PNG({width:size,height:size});
  const tint=vertical ? colors.elevation : colors.bearing;
  const spans=(angle:number)=>ranges.some(([start,end])=>[angle,angle+360,angle-360].some(a=>a>=start && a<=end));
  const edges=ranges.flatMap(([start,end])=>end-start>=360 ? [] : [start,end]);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const dx=x-mid,dy=y-mid,d=Math.hypot(dx,dy);
    if (d>r+3) continue;
    const angle=Math.atan2(vertical ? -dy : dx,vertical ? dx : -dy)*degrees;
    const ray=(at:number,width:number)=>Math.abs(signed(angle-at))<=90 && Math.abs(Math.sin((angle-at)/degrees))*d<=width;
    let color=0;
    if (d<=r && spans(angle)) color=tint*256+0x4c;
    if (Math.min(Math.abs(dx),Math.abs(dy))<.65 || Math.abs(d-r)<.7) color=0x9ea9b4b8;
    if ((Math.abs(d-r)<1.65 && spans(angle)) || (d<=r && edges.some(a=>ray(a,.8)))) color=tint*256+255;
    if (rest!==undefined && ((d<=r && ray(rest,1.2)) || (d>r-8 && d<=r+2 && ray(rest,(r+3-d)*.5)))) color=0x45cafaff;
    if (d<=2) color=0xe8edf1ff;
    image.data.writeUInt32BE(color,4*(y*size+x));
  }
  return imageMarkdown(vertical ? "Elevation viewed from the side" : "Bearing viewed from above",image,8000,true);
}

function isometricFrame(bearings:Range[],elevation:Range | undefined,rest:Range | undefined,colors:ArcColors,phase=0,size=154) {
  const mid=(size-1)/2,r=size*65/154,image=new PNG({width:size,height:size});
  const bearingColor=colors.bearing*256+255,elevationColor=colors.elevation*256+255;
  const origin=new Vector3(),eye=new Vector3(1,.88,1).normalize();
  const right=new Vector3(eye.z,0,-eye.x).normalize(),down=new Vector3().crossVectors(right,eye);
  function direction(bearing:number,pitch:number) {
    const h=bearing/degrees,v=pitch/degrees;
    return new Vector3(-Math.sin(h)*Math.cos(v),Math.sin(v),Math.cos(h)*Math.cos(v));
  }
  // Intersect each view ray with the near and far sides of the unit sphere.
  // The translucent patch is the intersection of the bearing and elevation limits.
  if (elevation && bearings.length) {
    const point=new Vector3();
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      const u=(x-mid)/r,v=(y-mid)/r,d=1-u*u-v*v;
      if (d<0) continue;
      for (const side of [1,-1]) {
        point.copy(right).multiplyScalar(u).addScaledVector(down,v).addScaledVector(eye,side*Math.sqrt(d));
        const pitch=Math.asin(Math.max(-1,Math.min(1,point.y)))*degrees;
        const heading=signed(Math.atan2(-point.x,point.z)*degrees-phase);
        if (pitch<elevation[0] || pitch>elevation[1] || !bearings.some(([a,b])=>
          (heading>=a && heading<=b) || (heading+360>=a && heading+360<=b))) continue;
        image.data.writeUInt32BE(colors.bearing*256+(side>0 ? 0x69 : 0x38),4*(y*size+x));
        break;
      }
    }
  }
  function line(a:Vector3,b:Vector3,color:number) {
    const ax=mid+r*a.dot(right),ay=mid+r*a.dot(down),dx=mid+r*b.dot(right)-ax,dy=mid+r*b.dot(down)-ay;
    const steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))));
    for (let i=0;i<=steps;i++) {
      const x=Math.round(ax+dx*i/steps),y=Math.round(ay+dy*i/steps);
      if (x>=0 && y>=0 && x<size && y<size) image.data.writeUInt32BE(color,4*(y*size+x));
    }
  }
  function curve(start:number,end:number,point:(angle:number)=>Vector3,color:number) {
    const count=Math.max(1,Math.ceil(Math.abs(end-start)/3));
    let a=point(start);
    for (let i=1;i<=count;i++) {
      const b=point(start+(end-start)*i/count);
      line(a,b,color);a=b;
    }
  }
  curve(-180,180,a=>direction(a,0),0x96a3ad99);
  line(origin,new Vector3(0,1,0),0x96a3ad99);
  line(origin,direction(0,0),0xe3e8edff);
  for (const range of bearings) {
    const [start,end]=range.map(angle=>angle+phase);
    for (const pitch of new Set(elevation ?? [0])) curve(start,end,a=>direction(a,pitch),bearingColor);
    if (end-start<360) for (const heading of [start,end]) {
      line(origin,direction(heading,elevation?.[0] ?? 0),bearingColor);
      if (elevation) curve(...elevation,v=>direction(heading,v),elevationColor);
    }
  }
  if (elevation) curve(...elevation,v=>direction(phase+(rest?.[0] ?? 0),v),elevationColor);
  if (rest) {
    const tip=direction(...rest),base=tip.clone().multiplyScalar(.84);
    line(origin,tip,0x45cafaff);
    line(base.clone().addScaledVector(right,-.045),tip,0x45cafaff);
    line(base.addScaledVector(right,.045),tip,0x45cafaff);
  }
  return image;
}

function isometric(bearings:Range[],elevation:Range | undefined,rest:Range | undefined,colors:ArcColors=weaponArcColors) {
  return imageMarkdown("Combined bearing, elevation and rest position",isometricFrame(bearings,elevation,rest,colors),8000,true);
}

export function sensorArcHover(section:IniSection,images:boolean,rpm=0,settings=manualDefaults) {
  const [h,v]=sensorAxes(field(section,"viewarcs")?.value);
  const horizontal=h && angles(h), vertical=v && angles(v);
  const lines=[sectionHeading(section)];
  const label=(axis:Range | undefined)=>axis ? axis.join("° to ")+"°" : "unspecified";
  const scale=scanScale(settings), period=60/Math.abs(rpm)*scale;
  let showsScanChecks=false;
  if (images && (horizontal || vertical)) {
    const {bearings,elevation}=sensorRanges(h,v);
    // Loop only when both antenna and scan phase return to their starting positions.
    const cycle=scale>0.001 && [1,2,3,4].find(turns=>Math.abs(turns/scale-Math.round(turns/scale))<1e-7);
    showsScanChecks=!!cycle && period>=0.5 && cycle/scale<=8;
    const turns=showsScanChecks ? cycle : 1, frames=turns===1 ? 16 : 24;
    const pulses=showsScanChecks ? Math.round(turns/scale) : 0;
    const checkFrames=new Set(Array.from({length:pulses},(_,n)=>(frames/4+Math.round(n*frames/pulses))%frames));
    const scanColors={bearing:0xffdf70,elevation:0xfff3bd};
    const iso=rpm ? "![Rotating sensor sweep](data:image/png;base64,"+animatedPng(frames,60000/Math.abs(rpm)*turns/frames,
      i=>isometricFrame(bearings,elevation,undefined,checkFrames.has(i) ? scanColors : sensorArcColors,
        i*360*turns/frames*Math.sign(rpm),108)).toString("base64")+")" :
      isometric(bearings,elevation,undefined,sensorArcColors);
    lines.push("| Bearing · forward ↑ | Elevation · level → | Isometric |\n| --- | --- | --- |\n| "+
      diagram(false,bearings,undefined,sensorArcColors)+" | "+diagram(true,elevation ? [elevation] : [],undefined,sensorArcColors)+" | "+
      iso+" |");
  }
  if (rpm) lines.push(scale<=0.001 ? "Scan timer off for the "+settings.previewSide+" side." :
    (showsScanChecks ? "Gold marks an example contact check every " : "Contact check interval: ")+Number(period.toFixed(3))+
    " s ("+settings.previewSide+", "+scale+"× timing). The mission determines the first check.");
  lines.push("Horizontal view "+label(horizontal)+"  \nVertical view "+label(vertical));
  if (rpm) lines.push("Sweep: "+Math.abs(rpm)+" RPM "+(rpm>0 ? "clockwise" : "counterclockwise")+" viewed from above.");
  return markdown(lines.join("\n\n"));
}

export function arcHover(section:IniSection,images:boolean) {
  const bearing=field(section,"firingarcs")?.value,elevation=field(section,"elevationarc")?.value;
  const rest=field(section,"restangles")?.value;
  const numbers=(s:string)=>s.split(",").map(v=>v.trim() ? Number(v) : NaN);
  const restValues=rest===undefined ? [0,0] : numbers(rest);
  const validRest=restValues.length<=2 && restValues.every(Number.isFinite);
  const [heading,pitch=0]=restValues;
  const validPair=(s:string)=>numbers(s).length===2 && numbers(s).every(Number.isFinite);
  const bearings=bearing?.split("|").every(validPair) ? bearingRanges(bearing) : [];
  const pair=elevation && validPair(elevation) ? angles(elevation) : undefined;
  const rangeText=(s:string)=>s===undefined ? "unspecified" : s.split("|").map(range=>validPair(range) ?
    numbers(range).map(v=>v+"°").join(" to ") : "invalid range").join(" / ");
  const lines=[sectionHeading(section)];
  if (images) {
    const vertical=pair && pair[0]<=pair[1] ? pair : undefined;
    lines.push("| Bearing · bow ↑ | Elevation · level → | Isometric |\n| --- | --- | --- |\n| "+
      diagram(false,bearings,validRest ? heading : undefined)+" | "+
      diagram(true,vertical ? [vertical] : [],validRest ? pitch : undefined)+" | "+
      isometric(bearings,vertical,validRest ? [heading,pitch] : undefined)+" |");
  }
  lines.push("Firing arc "+rangeText(bearing)+"  \nElevation arc "+rangeText(elevation));
  lines.push(validRest ? "**Rest position** "+heading+"° bearing, "+pitch+"° elevation"+(rest===undefined ? " (default)" : "") :
    "**Rest position** invalid value");
  if (images) lines.push("Orange shows the arcs. Blue shows the rest position. The white line points toward the bow in the isometric view.");
  return markdown(lines.join("\n\n"));
}
