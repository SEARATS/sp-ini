import {field,parse} from "./ini";

export const sideDelays={Off:0,QuarterTime:0.25,HalfTime:0.5,Full:1};
export interface GameSettings {
  reactionTimeScale:number; observeScanRate:boolean;
  playerReactionTime:keyof typeof sideDelays; hostileReactionTime:keyof typeof sideDelays;
  previewSide:"player"|"hostile"; previewPlaybackSpeed:number;
}
export const manualDefaults:GameSettings={reactionTimeScale:1,observeScanRate:true,playerReactionTime:"Full",
  hostileReactionTime:"Full",previewSide:"player",previewPlaybackSpeed:1};

export function readGameSettings(manual:GameSettings,config?:string,user?:string):GameSettings {
  const settings={...manual};
  if (config!==undefined) {
    const realism=parse(config).sections.find(s=>s.name.toLowerCase()==="realism");
    const raw=field(realism,"reactiontimescale")?.value.toLowerCase() || "realistic";
    const presets:Record<string,number>={off:0,instant:0,fast:0.5,reduced:0.5,realistic:1,normal:1,deliberate:1.5,slow:1.5,sluggish:2,veryslow:2};
    settings.reactionTimeScale=Number.isFinite(Number(raw)) ? Math.max(0,Math.min(2,Number(raw))) : presets[raw] ?? 1;
    settings.observeScanRate=!/^(off|false|0|no)$/i.test(field(realism,"observescanrate")?.value ?? "");
  }
  if (user!==undefined) {
    const sections=parse(user).sections, options=sections.find(s=>s.name.toLowerCase()==="options");
    const mode=(key:string)=>Object.keys(sideDelays).find(m=>m.toLowerCase()===field(options,key)?.value.toLowerCase()) as keyof typeof sideDelays;
    settings.playerReactionTime=mode("playeroodaloop") ?? "Off";
    settings.hostileReactionTime=mode("hostileoodaloop") ?? "Off";
  }
  return settings;
}

export function scanScale(settings:GameSettings) {
  const side=settings.previewSide==="hostile" ? settings.hostileReactionTime : settings.playerReactionTime;
  return settings.observeScanRate ? settings.reactionTimeScale*sideDelays[side] : 0;
}
