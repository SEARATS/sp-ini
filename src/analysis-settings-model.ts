export const analysisPages={codeMods:"Supported Code Mods",missingRules:"Missing Entry Rules"} as const;
export type Page=keyof typeof analysisPages;
export type Scope="user"|"workspace";
export type Levels=Record<string,string>;
export interface SettingGroup {key:string; values:Levels; owned:string[]}
export interface ModRow {id:string;name:string;dll:string;mode:string;owned:boolean}
export interface PageData {scope:Scope;workspace:boolean;groups?:SettingGroup[];mods?:ModRow[]}
export const modes=["auto","on","off"],levels=["off","hint","information","warning","error"];
export function ruleName(key:string,raw:string) {
  const parts=raw.split("/").map(s=>s.trim());
  if (parts.length===(key.endsWith(".sections")?1:2) && parts.every(s=>s && !/[\r\n\[\]=]/.test(s))) return parts.join("/");
}
