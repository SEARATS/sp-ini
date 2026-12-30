import {parse,field,unitKind} from "./ini";

export const shotLimits={
  yaw:[35,-360,360], pitch:[12,-89,89], distance:[300,1,100000], fov:[42,5,120],
  right:[0,-100000,100000], up:[10,-100000,100000], forward:[0,-100000,100000],
  variant:[0,0,2147483647]
};
export type ShotView={name:string;unit:string;aspect:number} & Record<keyof typeof shotLimits,number>;

// Read just the camera fields. Keep editing usable while a section is incomplete.
// The CLI validates the whole batch before it can affect the game.
export function screenshotViews(text:string) {
  const views:ShotView[]=[];
  if (!/^\s*\[Screenshot\./im.test(text)) return {views,standalone:false};
  const doc=parse(text);
  const defaults=doc.sections.find(s=>/^ScreenshotDefaults$/i.test(s.name));
  const standalone=!doc.sections.some(s=>/^(models|submodels|colliders)$/i.test(s.name) ||
    unitKind(s) || /^general$/i.test(s.name) && field(s,"unittype")) &&
    !doc.modifiers.some(m=>/^(copy|alias|extend|prepend)$/.test(m.name));
  for (const section of doc.sections) {
    const name=/^Screenshot\.([\w-]{1,64})$/i.exec(section.name)?.[1];
    if (!name || views.length===128) continue;
    const read=(key:string)=>(field(section,key) ?? field(defaults,key))?.value.trim();
    const unit=read("unit");
    if (!unit || unit.length>180 || /[\/\\:\[\]\x00-\x1f]|\.ini$/i.test(unit)) continue;
    const frame=/^(\d{1,5}):(\d{1,5})$/.exec(read("frame") ?? "16:10");
    const aspect=frame && Number(frame[1])/Number(frame[2]);
    if (!(aspect>=0.25 && aspect<=4)) continue;
    const view={name,unit,aspect} as ShotView;
    const valid=(Object.keys(shotLimits) as (keyof typeof shotLimits)[]).every(key=>{
      const [fallback,min,max]=shotLimits[key], raw=read(key);
      const value=raw===undefined ? fallback : raw ? Number(raw) : NaN;
      if (!(value>=min && value<=max) || key==="variant" && !Number.isInteger(value)) return false;
      view[key]=value;
      return true;
    });
    if (valid) views.push(view);
  }
  return {views,standalone};
}

export type CameraField=Exclude<keyof typeof shotLimits,"variant">;

/** Override only the fields touched on this camera. Keep defaults, comments
 * and unrelated CLI settings exactly as the author wrote them. */
export function cameraEdits(text:string,name:string,values:Partial<Record<CameraField,number>>) {
  const plan=screenshotViews(text);
  const view=plan.views.find(v=>v.name===name);
  const doc=parse(text);
  const matches=doc.sections.filter(s=>s.name.toLowerCase()===("Screenshot."+name).toLowerCase());
  if(!view||!plan.standalone||matches.length!==1)throw Error("Choose a unique camera in a standalone screenshot plan.");
  const section=matches[0],additions:string[]=[];
  const edits:{line:number;start:number;length:number;value:string}[]=[];
  for(const [key,value] of Object.entries(values)){
    if(key==="variant"||!Object.hasOwn(shotLimits,key))throw Error("Unknown camera field.");
    const [,min,max]=shotLimits[key];
    if(!Number.isFinite(value)||value<min||value>max)throw Error("Invalid camera value for "+key+".");
    if(view[key]===value)continue;
    const keys=section.keys.filter(k=>k.name.toLowerCase()===key);
    if(keys.length>1)throw Error("Resolve the duplicate "+key+" in source first.");
    if(keys.length){
      const k=keys[0];
      edits.push({line:k.line,start:k.valueStart,length:k.value.length,value:String(value)});
    }else additions.push(key[0].toUpperCase()+key.slice(1)+"="+value);
  }
  if(additions.length){
    const eol=text.match(/\r\n|\r|\n/)?.[0]??"\n";
    const line=section.line;
    edits.push({line,start:doc.lines[line].length,length:0,value:eol+additions.join(eol)});
  }
  return edits;
}

export function shotUnits(views:ShotView[]) {
  return [...new Map(views.map(v=>[v.unit.toLowerCase(),v.unit])).values()];
}

export function unitCameras(views:ShotView[],unit:string) {
  return views.filter(v=>v.unit.toLowerCase()===unit?.toLowerCase());
}
