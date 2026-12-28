import {deckZoneTypes} from "./entity-model";
import {airKeys,booleanKeys,deckFields,linkKeys,stationType,type DeckValues} from "./deck-fields";
import type {TaxiLayout} from "./taxiways";

export const fieldLabel=(key:string)=>key.replace(/^FlightDeck_/,"").replaceAll("_"," ").replace(/([a-z])([A-Z])/g,"$1 $2");
const options={Type:[...deckZoneTypes],ArmorType:["None","Minor","Moderate","Heavy"]};
const aircraft=["Plane","STOL","VTOL","Helicopter"];
const defaults:Record<string,string>={Rate:"2.5",MaxSeaState:"4",Type:"Deck",AllowedType:"Plane",ArmorType:"None"};
const numberKey=/Capacity$|Count$|Slots$|Delay$|Interval$|Velocity$|Speed$|State$|Time$|Separation$|Distance$|Length(Large)?$|Duration$|Rotation$|Ascend$|Integrity$|CurveKeys$/;

export function deckProperties(body:HTMLElement,layout:TaxiLayout,kind:keyof typeof deckFields,values:DeckValues,
  update:(value:DeckValues)=>void,open:Set<string>) {
  const groups=deckFields[kind],remaining=new Set(Object.keys(values).filter(k=>!airKeys.includes(k)));
  function set(key:string,value?:string) {
    const next={...values};
    if (value===undefined) delete next[key];
    else next[key]=value;
    update(next);
  }
  function group(title:string,keys:string[]) {
    const id=kind+"."+title;
    const block=document.createElement("details");
    block.open=open.has(id);
    block.ontoggle=()=>{if (block.isConnected) block.open?open.add(id):open.delete(id);};
    const summary=document.createElement("summary");summary.textContent=title;
    block.append(summary);body.append(block);
    const missing:string[]=[];
    for (const key of keys) {
      remaining.delete(key);
      if (!Object.hasOwn(values,key)) {missing.push(key);continue;}
      const value=values[key],label=fieldLabel(key),row=document.createElement("div");
      row.className="deck-row";block.append(row);
      const title=document.createElement("label");
      title.textContent=label;title.title=key;row.append(title);
      const target=linkKeys[key];
      if (booleanKeys.has(key) || /^(true|false)$/i.test(value)) {
        const box=document.createElement("input");box.type="checkbox";box.checked=/^true$/i.test(value);
        box.onchange=()=>set(key,box.checked?"True":"False");title.prepend(box);title.className="deck-check";
      } else if (key==="AllowedType" || target && key!=="ParkingElevator") {
        const list=document.createElement("div");list.className="deck-choices";title.append(list);
        const active=value.split(",").map(v=>v.trim()).filter(Boolean);
        const items=target ? layout.nodes.filter(n=>stationType(n.name)===target).map(n=>n.name.match(/\d+$/)[0]):aircraft;
        for (const item of new Set([...items,...active])) {
          const b=document.createElement("button");b.textContent=item;b.title=target?target+item:item;
          const on=active.includes(item);b.setAttribute("aria-pressed",String(on));
          b.onclick=e=>{
            e.preventDefault();
            const ids=on?active.filter(i=>i!==item):[...active,item];
            if (ids.length || key!=="AllowedType") set(key,ids.length?ids.join(","):undefined);
          };
          list.append(b);
        }
        if (!list.childElementCount) list.textContent="Create a "+fieldLabel(target)+" first.";
      } else if (options[key] || key==="ParkingElevator") {
        const choices:string[]=options[key]??layout.nodes.filter(n=>stationType(n.name)==="Elevator").map(n=>n.name.match(/\d+$/)[0]);
        const select=document.createElement("select");
        for (const choice of new Set([...choices,value])) select.add(new Option(choice,choice));
        select.value=value;select.onchange=()=>set(key,select.value);title.append(select);
      } else {
        const input=document.createElement("input");
        if (numberKey.test(key) && key!=="FlightDeck_AmmoCapacity" && (!value || Number.isFinite(Number(value)))) {
          input.type="number";input.step="any";
        }
        input.value=value;input.onchange=()=>set(key,input.value.trim());title.append(input);
      }
      if (key!=="Type" && key!=="AllowedType") {
        const del=document.createElement("button");del.title="Remove "+label;
        del.setAttribute("aria-label",del.title);del.className="codicon codicon-trash";
        del.onclick=()=>set(key);row.append(del);
      }
    }
    if (missing.length) {
      const add=document.createElement("select");
      add.setAttribute("aria-label","Add "+title+" property");
      add.add(new Option("+ Add property…",""));
      for (const key of missing) add.add(new Option(fieldLabel(key),key));
      add.onchange=()=>{
        const k=add.value;
        if (!k) return;
        open.add(id);
        set(k,defaults[k]??(booleanKeys.has(k)?"True":""));
      };
      block.append(add);
    }
  }
  for (const [name,fields] of Object.entries(groups)) group(name,layout.helicopter&&kind==="HIFR"?["Enabled","MaxSeaState"]:fields.split(" "));
  if (kind==="FlightDeck") {
    const countKey="FlightDeck_NumberOfAccountableAmmunitionCategories";
    const count=Number(values[countKey]??0);
    if (Number.isInteger(count) && count>=0 && count<=Object.keys(values).length) {
      const key=(i:number)=>"FlightDeck_AccountableAmmunitionCategory_"+i;
      remaining.delete(countKey);
      group("Ammunition",Array.from({length:count},(_,i)=>key(i+1)));
      const section=body.lastElementChild;
      for (const b of section.querySelectorAll("button.codicon-trash")) b.remove();
      const change=(amount:number)=>{
        const next={...values,[countKey]:String(count+amount)};
        if (amount>0) next[key(count+1)]="";
        else delete next[key(count)];
        open.add(kind+".Ammunition");update(next);
      };
      for (const [text,delta] of [["+ Category",1],["Remove last",-1]] as const) {
        const b=document.createElement("button");b.textContent=text;b.disabled=delta<0&&!count;b.onclick=()=>change(delta);section.append(b);
      }
    }
  }
  if (remaining.size) group("Other properties",[...remaining]);
}
