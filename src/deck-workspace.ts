import {point,type Vector} from "./entity-model";
import {refuelPoints,circuitKeys,departureKeys,holdKeys,newStation,routePoints,stationLabels,stationType,stationTypes,type StationType} from "./deck-fields";
import {deckProperties,fieldLabel} from "./deck-properties";
import type {DeckOverlay,Handle} from "./taxi-chart";
import type {TaxiKey,TaxiLayout,TaxiNode} from "./taxiways";

const tabs=["Stations","Taxiways","Air paths","Zones","HIFR","Deck"] as const;
const tabIcons=["location","git-branch","send","layers","plug","settings-gear"];
type Tab=typeof tabs[number];
const extraPoints={LaunchPoint:["HoldPosition"],RecoveryPoint:["ExitPosition"],
  Elevator:["RidePosition","RecoveryPosition","HelicopterRidePosition","HelicopterRecoveryPosition"],TaxiPoint:[]};
const round=(n:number)=>Number(n.toFixed(6));
const coords=(points:Vector[])=>points.map(p=>p.join(",")).join("|");
const mile=27.559496;

// Keep coordinates aligned even when an axis has a sign or more decimals.
export function pointRow(button:HTMLButtonElement,index:number,p:Vector) {
  button.className="deck-point";
  button.title=(index+1)+" · "+p.join(", ");
  button.setAttribute("aria-label","Point "+(index+1)+", X "+p[0]+", Y "+p[1]+", Z "+p[2]);
  for (const v of [index+1,...p]) {
    const cell=document.createElement("span");
    cell.textContent=String(v);button.append(cell);
  }
}

export function deckTools(panel:HTMLElement,get:()=>TaxiLayout,plan:Vector[],focus:string,
  change:(fn:()=>void)=>void,refresh:()=>void,fit:()=>void,goPath:(name:string)=>void) {
  const body=panel.querySelector<HTMLElement>(".taxi-body"),nav=panel.querySelector("nav");
  const open=new Set<string>(["HIFR.Refuelling","LaunchPoint.Aircraft","RecoveryPoint.Aircraft","Elevator.Operations","TaxiPoint.Parking","FlightDeck.Operations","DeckZone.Zone"]);
  const handles=get().helicopter?["Connection"]:refuelPoints;
  let tab:Tab=get().newDeck&&get().hifr?"HIFR":get().newDeck?"Deck":focus==="hifr"?"HIFR":focus?.startsWith("deckzone")?"Zones":focus?.startsWith("taxipath")?"Taxiways":"Stations";
  let name=get().nodes.find(n=>n.name.toLowerCase()===focus)?.name;
  let key:TaxiKey,zone=Math.max(0,get().zones.findIndex(z=>z.name.toLowerCase()===focus)),index=0;
  let airOwner="",airKey=holdKeys[0],adding:StationType|"point"|"zone",copy:TaxiNode,polygon:Vector[]=[];
  let type:StationType="LaunchPoint",together=false;
  const station=()=>get().nodes.find(n=>n.name===name);
  const currentZone=()=>get().zones[zone];
  const owner=()=>get().nodes.find(n=>n.name===airOwner);
  const props=()=>owner()?.settings??get().settings;
  const initial=()=>departureKeys.includes(airKey);
  const height=()=>station()?.positions[key]?.[1]??get().nodes.find(n=>stationType(n.name)==="LaunchPoint")?.positions.Position[1]??0;
  function selectStation(n:TaxiNode,k?:TaxiKey) {
    name=n?.name;
    if (!n) return;
    type=stationType(name);
    key=k??(n.positions.Position?"Position":n.positions.SpawnPosition?"SpawnPosition":"RidePosition");
  }
  function sync() {
    const l=get();
    if (!station()) selectStation(l.nodes.find(n=>stationType(n.name)==="LaunchPoint")??l.nodes[0]);
    else if (!station().positions[key]) selectStation(station());
    if (!currentZone()) zone=0;
    if (airOwner && !owner()) {airOwner="";airKey=holdKeys[0];}
  }
  sync();
  function points():Vector[] {
    if (tab==="Zones") return adding==="zone"?polygon:currentZone()?.points??[];
    if (tab==="HIFR")return get().hifr?handles.map(k=>point(get().hifr[k])??[0,0,0] as Vector):[];
    if (tab!=="Air paths") return [];
    try {return routePoints(props()[airKey]);} catch {return [];}
  }
  function setPoints(list:Vector[]) {
    if (tab==="HIFR") {
      get().hifr[refuelPoints[index]]=list[index].join(",");
    } else if (tab==="Zones") {
      if (adding==="zone") polygon=list;
      else currentZone().points=list;
    } else {
      const data=owner()?(owner().settings??={}):get().settings;
      if (list.length) data[airKey]=coords(list);
      else delete data[airKey];
    }
  }
  function overlay():DeckOverlay {
    if (tab==="Taxiways") return;
    if (tab==="HIFR")return {mode:tab,index,points:points(),labels:handles};
    if (tab==="Zones") return {mode:tab,zone:adding==="zone"?-1:zone,points:points(),index,loop:true};
    if (tab==="Air paths") return {mode:tab,index,loop:holdKeys.includes(airKey),approach:owner()?.positions.Position,
      points:points().map(([x,y,z])=>[x*mile,y,z*mile])};
    return {mode:tab,station:tab==="Stations"?station():undefined};
  }
  function fitPoints(all:boolean) {
    const layer=overlay();
    if(tab==="HIFR")return [...plan,...layer.points];
    if (tab==="Air paths") {
      const p=layer.points;
      return p.length?[...p,layer.approach??[0,0,0] as Vector]:[[-mile*4,0,-mile*4],[mile*4,0,mile*4]] as Vector[];
    }
    if (tab==="Zones" && !all && layer.points.length>=3) return layer.points;
    if (tab==="Stations" && station() && !all) {
      const p=station().positions[key],margin=Math.max(.25,(plan[1]?.[0]-plan[0]?.[0]||1)*.035);
      return [...Object.values(station().positions),[p[0]-margin,0,p[2]-margin],[p[0]+margin,0,p[2]+margin]] as Vector[];
    }
    return [...plan,...get().nodes.flatMap(n=>Object.values(n.positions)),...get().zones.flatMap(z=>z.points)];
  }
  function cancel() {adding=copy=undefined;polygon=[];}
  function switchTab(t:Tab) {
    cancel();tab=t;index=0;body.scrollTop=0;refresh();fit();
  }
  function button(parent:Element,label:string,action:()=>void) {
    const b=document.createElement("button");b.textContent=label;b.onclick=action;parent.append(b);return b;
  }
  const tabButtons=tabs.map((t,i)=>{
    const b=button(nav,"",()=>{if (tab!==t) switchTab(t);});
    if(get().helicopter&&t!=="HIFR")b.hidden=true;
    b.id="deck-tab-"+i;
    b.title=t;
    b.setAttribute("role","tab");
    b.setAttribute("aria-controls",body.id);
    b.setAttribute("aria-label",t);
    const glyph=document.createElement("i"),label=document.createElement("span");
    glyph.className="codicon codicon-"+tabIcons[i];
    glyph.setAttribute("aria-hidden","true");label.textContent=t;b.append(glyph,label);
    return b;
  });
  nav.onkeydown=e=>{
    if(get().helicopter)return;
    const current=tabs.indexOf(tab);
    const next={Home:0,End:tabs.length-1,ArrowLeft:(current+tabs.length-1)%tabs.length,ArrowRight:(current+1)%tabs.length}[e.key];
    if (next===undefined) return;
    e.preventDefault();tabButtons[next].focus();tabButtons[next].click();
  };
  function select(title:string,items:string[],value:string,set:(item:string)=>void,labels=items) {
    const label=document.createElement("label");label.textContent=title;
    const el=document.createElement("select");el.setAttribute("aria-label",title);
    items.forEach((v,i)=>el.add(new Option(labels[i],v)));
    el.value=value;el.onchange=()=>set(el.value);label.append(el);body.append(label);
  }
  function text(message:string,tag="p") {
    const el=document.createElement(tag);el.textContent=message;body.append(el);return el;
  }
  function number(parent:HTMLElement,label:string,value:number,set:(v:number)=>void) {
    const l=document.createElement("label");l.textContent=label;
    const input=document.createElement("input");input.type="number";input.step="any";input.value=String(value);
    input.onchange=()=>Number.isFinite(input.valueAsNumber)?change(()=>set(input.valueAsNumber)):input.value=String(value);
    l.append(input);parent.append(l);
  }
  function position(p:Vector,save:(v:Vector)=>void) {
    const row=text("","div");row.className="taxi-xyz";
    const labels=tab==="Air paths"?["X · NM","Height · ft","Z · NM"]:["X","Y","Z"];
    p.forEach((_,i)=>number(row,labels[i],p[i],v=>{const next:Vector=[...p];next[i]=v;save(next);}));
  }
  function start(mode:typeof adding,source?:TaxiNode) {
    cancel();adding=mode;copy=source;refresh();
  }
  function translate(n:TaxiNode,k:TaxiKey,target:Vector,all:boolean) {
    const delta=target.map((v,i)=>v-n.positions[k][i]);
    if (all) for (const [id,p] of Object.entries(n.positions)) {
      if (id!==k) n.positions[id]=p.map((v,i)=>delta[i]?round(v+delta[i]):v) as Vector;
    }
    n.positions[k]=target;
  }
  function stations() {
    const layout=get(),n=station();
    select("Place",stationTypes.slice(),type,v=>{type=v as StationType;refresh();},stationTypes.map(k=>stationLabels[k]));
    button(body,"+ Place "+stationLabels[type].toLowerCase(),()=>start(type)).className="deck-primary";
    if (!n) return;
    button(body,"Duplicate",()=>start(stationType(name),n));
    text("Selected station","h3");
    const names=layout.nodes.map(n=>n.name).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    select("Station",names,name,v=>{selectStation(layout.nodes.find(n=>n.name===v));refresh();});
    const keys=Object.keys(n.positions);
    const kind=stationType(name);
    const missing=extraPoints[kind].filter(k=>!keys.includes(k));
    if (keys.length>1 || missing.length) select("Handle",keys.concat(missing),key,v=>{
      const k=v as TaxiKey;
      if (!n.positions[k]) change(()=>{n.positions[k]=[...n.positions[key]];key=k;});
      else {key=k;refresh();}
    },keys.map(fieldLabel).concat(missing.map(k=>"+ "+fieldLabel(k))));
    if (keys.length>1) {
      const label=text("Move related points together","label");label.className="deck-check";
      const box=document.createElement("input");box.type="checkbox";box.checked=together;box.onchange=()=>together=box.checked;label.prepend(box);
    }
    position(n.positions[key],p=>translate(n,key,p,together));
    number(body,kind==="Elevator"?"Spawn heading °":"Heading °",n.rotation??0,v=>n.rotation=v);
    if (extraPoints[kind].includes(key) && keys.length>1 && (kind!=="Elevator" || n.positions.SpawnPosition))
      button(body,"Remove "+fieldLabel(key),()=>change(()=>{delete n.positions[key];selectStation(n);}));
    if (kind==="RecoveryPoint") button(body,"Edit approach",()=>{airOwner=name;airKey=circuitKeys[0];switchTab("Air paths");});
    const paths=layout.paths.filter(p=>p.from===name || p.to===name);
    if (paths.length) {
      const details=document.createElement("details"),summary=document.createElement("summary");
      summary.textContent="Connected taxiways · "+paths.length;details.append(summary);body.append(details);
      for (const p of paths) button(details,p.name+" · "+p.from+" → "+p.to,()=>{switchTab("Taxiways");goPath(p.name);});
    }
    deckProperties(body,layout,kind,n.settings??{},v=>change(()=>n.settings=v),open);
  }
  function shape() {
    const l=get();
    if (tab==="Zones") {
      button(body,"+ Draw zone",()=>start("zone")).className="deck-primary";
      const z=currentZone();
      if (!z) {text("Outline a runway, parking area, exclusion or the whole deck.");return;}
      select("Zone",l.zones.map(z=>z.name),z.name,v=>{zone=l.zones.findIndex(z=>z.name===v);index=0;refresh();},
        l.zones.map(z=>z.name+" · "+(z.settings.Name||z.settings.Type||"Deck")));
      deckProperties(body,l,"DeckZone",z.settings,v=>change(()=>z.settings=v),open);
    } else {
      const names=l.nodes.filter(n=>stationType(n.name)==="RecoveryPoint").map(n=>n.name);
      select("Source",["",...names],airOwner,v=>{airOwner=v;airKey=v?circuitKeys[0]:holdKeys[0];index=0;refresh();fit();},["Flight deck",...names]);
      const keys=airOwner?circuitKeys:[...holdKeys,...departureKeys];
      select("Route",keys,airKey,v=>{airKey=v;index=0;refresh();fit();},keys.map(k=>fieldLabel(k)+(props()[k]?"":" · empty")));
      if (props()[airKey] && !points().length) {
        text("Check the coordinate list in the INI before editing this route.");return;
      }
    }
    const pts=points();
    index=Math.max(0,Math.min(pts.length-1,index));
    if (!initial() || !pts.length || tab==="Zones") button(body,"+ Place point",()=>start("point")).className="deck-primary";
    if (!pts.length) return;
    text("Points · "+pts.length,"h3");
    const list=text("","div");list.className="taxi-list";
    pts.forEach((p,i)=>{
      const b=button(list,"",()=>{index=i;refresh();});
      pointRow(b,i,p);b.setAttribute("aria-pressed",String(i===index));
      if (i===index) list.scrollTop=Math.max(0,b.offsetTop-list.clientHeight/2);
    });
    position(pts[index],p=>{pts[index]=p;setPoints(pts);});
    button(body,"Remove point",()=>change(()=>{pts.splice(index,1);setPoints(pts);})).disabled=tab==="Zones" && pts.length<=3;
    if (tab==="Air paths") for (const delta of [-1,1]) {
      const j=index+delta;
      button(body,delta<0?"Earlier":"Later",()=>change(()=>{[pts[index],pts[j]]=[pts[j],pts[index]];index=j;setPoints(pts);})).disabled=!pts[j];
    }
  }
  function render() {
    sync();
    tabButtons.forEach((b,i)=>{
      const active=tabs[i]===tab;
      b.tabIndex=active?0:-1;b.setAttribute("aria-selected",String(active));
      if (active) body.setAttribute("aria-labelledby",b.id);
    });
    for (const id of ["new-path","new-point","curve"]) panel.querySelector<HTMLButtonElement>("#"+id).hidden=tab!=="Taxiways";
    panel.querySelector("#fit-path").textContent=tab==="Taxiways"?"Fit path":"Fit selection";
    if (tab==="Taxiways") return;
    const bar=panel.querySelector(".taxi-tip");
    const hint=tab==="Stations"?"Drag a station to move it · Drag the gold handle to turn · Scroll to zoom":
      tab==="HIFR"?"Drag the refuelling points on the model. Edit height in the inspector.":
      tab==="Deck"?"Flight deck settings · Select Stations to place takeoff and landing points":
      "Drag points to move · Double-click a segment to insert · Scroll to zoom";
    bar.textContent=hint;
    if (adding) {
      bar.textContent=adding==="zone"?"Click each corner in order · Finish in the inspector · Esc cancels":"Click to place · Esc cancels";
      text(adding==="zone"?"Draw deck zone":adding==="point"?"Place a point":"Place "+stationLabels[adding].toLowerCase(),"h3");
      text(bar.textContent);
      if (adding==="zone") {
        button(body,"Finish zone · "+polygon.length+" corners",()=>change(()=>{
          zone=get().zones.length;index=0;
          get().zones.push({name:"DeckZone"+(zone+1),points:polygon,settings:{Type:"Deck"}});
          cancel();
        })).disabled=polygon.length<3;
        button(body,"Undo corner",()=>{polygon.pop();refresh();}).disabled=!polygon.length;
      }
      button(body,"Cancel",()=>{cancel();refresh();});return;
    }
    if (tab==="Stations") stations();
    else if(tab==="HIFR"){
      text("Helicopter in-flight refuelling","h3");
      const layout=get(),values=layout.hifr;
      if(!values){
        button(body,"Enable HIFR",()=>change(()=>layout.hifr={Enabled:"True",Rate:"2.5",MaxSeaState:"4",Helicopters:""})).className="deck-primary";
        return;
      }
      if(!layout.helicopter)select("Handle",handles,handles[index],k=>{index=handles.indexOf(k);refresh();});
      position(points()[index],p=>values[refuelPoints[index]]=p.join(","));
      const other={...values};
      for(const key of refuelPoints)delete other[key];
      deckProperties(body,layout,"HIFR",other,v=>change(()=>{
        for(const key of refuelPoints)if(values[key]!==undefined)v[key]=values[key];
        layout.hifr=v;
      }),open);
      if(layout.helicopter){text("Set the hose connection in helicopter model coordinates. The lower sea state limit applies.");return;}
      text("Enter comma-separated helicopter IDs. Both ship and helicopter must enable HIFR. The lower sea state limit applies.");
      if(/^true$/i.test(values.Enabled)&&!values.Helicopters?.trim())text("No helicopters are allowed yet.");
      if(/^false$/i.test(layout.settings.HelipadCanRefuel))text("This deck has refuelling disabled.");
    }
    else if (tab==="Deck") {
      text(get().newDeck?"New flight deck":"Flight deck settings","h3");
      if (get().newDeck) text("Start with capacity and crew, then place stations on the model. Apply creates the flight deck in this file.");
      const {nodes,settings}=get();
      const transient=/^true$/i.test(settings.TransientHelipadOnly);
      const physical=!transient&&/^false$/i.test(settings.HasAircraftHangar);
      const slots=nodes.filter(n=>stationType(n.name)==="TaxiPoint"&&/^true$/i.test(n.settings?.IsParking));
      if(transient)text("Transient helipad only. Visiting helicopters cannot park here permanently.");
      if(physical){
        text("Physical deck parking: "+slots.length+" marked taxi points. DeckParkSlots: "+(settings.DeckParkSlots??1)+".");
        if(!slots.length)text("Mark a taxi point as parking so aircraft can recover here.");
        for(const n of slots)if(!nodes.some(e=>e.name==="Elevator"+(n.settings.ParkingElevator??1)))
          text(n.name+" refers to missing Elevator"+(n.settings.ParkingElevator??1)+".");
      }
      deckProperties(body,get(),"FlightDeck",get().settings,v=>change(()=>get().settings=v),open);
    } else shape();
  }
  function place(p:Vector,at?:number) {
    if(tab==="HIFR")return;
    if (adding==="zone") {polygon.push([round(p[0]),height(),round(p[2])]);index=polygon.length-1;refresh();return;}
    change(()=>{
      if (adding && adding!=="point" && adding!=="zone") {
        const id=get().nodes.filter(n=>stationType(n.name)===adding).length+(get().counts[adding]??0)+1;
        const pos:Vector=[round(p[0]),height(),round(p[2])];
        const n=newStation(adding,id,pos);
        if (copy) {
          const clone=structuredClone(copy);
          translate(clone,key,[pos[0],clone.positions[key][1],pos[2]],true);
          Object.assign(n,clone,{name:n.name});
        }
        get().nodes.push(n);selectStation(n);
      } else {
        const pts=points(),air=tab==="Air paths",factor=air?mile:1;
        index=at??(pts.length?index+1:0);
        const previous=pts[index-1]??pts.at(-1),next=pts[index]??(tab==="Zones" || holdKeys.includes(airKey)?pts[0]:undefined);
        const y=at!==undefined && previous && next?(previous[1]+next[1])/2:previous?.[1]??(air?800:height());
        pts.splice(index,0,[round(p[0]/factor),y,round(p[2]/factor)]);setPoints(pts);
      }
      cancel();
    });
  }
  function pick(h:Handle) {
    if (tab==="Stations" && "node" in h) selectStation(get().nodes.find(n=>n.name===h.node),h.key);
    else if ("index" in h) index=h.index;
    refresh();
  }
  function move(a:Vector,b:Vector,turn:boolean) {
    if (tab==="Stations") {
      const n=station(),p=n.positions[key];
      if (turn) n.rotation=round(Math.atan2(b[0]-p[0],b[2]-p[2])*180/Math.PI);
      else translate(n,key,[round(p[0]+b[0]-a[0]),p[1],round(p[2]+b[2]-a[2])],together);
    } else {
      const pts=points(),p=pts[index],factor=tab==="Air paths"?mile:1;
      if (!p) return;
      pts[index]=[round(p[0]+(b[0]-a[0])/factor),p[1],round(p[2]+(b[2]-a[2])/factor)];
      setPoints(pts);
    }
  }
  return {render,overlay,fitPoints,place,pick,move,cancel,sync,
    get active(){return tab!=="Taxiways";},get placing(){return !!adding;},
    get handle():Handle {return tab==="Stations"&&station()?{node:name,key}:undefined;}};
}
