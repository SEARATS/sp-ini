import type {IniSection} from "./ini";
import {geo,get,position,type Change,type Point,type Scenario} from "./scenario";
import type {Bounds} from "./scenario-bounds";
import type {Mark} from "./scenario-map";
import {autoLayerPlan,autoLayers,backgroundChanges,backgroundEnabled,backgroundFiles,backgroundSettings,layersByPriority,loadBackground,
  pointOfInterest,type Poi,type PoiKind,type ScenarioMap} from "./scenario-poi";
import {detailView} from "./editor-hover";
import {measure} from "./scenario-placement";
import {groupedTree} from "./grouped-tree";

export function poiMark(p:Poi,section?:IniSection,layer?:string):Mark {
  return {lat:p.lat,lon:p.lon,section:section??{name:p.name,line:0,start:0,keys:[]},key:"Location",
    label:p.title,poi:p,layer};
}
export function poiTip(p:Poi,file?:string) {
  return detailView({title:p.title,subtitle:p.kinds.join(" · "),rows:[
    ["ID",p.name!==p.title?p.name:""],["Nation",p.nation],["Role",p.role],["Location",geo(p)]
  ].filter((row):row is [string,string]=>!!row[1]),note:file});
}

type LayerRow={name:string;row:HTMLElement;caption:Text;checked:boolean};
function layerTree(panel:HTMLElement,views:HTMLElement,rows:LayerRow[],folded:Set<string>) {
  const groups=new Map<string,HTMLDetailsElement>();
  const collapse=document.createElement("button");
  function updateButton() {
    const expand=Array.from(groups.values()).some(group=>!group.open);
    collapse.className="codicon codicon-"+(expand?"expand-all":"collapse-all");
    collapse.ariaLabel=collapse.title=expand?"Expand all":"Collapse all";
    collapse.onclick=()=>{for(const group of groups.values())group.open=expand;};
  }
  for(const node of groupedTree(rows)) {
    const parent=node.parent?groups.get(node.parent.path):panel;
    if("item" in node) {
      const {row,caption,name}=node.item;
      caption.data=caption.data.slice(name.length-node.display.length);
      parent.append(row);
      continue;
    }
    const branch=document.createElement("details"),heading=document.createElement("summary");
    const count=document.createElement("small");
    const selected=node.items.filter(r=>r.checked).length;
    count.textContent=selected+" / "+node.items.length;
    count.title=selected+" of "+node.items.length+" layers selected";
    heading.append(node.label,count);branch.append(heading);parent.append(branch);
    branch.open=!folded.has(node.path);
    branch.ontoggle=()=>{
      if(!branch.isConnected)return;
      if(branch.open)folded.delete(node.path);else folded.add(node.path);
      updateButton();
    };
    groups.set(node.path,branch);
  }
  if(groups.size){views.prepend(collapse);updateButton();}
}

export function mapLayers(parent:HTMLElement,post:(message:unknown)=>void,draw:()=>void,
    edit:(plan:()=>Change[]|{autoLayers:boolean})=>void,playArea:()=>void,review:()=>void) {
  const panel=document.createElement("div");
  panel.className="map-layers";panel.hidden=true;parent.append(panel);
  const visibility=new Map<string,boolean>();
  const folded=new Set<string>();
  let flat=false;
  let data:ScenarioMap,current:string;
  const displayed=new Set<string>();
  const originals=new Map<string,Poi>();
  const base=(name:string)=>originals.get(name.toLowerCase());
  let marks:Mark[]=[];
  function update(bounds:Bounds|undefined,doc:Scenario,standalone:boolean,locked:boolean) {
    const scroll=panel.scrollTop;
    const focus=panel.contains(document.activeElement)?(document.activeElement as HTMLElement).dataset.layer:undefined;
    panel.replaceChildren();marks=[];displayed.clear();
    if(!data||!doc)return;
    const local=standalone?doc.sections:undefined;
    // Use the latest document even while the map catalog is refreshing after an edit or undo.
    const files=standalone?undefined:backgroundFiles(new Map(backgroundSettings(doc)));
    const loading=backgroundEnabled(doc);
    const writable=!standalone&&!locked;
    const automatic=writable&&autoLayers(doc);
    const label=document.createElement("label");
    label.textContent="Map source";
    const list=document.createElement("select");list.ariaLabel="Map source";
    for(const s of data.sources)list.add(new Option(s.name,s.id,false,s.id===data.source));
    list.onchange=()=>post({type:"map",source:list.value});
    label.append(list);panel.append(label);
    function note(text:string) {
      const p=document.createElement("p");p.textContent=text;panel.append(p);return p;
    }
    const header=document.createElement("div");
    header.className="row layer-tools";panel.append(header);
    if(writable) {
      const master=document.createElement("label"),toggle=document.createElement("input");
      toggle.type="checkbox";toggle.dataset.layer="master";
      toggle.checked=loading;toggle.disabled=automatic||!files.size&&!loading;
      toggle.onchange=()=>{toggle.checked=loading;edit(()=>[loadBackground(!loading)]);};
      master.append(toggle,"Load background data");header.append(master);
      const auto=document.createElement("label"),flag=document.createElement("input");
      flag.type="checkbox";flag.dataset.layer="auto";flag.checked=automatic;
      flag.onchange=()=>{flag.checked=automatic;edit(()=>({autoLayers:!automatic}));};
      auto.title="Select files with points inside the scenario bounds. Turn off Auto to edit the resulting list.";
      auto.append(flag,"Auto");header.append(auto);
      if(automatic) {
        const plan=bounds&&autoLayerPlan(doc,data.layers,bounds);
        const info=note(plan?plan.count+" matching "+(plan.count===1?"file":"files")+" in play area.":"Auto is waiting for scenario bounds.");
        const set=document.createElement("button");
        set.className="layer-action";set.textContent=plan?.stale?"Update layers":bounds?"Edit play area":"Set play area";
        set.onclick=()=>{
          if(plan?.stale)edit(()=>({autoLayers:true}));
          else {panel.hidden=true;playArea();}
        };
        info.append(" ",set);
      } else if(!loading&&files.size)note("Loading is off. Adding a file also enables the selected files.");
      else if(!files.size)note("Select a file to load it in this mission.");
    } else header.append(standalone?"Preview layers":"Read only · Preview layers");
    if(data.warning)note(data.warning);
    const views=document.createElement("div");views.className="row";header.append(views);
    views.setAttribute("role","group");views.ariaLabel="Layer view";
    for(const list of [false,true]) {
      const button=document.createElement("button");
      button.className="codicon codicon-list-"+(list?"flat":"tree");
      button.ariaLabel=button.title=list?"List":"Tree";
      button.setAttribute("aria-pressed",String(flat===list));
      button.onclick=()=>{flat=list;update(bounds,doc,standalone,locked);};
      views.append(button);
    }
    const reviewButton=document.createElement("button");
    reviewButton.className="layer-action";reviewButton.textContent="Review sites";
    reviewButton.onclick=review;
    header.insertBefore(reviewButton,views);
    const own=data.layers.find(l=>l.uri===current);
    if(own&&standalone) {
      const info=note("Editing "+own.file);
      info.title=own.uri;
      panel.insertBefore(info,header);
    }
    const seen=new Set<string>();
    const rows:LayerRow[]=[];
    // A local extension shadows the same ID in its target, never unrelated layers.
    const key=(target:string,name:string)=>target+"\n"+name.toLowerCase();
    if(own&&local)for(const s of local)seen.add(key(own.target,s.name));
    for(const l of layersByPriority(data.layers)) {
      const row=document.createElement("div");row.className="row";
      const label=document.createElement("label");
      const check=document.createElement("input");check.type="checkbox";
      const active=l.uri===current;
      const missionFile=writable&&l.kind!=="Label";
      const selected=files?.has(l.target);
      check.dataset.layer=l.uri;
      const preview=visibility.get(l.uri)??(standalone?l.enabled:loading&&selected);
      check.checked=missionFile?selected:active||preview;
      check.disabled=active||automatic&&missionFile;
      check.onchange=()=>{
        if(missionFile) {
          check.checked=selected;
          edit(()=>backgroundChanges(doc,l,!selected));
        } else {
          visibility.set(l.uri,check.checked);update(bounds,doc,standalone,locked);draw();
        }
      };
      if(check.checked&&(!missionFile||loading))displayed.add(l.uri);
      const points=l.points.filter(p=>{
        const id=key(l.target,p.name);
        if(seen.has(id)&&!active)return false;
        if(check.checked)seen.add(id);
        return !bounds||bounds.contains(p);
      });
      const filename=l.file.split("/").at(-1),caption=document.createTextNode(filename);
      check.ariaLabel=filename;
      label.append(check,caption);
      label.title=l.file+(l.source?" · "+l.source:l.vanilla?" · Vanilla":"")+(active?" · Editing":missionFile?" · Mission file "+l.target:" · Preview only");
      if(writable&&!missionFile)label.append(" (preview)");
      const count=document.createElement("small");
      count.title=bounds?"Points inside scenario bounds":"Points of interest";
      count.textContent=String(active?local?.filter(s=>pointOfInterest(s,l.kind,doc.lines,own.extendsTarget?base(s.name):undefined)).length:points.length);
      row.append(label,count);
      function action(icon:string,title:string,type:string) {
        const button=document.createElement("button");
        button.className="codicon codicon-"+icon;button.ariaLabel=button.title=title;
        button.onclick=()=>{panel.hidden=true;post({type,uri:l.uri});};
        row.append(button);
      }
      if(l.vanilla)action("new-file","Extend "+l.file+" in a local mod","extendLayer");
      if(!active)action("go-to-file","Open "+l.file,"openLayer");
      rows.push({name:filename.replace(/\.ini$/i,""),row,caption,checked:check.checked});
      if(active||!check.checked||missionFile&&!loading)continue;
      for(const p of points)marks.push(poiMark(p,undefined,l.uri));
    }
    // Group only the display. Mod overrides must keep priority regardless of tree order.
    if(flat)panel.append(...rows.map(r=>r.row));
    else layerTree(panel,views,rows,folded);
    if(focus)Array.from(panel.querySelectorAll<HTMLInputElement>("input")).find(c=>c.dataset.layer===focus)?.focus({preventScroll:true});
    panel.scrollTop=scroll;
  }
  return {panel,update,displayed,get data(){return data;},get marks(){return marks;},
    receive(value:ScenarioMap,uri:string){
      data=value;current=uri;originals.clear();
      for(const p of data.original?.points??[])originals.set(p.name.toLowerCase(),p);
    },
    base,
    get original(){return data?.original;},
    get name(){return data?.sources.find(s=>s.id===data.source)?.name;},
    get own(){return data?.layers.find(l=>l.uri===current);},
    references(key:string,value:string) {
      const names=new Set(value.split(",").map(t=>t.trim().toLowerCase()).filter(Boolean));
      const links:{uri:string;name:string}[]=[];
      for(const l of layersByPriority(data?.layers??[])) {
        if((l.kind+"s").toLowerCase()!==key.toLowerCase())continue;
        for(const p of l.points)if(names.delete(p.name.toLowerCase()))links.push({uri:l.uri,name:p.name});
      }
      return links;
    },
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
    stage:(key:string,value:string)=>void,locked:boolean,move:(key:string)=>void,fit:()=>void,
    references:ReturnType<typeof mapLayers>["references"],open:(uri:string,name:string)=>void) {
  const id=document.createElement("p");
  id.textContent=current("ShowAs")?.split(",").map(k=>k.trim()).join(" · ")||kind;
  box.append(id);
  let distance:HTMLElement;
  function updateDistance() {
    if(!distance)return;
    const from=position(current("Location")),to=position(current("EgressPointLocation"));
    if(!from||!to){distance.textContent="Check coordinates";return;}
    const {range,bearing}=measure(from,to);
    distance.textContent=range.toFixed(2)+" NM · "+Math.round(bearing)%360+"°";
  }
  const keys=new Set(s.keys.map(k=>k.name));
  for(const k of ["Location","Nation",...kind==="City"?["ShowAs","Ports","Airports"]:
    kind==="Airport"||kind==="Port"?["Role","Movements","Destinations",...kind==="Port"?["EgressPointLocation"]:[]]:[]])
    if(get(s,k)===undefined)keys.add(k);
  for(const key of keys) {
    const value=current(key)??"";
    const label=document.createElement("label");
    label.textContent=key.replace(/([a-z])([A-Z])/g,"$1 $2");
    label.className="poi-property";box.append(label);
    if(/^(EgressPoint)?Location$/i.test(key)) {
      const exit=/^egress/i.test(key);
      if(exit)label.textContent="Port exit";
      if(!locked) {
        const pick=document.createElement("button");
        pick.textContent=exit&&!value?"Add exit on map":"Pick on map";pick.onclick=()=>move(key);
        label.append(pick);
      }
      if(exit&&!value)continue;
      locationFields(box,value,locked,v=>{stage(key,v);updateDistance();});
      if(exit) {
        const line=document.createElement("div");line.className="poi-property";
        distance=document.createElement("span");line.append(distance);updateDistance();
        const zoom=document.createElement("button");zoom.textContent="Fit port and exit";
        zoom.onclick=fit;line.append(zoom);box.append(line);
      }
      continue;
    }
    if(/^showas$/i.test(key)) {
      label.textContent="Show as";
      const flags=document.createElement("div");flags.className="poi-flags";box.append(flags);
      const values=value.split(",").map(t=>t.trim()).filter(Boolean);
      const options=new Map(["City","Port","Airport"].map(t=>[t.toLowerCase(),t]));
      for(const t of values)options.set(t.toLowerCase(),t);
      for(const [name,token] of options) {
        const item=document.createElement("label"),check=document.createElement("input");
        check.type="checkbox";check.checked=values.includes(token);check.disabled=locked;
        check.onchange=()=>{
          const parts=(current(key)??"").split(",").map(t=>t.trim()).filter(Boolean);
          stage(key,(check.checked?[...parts,token]:parts.filter(t=>t.toLowerCase()!==name)).join(","));
        };
        item.append(check,token);flags.append(item);
      }
      continue;
    }
    const field=value.length>60?document.createElement("textarea"):document.createElement("input");
    if(field instanceof HTMLInputElement&&/^role$/i.test(key)) {
      const options=document.createElement("datalist");options.id="poi-"+key;
      const roles=["Civil","LargeCivil","Military","MediumMilitary","LargeMilitary","AmphibiousLanding","OilTerminal","RearmBase","RepairBase"];
      for(const v of roles)options.append(new Option(v,v));
      field.setAttribute("list",options.id);box.append(options);
    }
    field.setAttribute("aria-label",key);field.disabled=locked;field.value=value;
    const linked=/^(ports|airports)$/i.test(key);
    if(linked)label.textContent=key.toLowerCase()==="ports"?"Port IDs":"Airport IDs";
    const links=()=>{
      label.querySelectorAll("button").forEach(b=>b.remove());
      for(const target of references(key,field.value)) {
        const jump=document.createElement("button");jump.textContent="Open "+target.name;
        jump.onclick=()=>open(target.uri,target.name);label.append(jump);
      }
    };
    field.oninput=()=>{stage(key,field.value);if(linked)links();};
    box.append(field);
    if(linked)links();
  }
}

export function movedPoi(raw:string,target:Point) {
  const parts=raw?.split(",");
  return geo(target)+(parts?.length===3?","+parts[2]:"");
}
