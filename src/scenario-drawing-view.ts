import {type Tool,row,el,pick,applyButton,input,angleInput,numeric,number,action,multiPoint,toggle,addSearch} from "./scenario-toolkit";
import {trafficSamples,trafficBatches,trafficUnits,waterPlacement,editTraffic,type Recipe,type Lane} from "./scenario-traffic";
import {aisPicker} from "./scenario-ais-view";
import {civilianRole} from "./scenario-hulls";
import {missionArea,suggestions} from "./scenario-passages";
import type {FishingZone,Shipping} from "./scenario-shipping";
import {measure,destination,heading,rad,type Spawn} from "./scenario-placement";
import {find,get,mapCenter,sides,geo,placement,type Point,route,unitPattern} from "./scenario";
import {parse,type IniSection} from "./ini";
import {aisTraffic,trafficKinds,trafficShape,spawnShapes,spawnMovements,defaultSearchLegs,maxSearchLegs,coursePreview,centeredShape,spawnOutline,type SpawnShape,sketch,playable,preservePositions,suggestedArea,fitPlayArea,graphic} from "./scenario-drawing";
import {scenarioBounds} from "./scenario-bounds";
import {fishingPatterns,fishingMix,type FishingWeights} from "./scenario-drawing";
import {symbolColors} from "./scenario-symbols";

export function trafficTool(t:Tool){
  const saved=trafficBatches(t.doc);
  const findTraffic=addSearch(t.body,"Find traffic groups, types or routes",()=>[
    ...[...saved.values()].map(b=>({label:b.recipe?.name||b.id,detail:"Saved group",choose:()=>{
      if(batches.value===b.id)return;
      batches.value=b.id;batches.dispatchEvent(new Event("change"));
    }})),
    ...kind.disabled?[]:trafficKinds.map(label=>({label,detail:"Traffic type",choose:()=>{
      if(kind.value===label)return;
      kind.value=label;kind.dispatchEvent(new Event("change"));
    }})),
    ...routes.map(r=>({label:portName(r,findTraffic.value),detail:Math.round(r.nm)+" NM",choose:()=>{
      t.guard(()=>selectPort(r));
    }}))
  ]);
  const current=[...saved.values()].find(b=>[...b.members.values()].some(m=>m.section===t.selected));
  const groupBar=row(t.body);
  const batches=pick(groupBar,"Saved traffic",[["","New group"],...[...saved.values()].map(b=>
    [b.id,(b.recipe?.name||b.id)+" · "+b.members.size] as [string,string])],current?.id);
  batches.disabled=!saved.size;
  const create=action(groupBar,"",()=>{
    if(batches.value){
      batches.value="";
      batches.onchange(new Event("change"));
    }
    name.focus();name.select();
  },"primary traffic-new","add");
  create.ariaLabel=create.title="New traffic group";
  create.disabled=t.locked;
  const name=input(t.body,"Group name","");
  name.placeholder="Name this traffic group";
  const points:Point[]=[];
  let reverse:Point[],source:string,editingBack=false,fish:FishingZone;
  const mode=row(t.body),kind=pick(mode,"Traffic",trafficKinds);
  const area=missionArea(t.doc,t.point);
  const bounds=scenarioBounds(t.doc);
  const shapeRow=row(t.body),shapeField=pick(shapeRow,"Shape",[...spawnShapes]);
  const resizeHint=el("small",t.body);
  let spawnShape:SpawnShape="Circle";
  const fixed=()=>kind.value==="Spawn area"&&spawnShape==="Mission bounds";
  const centered=()=>kind.value==="Spawn area"&&centeredShape(spawnShape);
  let routes:ReturnType<typeof suggestions>["routes"]=[],zones:FishingZone[]=[];
  const paths=el("div",t.body,"","tool-stack");
  let lanes:Lane[]=[],active=0;
  let previousRoutes:number[];
  const groupRoutes=el("div",paths,"","tool-stack traffic-section");
  const sources=el("div",groupRoutes,"","tool-stack traffic-sources");
  const ais=aisPicker(t,sources,addRoute,preview);
  const sourceLine=row(paths),template=pick(sourceLine,"Path",[]);
  const routeBar=row(groupRoutes);
  const routeTitle=el("strong",routeBar,"Routes");
  const drawRoute=action(routeBar,"Draw custom route",()=>t.guard(()=>{
    if(!points.length){drawMode(true);preview();}
    else addRoute(customRoute([]));
    chosen.scrollTop=0;
  }),"tool-link","edit");
  const chosen=el("div",groupRoutes,"","traffic-routes scroll");
  const copy=pick(groupRoutes,"Copy a unit’s route",[]);
  copy.onchange=()=>t.guard(()=>{
    const section=find(t.doc,copy.value);
    if(!section)return;
    const route=unitRoute(section);
    if(route.length<2)throw Error("Choose a unit with at least two route points.");
    addRoute({...customRoute(route),source:t.label(section)});
  });
  const fit=action(sourceLine,"Fit",()=>{
    if(kind.value==="Spawn area"){t.map.fit(t.lines.flatMap(l=>l.points));t.draw();return;}
    const all=lanes.filter(l=>l.enabled).flatMap(l=>[...l.points,...l.reverse??[]]);
    t.map.fit([...all,...fish?.points??[]]);t.draw();
  },"","screen-full");
  const description=el("small",paths);
  const flow=row(paths),direction=pick(flow,"Direction",[["Both","Both directions"],["Forward","Forward only"],["Reverse","Reverse only"]]);
  const routeFlags=row(paths),circular=toggle(routeFlags,"Circular"),loop=toggle(routeFlags,"Loop route",true);
  circular.parentElement.title="Connect the last point directly to the first instead of retracing the route.";
  loop.parentElement.title="Repeat the circuit or follow the return path and repeat.";
  const lane=action(flow,"Edit return",()=>{
    if(!reverse?.length)return;
    const tmp=points.splice(0,points.length,...reverse);reverse=tmp;editingBack=!editingBack;
    preview();
  },"","arrow-swap");
  const optionsBySide=sides(t.doc);
  const defaultSide=get(find(t.doc,"Mission"),"NeutralTaskforce")||(optionsBySide.includes("Neutral")?"Neutral":optionsBySide[0]);
  const side=pick(mode,"Side",optionsBySide,defaultSide);
  const spawnRow=row(t.body);
  const unit=pick(shapeRow,"Unit type",["Vessel","Aircraft","Biologic","Helicopter","Submarine"]);
  const layout=pick(spawnRow,"Placement",["Random","Grid"]);
  const movement=pick(spawnRow,"Movement",[...spawnMovements]);
  const searchRow=row(t.body);
  const legs=numeric(searchRow,"Legs",defaultSearchLegs,1,maxSearchLegs);
  const spacing=numeric(searchRow,"Leg spacing NM",1,.001,500);
  spacing.step="any";spacing.placeholder="Auto";
  spacing.title="Length of the first two legs. Each pair adds one spacing. Clear to fit automatically.";
  const movementHint=el("small",t.body);
  const sizes=row(t.body),count=numeric(sizes,"Count",8,1,500),seed=numeric(sizes,"Seed",17,0,999999);
  const width=numeric(sizes,"Spread NM",1,0,500,.1),limits=row(t.body),alt=numeric(limits,"Height ft",0,-35000,70000),speed=numeric(limits,"Telegraph",2,-1,5);
  const ovalHeight=numeric(sizes,"Height NM",6,.1,500,.1);
  function outline(){
    if(kind.value!=="Spawn area")return sketch(kind.value,points);
    return spawnOutline(spawnShape,points,+width.value,+ovalHeight.value);
  }
  function shapeControls(){
    const spawn=kind.value==="Spawn area";
    shapeRow.hidden=!spawn;
    width.parentElement.hidden=spawn?!centered():trafficShape(kind.value)==="area";
    width.min=spawn?"0.1":"0";
    ovalHeight.parentElement.hidden=!spawn||spawnShape!=="Oval";
    width.parentElement.firstChild.textContent=width.ariaLabel=!spawn?"Width ± NM":spawnShape==="Circle"?"Radius NM":spawnShape==="Square"?"Side NM":"Width NM";
    width.title=spawn?width.ariaLabel:"Maximum distance to either side of the route centerline";
  }
  const fisheries=row(t.body),zone=pick(fisheries,"Fishing boats",[]),fishCount=numeric(fisheries,"Extra boats",2,1,500);
  const fishNote=el("small",t.body);
  const wander=toggle(t.body,"Loop between area points",true);
  const mixBox=el("details",t.body,"","fishing-mix");
  const mixTitle=el("summary",mixBox,"Fishing movement mix");
  const mixGrid=el("div",mixBox);
  for(const label of ["Pattern","Weight","Boats"])el("small",mixGrid,label);
  const weights=fishingPatterns.map(pattern=>{
    const label=el("label",mixGrid,pattern);
    const field=el("input",label);field.ariaLabel=pattern+" weight";
    field.type="number";field.min="0";field.max="10000";field.step="any";field.oninput=preview;
    return {pattern,field,total:el("span",mixGrid)};
  });
  el("small",mixBox,"Weights are relative. Set a weight to zero to exclude that pattern.");
  function readWeights(){
    if(mixBox.hidden)return;
    const values:FishingWeights={};
    for(const {pattern,field,total} of weights){values[pattern]=number(field);total.textContent="–";}
    const {sizes}=fishingMix(values,number(fish?fishCount:count),0);
    mixTitle.textContent="Fishing movement mix · "+sizes.filter(Boolean).length+" active";
    weights.forEach(({total},i)=>total.textContent=String(sizes[i]));
    return values;
  }
  const spawnBox=el("div",t.body,"","tool-stack"),upper=row(spawnBox),bearings=row(spawnBox);
  const topHeight=numeric(upper,"Max height ft",0,-35000,70000),topSpeed=numeric(upper,"Max telegraph",2,-1,5);
  const chance=numeric(upper,"Chance %",100,0,100);
  const {field:course,set:setCourse}=angleInput(bearings,"From °",0);
  const {field:endCourse,set:setEndCourse}=angleInput(bearings,"To °",360,1,{upperBound:true});
  const repeats=toggle(spawnBox,"Allow repeated types",true),randomVariant=toggle(spawnBox,"Random variant or squadron");
  const fuel=toggle(spawnBox,"Unlimited fuel");
  function spawnSettings(){
    const air=/Aircraft|Helicopter/.test(unit.value);
    spawnBox.hidden=kind.value!=="Spawn area";
    fuel.parentElement.hidden=!air;
    if(air&&spawnBox.hidden)limits.insertBefore(topHeight.parentElement,speed.parentElement);
    else upper.prepend(topHeight.parentElement);
    alt.min=topHeight.min=air?"0":"-35000";
    speed.min=topSpeed.min=air?"2":"-1";
    alt.parentElement.firstChild.textContent=alt.ariaLabel=air||!spawnBox.hidden?"Min height ft":"Height ft";
    speed.parentElement.firstChild.textContent=spawnBox.hidden?"Telegraph":"Min telegraph";
    topHeight.value=alt.value;topSpeed.value=speed.value;
    setCourse(0);setEndCourse(360);chance.value="100";repeats.checked=true;
    fuel.checked=randomVariant.checked=false;
  }
  const fleet=el("details",t.body),summary=el("summary",fleet);
  const civil=toggle(fleet,"Civilian types only",true);
  const category=pick(fleet,"Ship role",["All","Cargo","Tanker","Passenger","Fishing"]);
  category.onchange=()=>refresh();
  const search=input(fleet,"Filter types","","search"),buttons=row(fleet);
  const pool=el("div",fleet,"","tool-stack type-pool");
  const selected=new Set<string>();
  function refresh(){
    pool.replaceChildren();
    category.parentElement.hidden=unit.value!=="Vessel";
    for(const u of t.catalog.values()) {
      if(!u.kinds.some(k=>k.toLowerCase()===unit.value.toLowerCase()))continue;
      if(civil.checked&&unit.value!=="Biologic"&&!/^civ_/i.test(u.name))continue;
      if(unit.value==="Vessel"&&category.value!=="All"&&civilianRole(u)!==category.value)continue;
      if(!(u.title+" "+u.name+" "+u.classification+" "+u.category).toLowerCase().includes(search.value.toLowerCase()))continue;
      const check=toggle(pool,u.title||u.name,selected.has(u.name));check.value=u.name;
      if(u.length)el("small",check.parentElement,[u.classification,u.length+" m"].filter(Boolean).join(" · "));
      check.onchange=()=>{if(check.checked)selected.add(u.name);else selected.delete(u.name);preview();};
    }
  }
  function selectShown(){
    for(const c of pool.querySelectorAll("input")){
      c.checked=true;selected.add(c.value);
    }
  }
  action(buttons,"All shown",()=>{selectShown();preview();});action(buttons,"Clear",()=>{selected.clear();refresh();preview();});
  const settings=el("details",t.body);el("summary",settings,"Group settings");
  const original=toggle(settings,"Show original units while editing");
  const replace=toggle(settings,"Replace manual edits to changed traffic fields");
  el("small",settings,"Settings are saved in INI comments. Updates reuse nearby units and keep referenced ships. Detach to keep the units without the group.");
  const detach=action(settings,"Detach units",()=>t.guard(()=>{
    if(detach.textContent!=="Confirm detach"){detach.textContent="Confirm detach";return;}
    t.commit({traffic:{id:batches.value}});
  }));
  const removeGroup=action(settings,"Delete group",()=>t.guard(()=>{
    const id=batches.value,traffic={id,remove:true};
    if(removeGroup.textContent==="Delete group"){
      editTraffic(t.doc.lines.join("\n"),traffic);
      removeGroup.textContent="Confirm delete group and "+saved.get(id).members.size+" units";
      return;
    }
    t.commit({traffic},"Mission");
  }));
  const vesselTypes=(types:string[],fishing:boolean)=>[...t.catalog.values()].filter(u=>
    u.kinds.some(k=>/^vessel$/i.test(k))&&(types.length?types.some(v=>v.endsWith("_")?u.name.startsWith(v):u.name===v):
    fishing?/^civ_fv_|fish|trawl/i.test(u.name):/^civ_/i.test(u.name))&&
    (!fishing||!types.includes("civ_fv_")||civilianRole(u)==="Fishing")).map(u=>u.name);
  function populate(data?:Shipping){
    const trade=kind.value==="Trade route",fishing=kind.value==="Fishing area";
    const air=kind.value==="Air corridor",importing=kind.value===aisTraffic,routed=trade||air||importing;
    const network=air?data?.corridors:trade?data?.routes:[];
    ({routes,zones}=data?suggestions({...data,routes:network??[]},area):{routes:[],zones:[]});
    template.replaceChildren(new Option("Draw on chart",""));
    const group=(name:string)=>{const g=el("optgroup",template);g.label=name;return g;};
    if(source)template.add(new Option(source,"saved"));
    sources.hidden=ais.box.hidden=!importing;
    drawRoute.hidden=importing;
    copy.parentElement.firstChild.textContent=copy.ariaLabel=air?"Copy an aircraft route":"Copy a unit’s route";
    if(findTraffic.value)findTraffic.dispatchEvent(new Event("input"));
    if(fishing&&zones.length){
      const grounds=group("Fishing zones");
      zones.forEach((z,i)=>grounds.append(new Option(z.name,"z"+i)));
    }
    const authored=group("Copy existing route");
    copy.replaceChildren(new Option("Select a unit…",""));
    for(const s of t.doc.sections)if(get(s,"Waypoints")){
      const option=new Option(t.label(s),s.name);
      if(!routed)authored.append(option);
      else {
        const member=unitPattern.exec(s.name);
        if(!importing&&member&&(!air||/Aircraft|Helicopter/i.test(member[2])))copy.add(option);
      }
    }
    copy.parentElement.hidden=copy.options.length===1;
    groupRoutes.hidden=!routed;
    const spawn=kind.value==="Spawn area";
    if(routed)routeBar.append(fit);
    else (spawn?shapeRow:sourceLine).append(fit);
    sourceLine.hidden=routed||spawn&&spawnShape!=="Custom shape";
    template.value=source?"saved":"";
    zone.replaceChildren(new Option("None",""));
    if(fish)zone.add(new Option(fish.name+" · saved","saved"));
    zones.forEach((z,i)=>zone.add(new Option(z.name,String(i))));
    zone.value=fish?"saved":"";
    description.hidden=!fishing&&!(trade&&lanes[active]?.ais);
    description.textContent=zones.length+" fishing zones"+
      (area.estimated?" · estimated area "+Math.round(area.limit/926)+" NM across":" · within mission bounds");
  }
  function portName(r:typeof routes[number],query=""){
    const label=r.aliases[0];
    if(r.aliases.length===1)return label;
    const term=query.trim().toLowerCase();
    const match=term&&r.aliases.find(s=>s.toLowerCase().includes(term));
    if(!match&&r.aliases.every(s=>s.startsWith(r.from+" → ")))return r.from+" → "+r.aliases.length+" destinations";
    return (match||label)+" +"+(r.aliases.length-1);
  }
  function selectPort(r:typeof routes[number]){
    const existing=lanes.findIndex(l=>r.aliases.includes(l.source));
    if(existing>=0){setEnabled(existing,true);return;}
    const types=kind.value==="Air corridor"?[...t.catalog.values()].filter(u=>u.kinds.includes("aircraft")&&
      (r.types.length?r.types:["civ_"]).some(id=>id.endsWith("_")?u.name.startsWith(id):u.name===id)).map(u=>u.name):
      vesselTypes(r.types,false).filter(id=>!/^civ_(fv|raft|pod)_/.test(id));
    addRoute({source:r.aliases[0],types:types.length?types:[...selected],enabled:true,points:r.points,reverse:r.reverse,
      direction:r.reverse&&!r.reverse.length?"Forward":"Both",count:8,spread:1,seed:nextSeed()},true);
  }
  function useLane(i:number){
    // Abandoning an unstarted drawing must not leave an invisible empty route.
    if(i!==active&&canCancelRoute())lanes.pop();
    const path=lanes[i];
    drawMode(!path.points.length&&!fixed()&&kind.value!==aisTraffic);
    active=i;editingBack=false;source=path.source;
    points.splice(0,points.length,...path.points);reverse=path.reverse?.slice();
    count.value=String(path.count);width.value=String(path.spread);seed.value=String(path.seed);
    direction.value=path.direction||"Both";
    circular.checked=!!path.circular;
    loop.checked=path.loop??(direction.value==="Both"&&!path.reverse);
    category.value="All";civil.checked=path.types.every(id=>id.startsWith("civ_"));search.value="";
    selected.clear();poolTypes(path.types);populate(t.shipping);preview();
  }
  function setEnabled(i:number,on:boolean){
    lanes[i].enabled=on;
    const next=lanes.findIndex(l=>l.enabled);
    useLane(on||next<0?i:next);
  }
  function unitRoute(s:IniSection){
    const origin=mapCenter(t.doc),start=placement(s,origin)?.point;
    const line:Point[]=start?[start]:[];
    for(const r of route(get(s,"Waypoints"),origin))if(r.point)line.push(r.point);
    return line;
  }
  function nextSeed(){return 17+(!points.length&&!lanes[active]?.source?active:lanes.length);}
  function customRoute(line:Point[]):Lane{
    return {points:line,enabled:true,count:8,types:[...selected],spread:1,seed:nextSeed(),direction:"Both"};
  }
  function drawMode(on:boolean){
    if(!!t.pick!==on)t.finish();
  }
  function addRoute(path:Lane,fromPorts=false){
    // Fill the initial blank route. Further additions must leave saved slots
    // and their unit associations intact, even when a route is disabled.
    const empty=!points.length&&!lanes[active]?.source;
    const index=empty?active:lanes.length;
    if(index>=500)throw Error("Choose at most 500 routes.");
    if(!empty&&points.length<2)throw Error("Finish the current route before adding another.");
    lanes[index]={...path,loop:true};
    useLane(index);
    if(path.points.length&&!fromPorts)fit.click();
    if(!fromPorts)chosen.scrollTop=0;
  }
  function canCancelRoute(){
    return lanes.length>1&&active===lanes.length-1&&!source&&points.length<2&&
      active>=(saved.get(batches.value)?.recipe?.routes.length??0);
  }
  function renderChosen(){
    fit.hidden=false;
    if(groupRoutes.hidden)return;
    const empty=lanes.length===1&&!lanes[0].source&&!points.length;
    const scroll=chosen.scrollTop;
    chosen.replaceChildren();
    // Display order is independent of saved lane indices and their unit slots.
    // Suggestions acquire a slot only when checked or opened for editing.
    let customCount=0;
    function removeRoute(i:number){
      lanes.splice(i,1);
      previousRoutes?.splice(i,1);
      if(!lanes.length)lanes.push({...customRoute([]),loop:true});
      active=i<active?active-1:Math.min(active,lanes.length-1);
      useLane(active);
    }
    function display(i:number,port?:typeof routes[number]){
      const l=lanes[i],label=port?portName(port):l.source||"Custom route "+(++customCount);
      const entry=row(chosen);
      if(!port)chosen.prepend(entry);
      entry.classList.toggle("editing",i===active);
      const check=toggle(entry,"",!!l?.enabled);check.ariaLabel="Enable "+label;
      const add=()=>t.guard(()=>selectPort(port));
      check.onchange=()=>{
        if(l)setEnabled(i,check.checked);
        else {check.checked=false;add();}
      };
      const edit=action(entry,label,l?()=>{ais.box.open=false;useLane(i);}:add);
      edit.title=port?port.aliases.join("\n"):"Edit "+label;edit.ariaPressed=String(i===active);
      const off=port?Math.round(port.nm)+" NM":"Off";
      el("small",entry,l?.enabled?l.count+(kind.value==="Air corridor"?" aircraft":l.count===1?" ship":" ships"):off);
      if(!port&&!t.locked){
        const remove=action(entry,"",()=>removeRoute(i),"remove-route","trash");
        remove.title=remove.ariaLabel="Remove "+label;
      }
    }
    const group=empty?[]:lanes;
    const slots=routes.map(()=>[] as number[]);
    const byName=new Map<string,number[]>();
    routes.forEach((r,i)=>r.aliases.forEach(name=>byName.set(name,slots[i])));
    group.forEach((l,i)=>{
      const matches=byName.get(l.source);
      if(matches)matches.push(i);
      else display(i);
    });
    routes.forEach((r,i)=>{
      if(!slots[i].length)display(-1,r);
      else for(const slot of slots[i])display(slot,r);
    });
    const enabled=group.filter(l=>l.enabled).length;
    routeTitle.textContent="Routes · "+enabled+"/"+chosen.childElementCount;
    chosen.hidden=!chosen.childElementCount;
    fit.hidden=!enabled;
    chosen.scrollTop=scroll;
  }
  t.refreshShipping=data=>{populate(data);preview();};
  function poolTypes(types:string[]){
    if(!types.length)return;
    selected.clear();types.forEach(type=>selected.add(type));refresh();
  }
  zone.onchange=()=>{
    const z=zones[+zone.value];
    if(!zone.value)fish=undefined;
    else if(z&&zone.value!=="saved"){
      fish={...z,types:vesselTypes(z.types,true)};
      fishCount.value=String(Math.max(1,Math.min(z.count,Math.ceil(+count.value/4))));
    }
    preview();
  };
  template.onchange=()=>{
    if(template.value==="saved")return;
    const s=find(t.doc,template.value);points.length=0;
    editingBack=false;reverse=source=undefined;direction.value="Both";circular.checked=false;loop.checked=true;
    if(/^z\d+$/.test(template.value)){
      const z=zones[+template.value.slice(1)];
      source=z.name;points.push(...z.points);
      count.value=String(Math.min(500,Math.max(1,z.count)));
      poolTypes(vesselTypes(z.types,true));
    }else if(s)source=t.label(s);
    if(s)points.push(...unitRoute(s));
    if(lanes[active]){lanes[active].ais=undefined;lanes[active].fromStart=false;lanes[active].enabled=true;}
    if(template.querySelector('option[value="saved"]'))template.querySelector('option[value="saved"]').remove();
    preview();
  };
  const showDrawing=multiPoint(t,points,preview);
  const movePoint=t.drag;
  t.drag=(p,i)=>{
    if(!centered()||i===0)return movePoint(p,i);
    const {range,bearing}=measure(points[0],p);
    let size=range;
    if(spawnShape==="Square")size=range*Math.SQRT2;
    if(spawnShape==="Oval")size=2*range*Math.abs(i===1?Math.sin(bearing*rad):Math.cos(bearing*rad));
    (i===2?ovalHeight:width).value=String(Math.max(.1,Math.min(500,Math.round(size*10)/10)));
    preview();
  };
  function handles(){
    t.dots=fixed()?[]:points.map(p=>({p}));
    resizeHint.hidden=!centered()||!points.length;
    if(resizeHint.hidden)return;
    resizeHint.textContent=spawnShape==="Oval"?"Drag the side and top handles to resize the oval.":"Drag the gold handle to resize the "+spawnShape.toLowerCase()+".";
    const handle=(range:number,bearing:number)=>t.dots.push({p:destination(points[0],range,bearing),color:"#ffca71"});
    if(spawnShape==="Square")handle(+width.value/Math.SQRT2,45);
    else if(spawnShape==="Circle")handle(+width.value,90);
    else {handle(+width.value/2,90);handle(+ovalHeight.value/2,0);}
  }
  function previewPath(u:Spawn,i:number){
    if(!spawnBox.hidden&&(movement.value==="Random turns"||movement.value==="Hold course")){
      return coursePreview(u,movement.value,+width.value,+seed.value+Math.imul(i,0x9e3779b9));
    }
    return route(u.fields.Waypoints||"").map(w=>w.point).filter(Boolean);
  }
  const footer=el("div",t.body,"","traffic-footer");
  const result=el("p",footer),tools=row(footer);
  const report=el("div",t.body,"","tool-stack");
  report.hidden=true;
  let revision=0;
  const check=action(t.body,"Check terrain",async()=>{
    const current=revision,units=trafficUnits({...read(),retries});
    const limit=Math.min(128,Math.floor(4000/units.size));
    const samples:{p:Point;label:string;start:boolean}[]=[];
    for(const [key,u] of units){
      const {label,index}=slot(key);
      const path=[u.point,...previewPath(u,index)];
      trafficSamples(path,limit).forEach((p,i)=>samples.push({p,label,start:i===0}));
    }
    check.disabled=true;
    report.replaceChildren();report.hidden=false;
    const original=t.dots=t.dots.filter(d=>!d.label?.startsWith("Land · "));
    t.draw();
    const hits=new Map<string,{p:Point;label:string;start:boolean;height:number}>();
    let unknown=0;
    for(let offset=0;offset<samples.length;offset+=500){
      report.textContent="Checking terrain · "+offset+" / "+samples.length;
      const batch=samples.slice(offset,offset+500);
      const heights=await t.heights(batch.map(s=>s.p)).catch(()=>undefined);
      if(!report.isConnected||current!==revision)return;
      batch.forEach((s,i)=>{
        const height=heights?.[i];
        if(!Number.isFinite(height))unknown++;
        else if(height>0&&!hits.has(s.label))hits.set(s.label,{...s,height});
      });
    }
    check.disabled=false;
    report.replaceChildren();
    el("small",report,units.size+" units · "+samples.length+" samples · "+unknown+" unavailable");
    if(!hits.size){
      el("small",report,unknown===samples.length?"Terrain unavailable":"No land detected at sampled points.");
      return;
    }
    const issues=[...hits.values()],bar=row(report);
    const title=el("strong",bar,"","tool-warning");
    const detail=el("small",report);
    let at=0;
    const jump=action(report,"Show on map",()=>{
      t.map.center=issues[at].p;
      t.draw();
    },"tool-link","location");
    function show(i:number){
      at=(i+issues.length)%issues.length;
      const {label,p,height,start}=issues[at];
      title.textContent="Land detected · "+(at+1)+" / "+issues.length;
      detail.textContent="Unit "+label+" · "+(start?"Start":"Route")+" · +"+Math.ceil(height)+" m";
      jump.lastChild.textContent=p.lat.toFixed(4)+"°, "+p.lon.toFixed(4)+"°";
      t.dots=[...original,{p,label:"Land · "+label,color:"#ff966a"}];
      t.draw();
    }
    if(issues.length>1){
      action(bar,"",()=>show(at-1),"","chevron-left").ariaLabel="Previous crossing";
      action(bar,"",()=>show(at+1),"","chevron-right").ariaLabel="Next crossing";
    }
    show(0);
  },"","globe");
  t.body.append(report);
  function slot(key:string){
    const boat=key.startsWith("f"),[lane,index]=boat?[0,+key.slice(1)]:key.slice(1).split("m").map(Number);
    return {boat,lane,index,label:boat?"F"+(index+1):lanes.length>1?(lane+1)+"."+(index+1):String(index+1)};
  }
  t.body.append(footer);
  const run=applyButton(t,"Generate group",()=>{
    const recipe={...read(),retries},id=batches.value,old=saved.get(id);
    const edit={id,recipe,replace:replace.checked,previousRoutes};
    const next=trafficBatches(parse(editTraffic(t.doc.lines.join("\n"),edit)));
    const batch=old?next.get(id):[...next.values()].find(b=>!saved.has(b.id));
    const retained=new Set([...batch.members.keys()].map(key=>key.replace(/^r(\d+)m/,(_,i)=>"r"+previousRoutes?.[i]+"m")));
    const delta=old?[...old.members.keys()].filter(k=>!retained.has(k)).length:0;
    const moving=old&&(old.recipe.side!==recipe.side||old.recipe.unitKind!==recipe.unitKind);
    if((delta||moving)&&!run.dataset.review){
      run.dataset.review="true";run.ariaLabel=run.title=run.lastChild.textContent="Confirm";
      t.status([moving?"Move group to "+recipe.side+" ("+recipe.unitKind+").":"",
        delta?"Remove "+delta+" generated units.":"","Confirm to update unit IDs and references."].filter(Boolean).join(" "));return;
    }
    const focus=(batch.members.get("r"+active+"m0")??[...batch.members.values()][0])?.section;
    t.commit({traffic:edit},focus);
  },tools);
  const reroll=action(tools,"Reroll",()=>{seed.value=String((+seed.value+1)%1000000);preview();},"","refresh");
  const clear=action(tools,"Clear drawing",()=>{
    if(canCancelRoute()){
      useLane(active-1);
      return;
    }
    template.value="";template.onchange(new Event("change"));drawMode(kind.value!==aisTraffic);
    if(kind.value===aisTraffic)ais.box.open=true;
  });
  function read():Recipe{
    if(fixed()&&!bounds)throw Error("Set the mission bounds first or choose another shape.");
    lanes[active]={source,direction:direction.value as Lane["direction"],enabled:lanes[active]?.enabled??true,
      loop:trafficShape(kind.value)==="route"?loop.checked:undefined,
      circular:trafficShape(kind.value)==="route"&&circular.checked||undefined,
      ais:lanes[active]?.ais,fromStart:lanes[active]?.fromStart,points:(editingBack?reverse:points).slice(),reverse:(editingBack?points:reverse)?.slice(),
      types:[...selected],count:number(count),spread:number(width),seed:number(seed)};
    return {name:name.value.trim()||(lanes.length===1&&source)||kind.value+" "+(batches.value||saved.size+1),side:side.value,
      spawn:spawnBox.hidden?undefined:{shape:spawnShape,placement:layout.value as "Random"|"Grid",heightNm:spawnShape==="Oval"?number(ovalHeight):undefined,
        searchLegs:searchRow.hidden?undefined:number(legs),
        searchSpacingNm:searchRow.hidden||!spacing.value?undefined:number(spacing),
        course:number(course),endCourse:number(endCourse),topSpeed:number(topSpeed),
        topHeight:number(topHeight),chance:number(chance),movement:movement.value as Recipe["spawn"]["movement"],
        repeats:repeats.checked,randomVariant:randomVariant.checked,fuel:fuel.checked},
      routes:lanes,altitude:number(alt),maxAltitude:spawnBox.hidden&&unit.value==="Aircraft"?number(topHeight):undefined,
      speed:number(speed),unitKind:unit.value,kind:kind.value,wander:wander.checked,
      fishingWeights:readWeights(),fishing:fish&&{...fish,count:number(fishCount)}};
  }
  let savedSettings:string,retries:Recipe["retries"],timer:number;
  function preview(){
    render();
  }
  function render(checked?:Awaited<ReturnType<typeof waterPlacement>>){
    clearTimeout(timer);
    retries=checked?.retries;
    revision++;report.textContent="";report.hidden=true;check.disabled=true;
    if(run.dataset.review){delete run.dataset.review;run.ariaLabel=run.title=run.lastChild.textContent="Update group";t.status("");}
    const batch=saved.get(batches.value);
    t.hiddenUnits=undefined;
    check.hidden=/Aircraft|Helicopter/.test(unit.value);
    if(centered()&&points.length>1)points.splice(0,points.length-1);
    if(fixed())points.splice(0,points.length,...bounds?.outline.slice(0,-1)??[]);
    const trade=kind.value==="Trade route";
    const cancelRoute=canCancelRoute();
    clear.ariaLabel=clear.title=clear.textContent=cancelRoute?"Cancel route":"Clear drawing";
    clear.hidden=fixed()||!cancelRoute&&!points.length;
    reroll.hidden=!points.length||cancelRoute;
    routeFlags.hidden=flow.hidden=trafficShape(kind.value)!=="route";
    showDrawing(!fixed()&&kind.value!==aisTraffic&&(flow.hidden||!!t.pick||points.length>0));
    searchRow.hidden=spawnRow.hidden||movement.value!=="Search pattern";
    movementHint.textContent=movement.value==="Random turns"?"Sample turns only. Sea Power randomizes the path on load.":
      movement.value==="Hold course"?"Shows 10 NM along the course. No waypoints are added.":
      movement.value==="Search pattern"?(spacing.value?"Fixed spacing can take the search outside the area.":
        layout.value==="Grid"?"Expanding square sized to each grid cell.":"Expanding square sized to the available area."):
      movement.value==="Spiral"?"Two outward turns with 24 waypoints, starting on the selected course.":"";
    movementHint.hidden=spawnRow.hidden||!movementHint.textContent;
    direction.disabled=!!reverse&&!reverse.length;
    lane.hidden=!reverse?.length;
    lane.lastChild.textContent=editingBack?"Edit outbound":"Edit return";
    fisheries.hidden=!trade||!zones.length&&!fish;
    fishCount.parentElement.hidden=!fish;
    fishNote.hidden=!trade||!fish;
    if(fish)fishNote.textContent=fish.types.length+" local types";
    mixBox.hidden=!(kind.value==="Fishing area"&&wander.checked||trade&&fish);
    fit.disabled=!points.length&&!fish&&lanes.length<2;
    summary.textContent="Unit pool · "+selected.size+" selected";
    const closed=!flow.hidden&&circular.checked;
    t.lines=[{points:outline(),closed}];
    if(reverse?.length)t.lines.push({points:reverse,color:"#eabe74",closed});
    if(fish)t.lines.push({points:fish.points,closed:true,color:"#71d894"});
    handles();run.disabled=true;
    try{
      if(batch?.error)throw Error(batch.error);
      const recipe=read();
      if(!checked)renderChosen();
      const same=batch&&savedSettings===JSON.stringify(recipe);
      if(same&&!checked)retries=batch.recipe.retries;
      const unchanged=same&&JSON.stringify(retries)===JSON.stringify(batch.recipe.retries);
      if(batch&&!unchanged&&!original.checked)t.hiddenUnits=new Set([...batch.members.values()].map(m=>m.section));
      const record=lanes[active].ais;
      if(trade||kind.value===aisTraffic)description.hidden=!record;
      if(record){
        const hull=t.catalog.get([...selected][0]);
        description.textContent="AIS · "+record.role+(record.length?" "+record.length+" m":"")+
          " · "+(record.complete?"complete":"partial")+" → "+(selected.size===1?(hull?.title||[...selected][0])+(hull?.length?" "+hull.length+" m":""):selected.size+" hulls");
      }
      for(const [i,path] of lanes.entries())if(path.enabled&&i!==active){
        t.lines.push({points:path.points,color:"#82bfff",closed:path.circular});
        if(path.reverse?.length)t.lines.push({points:path.reverse,color:"#eabe74",closed:path.circular});
      }
      const units=trafficUnits({...recipe,retries});
      let outside=0,drawn=0;
      for(const [key,u] of units){
        if(bounds&&!bounds.contains(u.point))outside++;
        if(unchanged&&(!recipe.spawn||movement.value==="Wander"))continue;
        const {boat,lane:index,index:i,label}=slot(key);
        const dir=lanes[index].direction;
        const back=dir==="Reverse"||dir==="Both"&&i%2;
        const color=boat?"#91df82":back&&!flow.hidden?"#ffca71":"#81caff";
        if(!unchanged)t.dots.push({p:u.point,label,color,course:+u.fields.Heading});
        if(drawn<40){
          const track=previewPath(u,i);
          if(track.length){t.lines.push({points:[u.point,...track],color:color+"aa"});drawn++;}
        }
      }
      const enabled=lanes.filter(l=>l.enabled).length;
      const extent=fixed()?"Mission bounds":centered()?spawnShape+" · "+layout.value:
        enabled>1?enabled+" routes":points.length+(points.length===1?" point":" points");
      result.textContent=units.size+(units.size===1?" unit":" units")+(fish?" · "+fishCount.value+" fishing":"")+" · "+extent+(outside?" · "+outside+" outside bounds":"");
      if(!checked&&(!check.hidden||fish)){
        const current=revision,cancelled=()=>current!==revision||!t.body.isConnected;
        result.textContent+=" · Checking water…";
        timer=window.setTimeout(async()=>{
          if(cancelled())return;
          try{
            const placement=await waterPlacement(recipe,t.heights,cancelled);
            if(placement&&!cancelled())render(placement);
          }catch(e){if(!cancelled())result.textContent=e.message;}
        },150);
      }else{
        if(retries)result.textContent+=" · "+Object.keys(retries).length+" repositioned";
        if(checked?.unknown)result.textContent+=" · Terrain unavailable for "+checked.unknown;
        check.disabled=false;run.disabled=t.locked;
      }
    }catch(e){
      result.textContent=kind.value===aisTraffic&&!points.length&&!batch?.error?"Choose a passage and add it to the group.":
        !flow.hidden&&!batch?.error&&!points.length&&lanes.length===1&&selected.size?
        (t.pick?"Click the chart to place the first route point.":"Choose a route or draw a custom route."):e.message;
    }
    const track=ais.preview();
    if(track){
      t.lines.push({points:track.points,color:"#71d894"});
      t.dots.push({p:track.points[0],label:"Start",color:"#71d894"},{p:track.points.at(-1),label:"End",color:"#71d894"});
      if(!points.length)result.textContent="Preview only · Choose Add to group to include this passage";
    }
    t.draw();
  }
  t.catalogLoaded=()=>{
    ais.update();
    if(!selected.size&&!batches.value)reset();
    else refresh();
  };
  const reset=()=>{category.value="All";selected.clear();search.value="";refresh();selectShown();preview();};
  function preset(draft?:ReturnType<typeof settingsDraft>){
    const air=/Air/.test(kind.value),spawn=kind.value==="Spawn area";
    spawnRow.hidden=!spawn;
    unit.value=draft?.unit??(air?"Aircraft":kind.value==="Biological area"?"Biologic":"Vessel");unit.disabled=!spawn;
    alt.value=draft?.alt??(air?"20000":"0");speed.value=draft?.speed??(air?"3":"2");
    speed.disabled=kind.value==="Port anchorage";width.value=draft?.width??(spawn?"10":"1");
    populate(t.shipping);
    shapeControls();
    spawnSettings();wander.parentElement.hidden=trafficShape(kind.value)!=="area"||speed.disabled;
    civil.checked=draft?.civil??!spawn;
    category.value="All";search.value="";selected.clear();
    if(draft){
      count.value=draft.count;seed.value=draft.seed;wander.checked=draft.wander;topHeight.value=draft.topHeight;
      draft.types.forEach(id=>selected.add(id));refresh();return;
    }
    wander.checked=true;
    refresh();selectShown();
    if(kind.value==="Trade route")poolTypes([...selected].filter(id=>!/^civ_(fv_|.*raft|.*pod)/.test(id)));
    if(kind.value==="Fishing area"||kind.value==="Port anchorage"){
      const subset=[...selected].filter(id=>kind.value==="Fishing area"?/fish|trawl|dhow/i.test(id):!/fish|raft|pod/i.test(id));
      poolTypes(subset);
    }
  }
  for(const f of [count,seed,width,ovalHeight,alt,speed,wander,circular,loop,fishCount,direction,original,replace,topHeight,topSpeed,course,endCourse,chance,repeats,randomVariant,fuel,layout,movement,legs,spacing])f.oninput=preview;
  unit.onchange=()=>{
    const air=/Aircraft|Helicopter/.test(unit.value);
    alt.value=unit.value==="Aircraft"?"20000":air?"500":unit.value==="Submarine"?"-100":"0";
    speed.value=air?"3":"2";spawnSettings();reset();
  };
  side.onchange=preview;
  civil.onchange=reset;search.oninput=refresh;
  // Areas can share an outline. Route types have independent lane collections.
  function drawingKey(type:string){
    if(type==="Spawn area")return centeredShape(spawnShape)?"center":spawnShape==="Custom shape"?"area":"bounds";
    return trafficShape(type)==="route"?type:trafficShape(type);
  }
  const drawing=()=>({points:points.slice(),reverse,source,editingBack,drawing:!!t.pick});
  const settingsDraft=()=>({lanes,active,previousRoutes,fish,boats:fishCount.value,expanded:ais.box.open,
    types:[...selected],civil:civil.checked,unit:unit.value,count:count.value,seed:seed.value,
    width:width.value,direction:direction.value,alt:alt.value,topHeight:topHeight.value,speed:speed.value,wander:wander.checked});
  const drawings=new Map<string,ReturnType<typeof drawing>>();
  const drafts=new Map<string,ReturnType<typeof settingsDraft>>();
  let previous:string;
  function restoreDrawing(){
    const shape=drawings.get(drawingKey(kind.value));
    // multiPoint holds this array for the lifetime of the tool.
    points.splice(0,points.length,...shape?.points??[]);
    source=shape?.source;reverse=shape?.reverse;editingBack=shape?.editingBack??false;
    const drawByDefault=kind.value==="Trade route"||trafficShape(kind.value)!=="route";
    drawMode(!fixed()&&kind.value!==aisTraffic&&(shape?.drawing??drawByDefault));
  }
  shapeField.onchange=()=>{
    drawings.set(drawingKey(kind.value),drawing());
    spawnShape=shapeField.value as SpawnShape;
    restoreDrawing();shapeControls();populate(t.shipping);preview();
  };
  kind.onchange=()=>{
    if(previous){
      drawings.set(drawingKey(previous),drawing());
      drafts.set(previous,settingsDraft());
    }
    const draft=drafts.get(kind.value);
    const converting=batches.value&&previous&&!draft;
    const carryRoutes=converting&&lanes[active]&&trafficShape(previous)==="route"&&trafficShape(kind.value)==="route"&&kind.value!==aisTraffic;
    if(converting&&!drawings.has(drawingKey(kind.value))&&kind.value!==aisTraffic){
      const next=drawing();
      if(centered())next.points=next.points.slice(0,1);
      drawings.set(drawingKey(kind.value),{...next,source:undefined,reverse:undefined,editingBack:false});
    }
    previous=kind.value;
    restoreDrawing();
    // Retain route slots for matching, but suggestions and unit pools belong to the old mode.
    if(carryRoutes){
      previousRoutes=previousRoutes?.slice();
      preset();
      lanes=lanes.map(l=>({...l,source:undefined,ais:undefined,types:[...selected]}));
      fish=undefined;
      useLane(active);
      return;
    }
    if(draft)previousRoutes=draft.previousRoutes;
    else if(converting)previousRoutes=previousRoutes?.slice(active,active+1);
    lanes=draft?.lanes??[];active=draft?.active??0;fish=draft?.fish;
    circular.checked=!!lanes[active]?.circular;
    loop.checked=lanes[active]?.loop??true;
    fishCount.value=draft?.boats??"2";direction.value=draft?.direction??"Both";
    ais.box.open=kind.value===aisTraffic&&(draft?.expanded??(!batches.value||!!converting));
    chosen.scrollTop=0;preset(draft);preview();
  };
  batches.onchange=()=>{
    const selectedBatch=saved.get(batches.value),r=selectedBatch?.recipe;
    previousRoutes=r?.routes.map((_,i)=>i);
    previous=undefined;drawings.clear();drafts.clear();
    shapeField.value=spawnShape=r?.spawn?.shape??"Circle";
    layout.value=r?.spawn?.placement??"Random";
    movement.value=r?.spawn?.movement??"Wander";
    legs.value=String(r?.spawn?.searchLegs??defaultSearchLegs);
    for(const {pattern,field} of weights)field.value=String(r?.fishingWeights?.[pattern]??(pattern==="Loop"&&!r?.fishingWeights?1:0));
    spacing.value=String(r?.spawn?.searchSpacingNm??"");
    ovalHeight.value=String(r?.spawn?.heightNm??6);
    savedSettings=undefined;
    name.value="";
    count.value="8";seed.value="17";wander.checked=true;
    if(!selectedBatch)side.value=defaultSide;
    kind.value=r?.kind||trafficKinds[0];kind.disabled=side.disabled=t.locked;
    kind.onchange(new Event("change"));
    original.checked=replace.checked=false;
    original.parentElement.hidden=replace.parentElement.hidden=detach.hidden=!selectedBatch;
    detach.textContent="Detach units";detach.disabled=t.locked;
    removeGroup.hidden=!r||t.locked;removeGroup.textContent="Delete group";
    run.lastChild.textContent=r?"Update group":"Generate group";
    run.ariaLabel=run.title=run.lastChild.textContent;
    t.status("");
    if(selectedBatch?.error){t.status(selectedBatch.error);run.disabled=true;return;}
    if(!r)return;
    name.value=r.name;unit.value=r.unitKind;unit.disabled=t.locked||r.kind!=="Spawn area";side.value=r.side;
    alt.value=String(r.altitude);speed.value=String(r.speed);wander.checked=r.wander!==false;
    spawnSettings();
    topHeight.value=String(r.maxAltitude??r.altitude);
    if(r.spawn){
      const p=r.spawn;
      setCourse(p.course);setEndCourse(p.endCourse);chance.value=String(p.chance);
      topSpeed.value=String(p.topSpeed);topHeight.value=String(p.topHeight);
      repeats.checked=p.repeats;randomVariant.checked=p.randomVariant;fuel.checked=p.fuel;
    }
    fish=r.fishing;fishCount.value=String(fish?.count??2);
    lanes=r.routes.map(l=>({...l}));
    const key=[...selectedBatch.members].find(([,m])=>m.section===t.selected)?.[0];
    useLane(key?.startsWith("r")?+key.slice(1).split("m")[0]:Math.max(0,lanes.findIndex(l=>l.enabled)));
    savedSettings=JSON.stringify(read());preview();
  };
  batches.onchange(new Event("change"));
}
export function symbolTool(t:Tool) {
  const points:Point[]=[];
  const graphics=["Line","Circle","Label","ThreatArrow","Polygon"];
  addSearch(t.body,"Find a drawing type",()=>graphics.map(value=>({
    label:value==="ThreatArrow"?"Threat arrow":value,choose:()=>{kind.value=value;preview();}
  })));
  const kind=pick(t.body,"Graphic",graphics);
  const name=input(t.body,"Label",""),settings=row(t.body),side=pick(settings,"Side",sides(t.doc)),color=pick(settings,"Color",symbolColors,"Blue");
  const count=el("small",t.body);
  function preview(){
    if(kind.value==="Label")points.splice(1);
    if(["Circle","ThreatArrow"].includes(kind.value))points.splice(2);
    count.textContent=points.length+" points";
    t.dots=points.map(p=>({p}));t.lines=[{points:sketch(kind.value,points)}];t.draw();
  }
  multiPoint(t,points,preview);kind.onchange=preview;
  applyButton(t,"Add graphic",()=>{
    const result=graphic(t.doc,kind.value,points,name.value,side.value,color.value);t.commit(result.changes,result.section);
  });
}
export function projectedArea(edits:ReturnType<typeof playable>){
  return scenarioBounds(parse("[Environment]\n"+edits.map(c=>c.key+"="+c.value).join("\n")));
}
export function boundsTool(t:Tool) {
  const env=find(t.doc,"Environment"),origin=mapCenter(t.doc);
  const pole={lat:Number(get(env,"LambertAxisLatitude")),lon:Number(get(env,"LambertAxisLongitude"))};
  const original=scenarioBounds(t.doc);
  const suggestion=original?undefined:suggestedArea(t.doc);
  let center=suggestion?.center??origin??t.point;
  if(suggestion)el("small",t.body,"Suggested play area · Apply to save these bounds in the mission.");
  const length=(+get(env,"LambertParallel2")-45)*180;
  const fields=row(t.body),edge=numeric(fields,"Edge NM",suggestion?.edge??(length>=1&&length<=5000?+length.toFixed(3):original?Math.round(original.limit/926):100),1,5000,.001);
  const {field:angle,set:setAngle}=angleInput(fields,"Rotation °",original?+measure(center,pole).bearing.toFixed(3)||0:0,.001);
  const margin=numeric(t.body,"Margin NM",original?Number(get(env,"LambertMarginNm")??1):1,0,500,.001);
  const readout=el("p",t.body);
  const units=t.doc.sections.filter(s=>unitPattern.test(s.name)).map(s=>placement(s,origin)?.point).filter(Boolean);
  const edits=()=>playable(center,number(edge),number(angle),number(margin));
  const reset=action(t.body,"Keep existing center",()=>t.guard(()=>{center=origin;preview();}),"tool-link","discard");
  function show(b:ReturnType<typeof scenarioBounds>) {
    if(!b)throw Error("Check the play area settings.");
    t.lines=[{points:b.outline}];
    t.dots=[...b.corners.map(p=>({p})),{p:center,label:"Center"}];
    readout.textContent=geo(center)+" · "+units.filter(p=>!b.contains(p)).length+" units outside";
    reset.hidden=!needsShift();
    apply.lastChild.textContent=apply.title=apply.ariaLabel=needsShift()?"Recenter and preserve positions":original?"Update play area":"Apply play area";
    t.draw();
  }
  function preview(){
    // Only the projection keys are needed while dragging, even for large missions.
    show(projectedArea(edits()));
  }
  t.pick=p=>{center=p;preview();};
  t.drag=(p,i,lockRotation)=>{
    if(i===4)center=p;
    else {
      // Use the actual projected corner, not a fixed 45° diagonal. The two
      // diagonals can differ in length and bearing on a large Lambert map.
      const from=measure(center,t.dots[i].p),to=measure(center,p);
      edge.value=String(Math.min(5000,Math.max(1,Math.round(+edge.value*to.range/from.range*10)/10)));
      if(!lockRotation&&to.range)setAngle(+heading(+angle.value+to.bearing-from.bearing).toFixed(1));
    }
    preview();
  };
  edge.onchange=angle.oninput=margin.onchange=()=>t.guard(preview);
  action(t.body,"Fit units",()=>t.guard(()=>{
    const result=fitPlayArea(units,+angle.value);center=result.center;edge.value=String(result.edge);
    preview();if(t.lines[0])t.map.fit(t.lines[0].points);t.draw();
  }),"","screen-full");
  el("small",t.body,"Drag any corner to resize and rotate. Hold Shift to keep the rotation. Click the map to move the center.");
  const needsShift=()=>origin&&measure(origin,center).range>1e-8;
  const apply=applyButton(t,"Apply play area",()=>{
    if(!env)throw Error("Add an Environment section first.");
    const bounds=edits().map(c=>c.key==="LambertMarginNm"&&c.value==="1"?{...c,value:null}:c);
    t.commit([...bounds,...preservePositions(t.doc,center)],"Environment");
  });
  if(original)show(original);else preview();
}
