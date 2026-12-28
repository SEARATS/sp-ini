import {type Flight,type Pair,type Formation,skills} from "./campaign-waves";
import type {UnitInfo} from "./scenario-details";

export function node<K extends keyof HTMLElementTagNameMap>(tag:K,text="",cls="") {
  const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
}
export function action(label:string,run:()=>void,icon="",compact=false) {
  const b=node("button",compact?"":label);b.type="button";b.title=label;b.setAttribute("aria-label",label);
  if(icon)b.prepend(node("span","","codicon codicon-"+icon));
  b.onclick=run;return b;
}
export function field(label:string,control:HTMLElement) {
  const wrap=node("label","","wave-field");wrap.append(node("span",label),control);return wrap;
}
export function menu(values:[string,string][],value:string,change:(value:string)=>void) {
  const select=node("select");
  if(value&&!values.some(([k])=>k===value))values.push([value,value]);
  for(const [key,title] of values)select.add(new Option(title,key));
  select.value=value;select.onchange=()=>change(select.value);return select;
}
export function check(title:string,on:boolean,change:(on:boolean)=>void) {
  const label=node("label","","check"),input=node("input");input.type="checkbox";input.checked=on;
  input.onchange=()=>change(input.checked);label.append(input,title);return label;
}
export function popup(title:string,accept:()=>void) {
  const dialog=node("dialog","","wave-dialog"),head=node("div","","bar"),body=node("div","","wave-form");
  const footer=node("footer"),error=node("span","","warning"),apply=action("Apply",accept);
  head.append(node("strong",title),action("Close",()=>dialog.close(),"close",true));apply.className="primary";
  footer.append(error,action("Cancel",()=>dialog.close()),apply);dialog.append(head,body,footer);
  dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
  return {body,dialog,error,apply};
}

export function formationForm(original:Formation,units:Map<string,UnitInfo>,levels:string[],save:(preset:Formation)=>void) {
  const p:Formation=original?structuredClone(original):{id:"",name:"",ships:[],detach:[],aircraft:[],flagship:"",errors:[]};
  const form=popup(original?.id?"Edit preset · "+p.id:"New formation preset",()=>save(p));
  const {body}=form;
  function input(value:string,change:(v:string)=>void,hint="") {
    const box=node("input");box.value=value;box.placeholder=hint;box.oninput=()=>change(box.value.trim());return box;
  }
  const id=input(p.id,v=>p.id=v,"e.g. escort_01");id.disabled=!!original?.id;
  const top=node("div","","wave-grid"),rows=node("div"),catalogs=node("div");
  body.append(top,rows,catalogs);
  const ships=node("datalist"),air=node("datalist");ships.id="wave-vessels";air.id="wave-aircraft";
  catalogs.append(ships,air);
  function fillCatalog() {
    ships.replaceChildren();air.replaceChildren();
    for(const u of units.values()) {
      const list=u.kinds.some(k=>["aircraft","helicopter"].includes(k))?air:u.kinds.some(k=>["vessel","submarine"].includes(k))?ships:null;
      list?.append(new Option(u.title||u.name,u.name));
    }
  }
  fillCatalog();
  form.dialog.addEventListener("catalog",()=>{fillCatalog();draw();});
  function difficulty(row:{difficulties:string}) {
    const group=node("div","","wave-checks"),values=row.difficulties.split(",").map(s=>s.trim()).filter(Boolean);
    const all=check("All",!values.length,()=>{row.difficulties="";fill();});
    function fill() {
      group.replaceChildren(node("small","Difficulty"),all);
      all.querySelector("input").checked=!row.difficulties;
      for(const d of new Set([...levels,...values.filter(v=>!levels.some(l=>l.toLowerCase()===v.toLowerCase()))])) {
        group.append(check(d,row.difficulties.split(",").some(v=>v.trim().toLowerCase()===d.toLowerCase()),on=>{
          const next=row.difficulties.split(",").map(v=>v.trim()).filter(v=>v&&v.toLowerCase()!==d.toLowerCase());
          if(on)next.push(d);row.difficulties=next.join(",");fill();
        }));
      }
    }
    fill();return group;
  }
  function identity(row:Pair,plane:boolean,remove:()=>void) {
    const line=node("div","","wave-grid"),unit=input(row.unit,v=>{row.unit=v;variants();},"Name or ID");
    unit.onchange=()=>{
      const list=line.parentElement.querySelector("datalist");
      if(list)list.replaceChildren(...(units.get(row.unit.toLowerCase())?.loadouts??[]).map(v=>new Option(v,v)));
    };
    unit.setAttribute("list",plane?air.id:ships.id);
    const ref=node("span");
    function variants() {
      const info=units.get(row.unit.toLowerCase()),refs=Object.entries(info?.variants??{});
      const select=refs.length?menu([["","Default"],...refs.map(([k,v]):[string,string]=>[k.toLowerCase()===row.variant.toLowerCase()?row.variant:k.replace(/^(squadron|variant)/,s=>s[0].toUpperCase()+s.slice(1)),v+" · "+k])],row.variant,v=>row.variant=v)
        :input(row.variant,v=>row.variant=v,plane?"Squadron1":"Default");
      ref.replaceChildren(field(plane?"Squadron":"Variant",select));
    }
    variants();line.append(field(plane?"Aircraft":"Vessel",unit),ref);
    if(plane) {
      const flight=row as Flight,count=input(flight.count,v=>flight.count=v);count.type="number";count.min="1";
      line.append(field("Count",count));
    }
    line.append(action(plane?"Remove flight":"Remove vessel",remove,"trash",true));
    return line;
  }
  function collection<T>(parent:HTMLElement,title:string,items:T[],newItem:()=>T,render:(box:HTMLElement,item:T,remove:()=>void,i:number)=>void) {
    const group=node("section"),head=node("div","","wave-line");
    head.append(node("strong",title+" · "+items.length),action("Add",()=>{items.push(newItem());draw();},"add"));
    group.append(head);parent.append(group);
    items.forEach((item,i)=>{
      const box=node("div","","wave-item");
      render(box,item,()=>{items.splice(i,1);draw();},i);group.append(box);
    });
  }
  function flights(parent:HTMLElement,title:string,list:Flight[]) {
    collection(parent,title,list,()=>({unit:"",variant:"Squadron1",count:"1",difficulties:""}),(box,r,remove)=>{
      box.append(identity(r,true,remove),difficulty(r));
    });
  }
  function draw() {
    const flagship=menu([["","Automatic"],...p.ships.map((s,i):[string,string]=>[String(i+1),"#"+(i+1)+" "+s.unit])],p.flagship,v=>p.flagship=v);
    top.replaceChildren(field("Preset ID",id),field("Flagship station",flagship));rows.replaceChildren();
    collection(rows,"Ships",p.ships,()=>({unit:"",variant:"",aircraft:[],difficulties:"",offset:"",loadout:"",crew:""}),(box,s,remove,i)=>{
      box.append(node("small","Station "+(i+1)),identity(s,false,()=>{
        if(+p.flagship===i+1)p.flagship="";else if(+p.flagship>i+1)p.flagship=String(+p.flagship-1);
        remove();
      }));
      const line=node("div","","wave-grid"),loadout=input(s.loadout,v=>s.loadout=v,"Default");
      const options=node("datalist");options.id="wave-loadout-"+i;loadout.setAttribute("list",options.id);
      for(const v of units.get(s.unit.toLowerCase())?.loadouts??[])options.append(new Option(v,v));
      const offset=node("div","","wave-offset"),xy=s.offset.split(",");
      for(const index of [0,1]) {
        const box=input(xy[index]??"",v=>{xy[index]=v;s.offset=xy.some(Boolean)?(xy[0]||"0")+","+(xy[1]||"0"):"";},index?"Z":"X");
        box.type="number";box.step="any";box.setAttribute("aria-label",index?"Z offset":"X offset");offset.append(box);
      }
      line.append(field("Loadout",loadout),options,field("Crew",menu([["","Default"],...skills.map((v):[string,string]=>[v,v])],s.crew,v=>s.crew=v)),field("Offset (NM)",offset));
      box.append(line,difficulty(s));flights(box,"Embarked aircraft",s.aircraft);
    });
    flights(rows,"Independent aircraft",p.aircraft);
    collection(rows,"Detachments",p.detach,()=>({unit:"",variant:"Default"}),(box,row,remove)=>box.append(identity(row,false,remove)));
  }
  draw();return form;
}
