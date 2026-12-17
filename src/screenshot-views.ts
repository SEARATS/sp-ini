import {parse,field,unitSection} from "./ini";

const limits={
  yaw:[35,-360,360], pitch:[12,-89,89], distance:[300,1,100000], fov:[42,5,120],
  right:[0,-100000,100000], up:[10,-100000,100000], forward:[0,-100000,100000],
  variant:[0,0,2147483647]
};
export type ShotView={name:string;unit:string;aspect:number} & Record<keyof typeof limits,number>;

// Read just the camera fields. Keep editing usable while a section is incomplete.
// The CLI validates the whole batch before it can affect the game.
export function screenshotViews(text:string) {
  const views:ShotView[]=[];
  if (!/^\s*\[Screenshot\./im.test(text)) return {views,standalone:false};
  const doc=parse(text);
  const defaults=doc.sections.find(s=>/^ScreenshotDefaults$/i.test(s.name));
  const standalone=!doc.sections.some(s=>/^(models|submodels|colliders)$/i.test(s.name) ||
    unitSection.test(s.name) || /^general$/i.test(s.name) && field(s,"unittype")) &&
    !doc.modifiers.some(m=>/^(copy|alias|extend|prepend)$/.test(m.name));
  for (const section of doc.sections) {
    const name=/^Screenshot\.([\w-]{1,64})$/i.exec(section.name)?.[1];
    if (!name || views.length===128) continue;
    const read=(key:string)=>(field(section,key) ?? field(defaults,key))?.value.split(/\/\/|;|#/,1)[0].trim();
    const unit=read("unit");
    if (!unit || unit.length>180 || /[\/\\:\[\]\x00-\x1f]|\.ini$/i.test(unit)) continue;
    const frame=/^(\d{1,5}):(\d{1,5})$/.exec(read("frame") ?? "16:10");
    const aspect=frame && Number(frame[1])/Number(frame[2]);
    if (!(aspect>=0.25 && aspect<=4)) continue;
    const view={name,unit,aspect} as ShotView;
    const valid=(Object.keys(limits) as (keyof typeof limits)[]).every(key=>{
      const [fallback,min,max]=limits[key], raw=read(key);
      const value=raw===undefined ? fallback : raw ? Number(raw) : NaN;
      if (!(value>=min && value<=max) || key==="variant" && !Number.isInteger(value)) return false;
      view[key]=value;
      return true;
    });
    if (valid) views.push(view);
  }
  return {views,standalone};
}

export function shotUnits(views:ShotView[]) {
  return [...new Map(views.map(v=>[v.unit.toLowerCase(),v.unit])).values()];
}

export function unitCameras(views:ShotView[],unit:string) {
  return views.filter(v=>v.unit.toLowerCase()===unit?.toLowerCase());
}
