import {element,button} from "./list-controls";
import {flightParts} from "./campaign-config";

// A flight's slot number is part of its key. Keep gaps and move the optional
// type restriction with the rule, even if the source has mixed key casing.
export function flightList(kind:"Air"|"Helicopter",values:Record<string,string>,locked:boolean,record:(key:string,value:string)=>void) {
  const root=element("div","","wide flights"),head=element("div","","list-head"),rows=element("div");
  const title=kind+" tasking flights",prefix="TaskForceMode"+kind+"TaskingFlight";
  const count=element("span","","var-count"),names=new Map(Object.keys(values).map(k=>[k.toLowerCase(),k]));
  root.dataset.key=title+" "+prefix+" AllowedUnitTypes";root.ariaLabel=title;root.setAttribute("role","group");
  head.append(element("strong",title),count);
  root.append(head,rows);
  const slots=Array.from({length:32},(_,i)=>{
    const name=prefix+(i+1),key=names.get(name.toLowerCase())??name;
    const units=names.get(name.toLowerCase()+"_allowedunittypes")??name+"_AllowedUnitTypes";
    return {number:i+1,key,units,rule:values[key]??"",allowed:values[units]??""};
  });
  type Slot=typeof slots[number];
  const active=(s:Slot)=>!!(s.rule||s.allowed);
  function write(s:Slot,rule:string,allowed:string) {
    s.rule=rule;s.allowed=allowed;
    record(s.key,rule);record(s.units,allowed);
  }
  const add=button("Add flight",()=>{
    const slot=slots.find(s=>!active(s));
    if(!slot)return;
    const id=(kind==="Air"?"Flight":"Helo")+slot.number;
    write(slot,id+"|"+id+"|1|Default","");
    render();
    const input=rows.querySelector<HTMLInputElement>('[data-slot="'+slot.number+'"] input');
    input.focus();input.select();
  });
  add.ariaLabel="Add "+kind.toLowerCase()+" tasking flight";
  if(!locked)head.append(add);
  function render() {
    const flights=slots.filter(active);
    rows.replaceChildren();rows.hidden=!flights.length;
    count.textContent=String(flights.length);add.disabled=flights.length>=slots.length;
    flights.forEach((slot,i)=>{
      const row=element("div","","flight"),bar=element("div","","flight-tools");
      const label="Flight "+slot.number;
      row.dataset.slot=String(slot.number);bar.append(element("strong",label));row.append(bar);rows.append(row);
      function move(other:Slot) {
        const {rule,allowed}=slot;
        write(slot,other.rule,other.allowed);write(other,rule,allowed);render();
      }
      if(!locked) {
        const up=button("Move "+label+" up",()=>move(flights[i-1]),"chevron-up");
        const down=button("Move "+label+" down",()=>move(flights[i+1]),"chevron-down");
        up.disabled=!i;down.disabled=i===flights.length-1;
        bar.append(up,down,button("Remove "+label,()=>{write(slot,"","");render();},"trash"));
      }
      const {fields:parts,encode}=flightParts(slot.rule);
      function field(caption:string,value:string,update:(next:string)=>void,hint="",numeric=false) {
        const labelEl=element("label",caption),input=element("input");
        labelEl.append(input);row.append(labelEl);
        input.value=value;input.disabled=locked;input.placeholder=hint;
        input.ariaLabel=label+" "+caption;input.title=hint||caption;
        if(numeric){input.type="number";input.step=input.min="1";input.max="2147483647";input.required=true;}
        else input.pattern="[^\\|]*";
        input.oninput=()=>update(input.value);
        return input;
      }
      const sync=()=>write(slot,encode(),slot.allowed);
      field("Role ID",parts[0],value=>{parts[0]=value;sync();},"Matches the scenario role").required=true;
      field("Display name",parts[1],value=>{parts[1]=value;sync();});
      field("Slots",parts[3],value=>{parts[3]=value;sync();},"Aircraft required",true);
      const hint="Any · separate with / or ,";
      field("Unit roles",parts[2],value=>{parts[2]=value;sync();},hint);
      field("Loadouts",parts[4],value=>{parts[4]=value;sync();},hint);
      field("Allowed unit types",slot.allowed,value=>write(slot,slot.rule,value),hint);
    });
  }
  render();
  return root;
}
