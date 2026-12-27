import type {IniSection} from "./ini";
import {geo,get,position,type Point} from "./scenario";
import type {Bounds} from "./scenario-bounds";
import type {Mark} from "./scenario-map";
import {poiKinds,pointOfInterest,type Poi,type PoiKind,type ScenarioMap} from "./scenario-poi";
import {detailView} from "./editor-hover";

export function poiMark(p:Poi,section?:IniSection,layer?:string):Mark {
  return {lat:p.lat,lon:p.lon,section:section??{name:p.name,line:0,start:0,keys:[]},key:"Location",
    label:p.title,poi:p,layer};
}
export function poiTip(p:Poi,file?:string) {
  return detailView({title:p.title,subtitle:p.kinds.join(" · "),rows:[
    ["ID",p.name!==p.title?p.name:""],["Nation",p.nation],["Role",p.role],["Location",geo(p)]
  ].filter((row):row is [string,string]=>!!row[1]),note:file});
}

export function mapLayers(parent:HTMLElement,post:(message:unknown)=>void,draw:()=>void) {
  const panel=document.createElement("div");
  panel.className="map-layers";panel.hidden=true;parent.append(panel);
  const visibility=new Map<string,boolean>();
  let data:ScenarioMap,current:string;
  let marks:Mark[]=[];
  function update(bounds?:Bounds,local?:IniSection[]) {
    const scroll=panel.scrollTop;
    panel.replaceChildren();marks=[];
    if(!data)return;
    const label=document.createElement("label");
    label.textContent="Map source";
    const list=document.createElement("select");list.ariaLabel="Map source";
    for(const s of data.sources)list.add(new Option(s.name,s.id,false,s.id===data.source));
    list.onchange=()=>post({type:"map",source:list.value});
    label.append(list);panel.append(label);
    const note=document.createElement("p");
    note.textContent=data.warning||(bounds?"Points inside scenario bounds":"Points of interest");
    panel.append(note);
    const own=data.layers.find(l=>l.uri===current);
    const seen=new Set<string>();
    // A local extension shadows the same ID in its target, never unrelated layers.
    const key=(target:string,name:string)=>target+"\n"+name.toLowerCase();
    if(own&&local)for(const s of local)seen.add(key(own.target,s.name));
    for(const l of [...data.layers].sort((a,b)=>Number(a.vanilla)-Number(b.vanilla)||Number(b.enabled)-Number(a.enabled)||a.file.localeCompare(b.file))) {
      const row=document.createElement("div");row.className="row";
      const label=document.createElement("label");
      const check=document.createElement("input");check.type="checkbox";
      const active=l.uri===current;
      check.checked=active||(visibility.get(l.uri)??l.enabled);check.disabled=active;
      check.onchange=()=>{visibility.set(l.uri,check.checked);update(bounds,local);draw();};
      const points=l.points.filter(p=>!bounds||bounds.contains(p));
      label.append(check,document.createTextNode(l.file.split("/").at(-1)));
      label.title=l.file+(l.vanilla?" · Vanilla":"")+(active?" · Editing":"");
      const count=document.createElement("small");
      count.textContent=String(active?local?.filter(s=>position(get(s,"Location"))).length:points.length);
      row.append(label,count);
      function action(icon:string,title:string,type:string) {
        const button=document.createElement("button");
        button.className="codicon codicon-"+icon;button.ariaLabel=button.title=title;
        button.onclick=()=>{panel.hidden=true;post({type,uri:l.uri});};
        row.append(button);
      }
      if(l.vanilla)action("new-file","Extend "+l.file+" in a local mod","extendLayer");
      if(!active)action("go-to-file","Open "+l.file,"openLayer");
      panel.append(row);
      if(active||!check.checked)continue;
      for(const p of points) {
        const id=key(l.target,p.name);
        if(seen.has(id))continue;
        seen.add(id);
        marks.push(poiMark(p,undefined,l.uri));
      }
    }
    panel.scrollTop=scroll;
  }
  return {panel,update,get marks(){return marks;},
    receive(value:ScenarioMap,uri:string){data=value;current=uri;},
    get name(){return data?.sources.find(s=>s.id===data.source)?.name;},
    get own(){return data?.layers.find(l=>l.uri===current);},
    layer:(uri:string)=>data?.layers.find(l=>l.uri===uri)};
}

export function locationFields(parent:HTMLElement,value:string,locked:boolean,change:(location:string)=>void) {
  const row=document.createElement("div");row.className="row poi-location";
  const parts=(value||",").split(",").map(s=>s.trim());
  for(const [i,name] of ["Latitude","Longitude"].entries()) {
    const label=document.createElement("label");label.textContent=name;
    const input=document.createElement("input");
    input.type="number";input.step="any";input.min=i?"-180":"-90";input.max=i?"180":"90";input.required=true;
    input.value=parts[i]??"";input.disabled=locked;
    input.oninput=()=>{parts[i]=input.value;change(parts.join(","));};
    label.append(input);row.append(label);
  }
  parent.append(row);
}

export function poiProperties(box:HTMLElement,s:IniSection,kind:PoiKind,current:(key:string)=>string,
    stage:(key:string,value:string)=>void,locked:boolean,move:(key:string)=>void) {
  const id=document.createElement("p");
  id.textContent=pointOfInterest(s,kind)?.kinds.join(" · ")||kind;
  box.append(id);
  const keys=new Set(s.keys.map(k=>k.name));
  for(const k of ["Location","Nation",...kind==="City"?["ShowAs","Ports","Airports"]:
    kind==="Airport"||kind==="Port"?["Role","Movements","Destinations"]:[]])
    if(get(s,k)===undefined)keys.add(k);
  for(const key of keys) {
    const value=current(key)??"";
    const label=document.createElement("label");
    label.textContent=key.replace(/([a-z])([A-Z])/g,"$1 $2");
    label.className="poi-property";box.append(label);
    if(/^(EgressPoint)?Location$/i.test(key)) {
      const pick=document.createElement("button");
      pick.textContent="Pick on map";pick.disabled=locked;pick.onclick=()=>move(key);
      label.append(pick);
      locationFields(box,value,locked,v=>stage(key,v));
      continue;
    }
    const field=value.length>60?document.createElement("textarea"):document.createElement("input");
    if(field instanceof HTMLInputElement&&/^(showas|role)$/i.test(key)) {
      const options=document.createElement("datalist");options.id="poi-"+key;
      const roles=["Civil","LargeCivil","Military","MediumMilitary","LargeMilitary","AmphibiousLanding","OilTerminal","RearmBase","RepairBase"];
      for(const v of /^role$/i.test(key)?roles:[...poiKinds,"Port,Airport"])options.append(new Option(v,v));
      field.setAttribute("list",options.id);box.append(options);
    }
    field.setAttribute("aria-label",key);field.disabled=locked;field.value=value;
    field.oninput=()=>stage(key,field.value);
    box.append(field);
  }
}

export function movedPoi(raw:string,target:Point) {
  const parts=raw?.split(",");
  return geo(target)+(parts?.length===3?","+parts[2]:"");
}
