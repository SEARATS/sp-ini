import {find,get,type Change,type Scenario} from "./scenario";
import type {IniSection} from "./ini";
import {readWing,type Wing} from "./scenario-placement";
import type {UnitInfo} from "./scenario-details";

export type Store={section:string;key:string;ammo:string;count:number;loaded:boolean;mount:string};
export type Ring={name:string;title?:string;category:string;nm:number;min?:number;source:string};
export type Munition={id:string;title:string;targets:string[];knots?:number;min?:number;max?:number};
export type Equipment={munitions?:Munition[];ammunition?:string[];wing:Wing[];stores:Store[];rings:Ring[]};
export type Task=Wing&{loadout:string;tail:string[]};
export function readyTasks(s:IniSection):Task[] {
  return s.keys.filter(k=>/^FlightDeck_ReadyUpTask\d+$/i.test(k.name)).map(k=>{
    const [type,squadron,loadout,n,...tail]=k.value.split(",");
    return {type,squadron,loadout,count:Number(n),tail};
  });
}
const equal=(x:string,y:string)=>x?.toLowerCase()===y?.toLowerCase();
// Some scenarios use Default for a ship with just one squadron of that type.
// Keep the authored token on save and charge both spellings to the same pool.
export function wingSlot(wing:Wing[],task:Task) {
  const slots=wing.filter(a=>equal(a.type,task.type));
  return slots.find(a=>equal(a.squadron,task.squadron))??
    (equal(task.squadron,"Default")&&slots.length===1?slots[0]:undefined);
}
export function readyChanges(s:IniSection,tasks:Task[],wing:Wing[],catalog:Map<string,UnitInfo>) {
  const changes:Change[]=[],seen=new Map<Wing,number>(),original=readyTasks(s);
  for(const [i,t] of tasks.entries()){
    const slot=wingSlot(wing,t);
    if(!slot)throw Error(t.type+" "+t.squadron+" is not on board.");
    if(!Number.isSafeInteger(t.count)||t.count<1)throw Error("Use a positive aircraft count.");
    const n=(seen.get(slot)??0)+t.count;
    if(n>slot.count)throw Error(t.type+" "+t.squadron+" has "+slot.count+" aircraft. Tasks require "+n+".");
    seen.set(slot,n);
    const loads=catalog.get(t.type.toLowerCase())?.loadouts;
    // Keep authored loadouts absent from the index (e.g. Armilla Patrol's Ferry).
    const authored=original.some(a=>equal(a.type,t.type)&&equal(a.loadout,t.loadout));
    if(!t.loadout||!authored&&loads?.length&&!loads.some(l=>equal(l,t.loadout))&&!equal(t.loadout,"Default"))
      throw Error("Check "+t.type+" loadout.");
    changes.push({section:s.name,key:"FlightDeck_ReadyUpTask"+(i+1),value:[t.type,t.squadron,t.loadout,t.count,...t.tail].join(",")});
  }
  for(const k of s.keys)if(/^FlightDeck_ReadyUpTask\d+$/i.test(k.name)&&!changes.some(c=>equal(c.key,k.name)))changes.push({section:s.name,key:k.name,value:null});
  changes.push({section:s.name,key:"FlightDeck_ReadyUpTasks",value:String(tasks.length)});
  return changes;
}
export function storeChanges(doc:Scenario,store:Store,ammo:string,count:number) {
  if(!/^[\w.-]+$/.test(ammo)||!Number.isInteger(count)||count<0)throw Error("Check ammunition and count.");
  const {section,key,loaded}=store;
  const changes:Change[]=[];
  const set=(key:string,value:string,base:string)=>{
    const s=find(doc,section),current=s&&get(s,key);
    if((current??base)!==value||current!==undefined&&value===base)changes.push({section,key,value:value===base?null:value});
  };
  if(loaded)set(key,ammo+","+count,store.ammo+","+store.count);
  else {set(key,ammo,store.ammo);set(key+"_Count",String(count),String(store.count));}
  return changes;
}
export function carried(unit:IniSection,wing:Wing[]) {
  return /^true$/i.test(get(unit,"CustomAirGroup"))?readWing(unit):wing;
}
