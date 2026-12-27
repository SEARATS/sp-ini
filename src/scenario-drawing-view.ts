import {type Tool,row,el,pick,applyButton,input,numeric,number,action,multiPoint,toggle} from "./scenario-toolkit";
import {trafficBatches,trafficUnits,editTraffic,type Recipe,type Lane} from "./scenario-traffic";
import {aisPicker} from "./scenario-ais-view";
import {civilianRole} from "./scenario-hulls";
import {missionArea,suggestions} from "./scenario-passages";
import type {FishingZone,Shipping} from "./scenario-shipping";
import {measure,circle,destination,heading} from "./scenario-placement";
import {find,get,mapCenter,sides,geo,placement,type Point,route,editScenario,unitPattern} from "./scenario";
import {parse} from "./ini";
import {trafficKinds,sketch,playable,previewArea,fitPlayArea,graphic} from "./scenario-drawing";
import {scenarioBounds} from "./scenario-bounds";
import {symbolColors} from "./scenario-symbols";

export function trafficTool(t:Tool){
  const saved=trafficBatches(t.doc);
  const current=[...saved.values()].find(b=>[...b.members.values()].some(m=>m.section===t.selected));
  const batches=pick(t.body,"Saved traffic",[["","New traffic…"],...[...saved.values()].map(b=>
    [b.id,(b.recipe?.name||b.id)+" · "+b.members.size] as [string,string])],current?.id);
  batches.parentElement.hidden=!saved.size;
  const points:Point[]=[];
  let reverse:Point[],source:string,editingBack=false,fish:FishingZone;
  const mode=row(t.body),kind=pick(mode,"Traffic",trafficKinds);
  const area=missionArea(t.doc,t.point);
  let routes:ReturnType<typeof suggestions>["routes"]=[],zones:FishingZone[]=[];
  const paths=el("div",t.body,"","tool-stack");
  let lanes:Lane[]=[],active=0;
  const available=el("details",paths),availableTitle=el("summary",available);
  const filter=input(available,"Find a port","","search");
  const options=el("div",available,"","traffic-options scroll");
  const ais=aisPicker(t,paths,addRoute,preview);
  const chosen=el("div",paths,"","traffic-routes scroll");
  const sourceLine=row(paths),template=pick(sourceLine,"Path",[]);
  const add=action(sourceLine,"New path",()=>addRoute({points:[],enabled:true,count:8,types:[...selected],spread:1,seed:17+lanes.length,direction:"Both"}),"","add");
  const fit=action(sourceLine,"Fit",()=>{
    const all=lanes.filter(l=>l.enabled).flatMap(l=>[...l.points,...l.reverse??[]]);
    t.map.fit([...all,...fish?.points??[]]);t.draw();
  },"","screen-full");
  const description=el("small",paths);
  const flow=row(paths),direction=pick(flow,"Direction",[["Both","Both directions"],["Forward","Forward only"],["Reverse","Reverse only"]]);
  const lane=action(flow,"Edit return",()=>{
    if(!reverse?.length)return;
    const tmp=points.splice(0,points.length,...reverse);reverse=tmp;editingBack=!editingBack;
    preview();
  },"","arrow-swap");
  const optionsBySide=sides(t.doc);
  const side=pick(mode,"Side",optionsBySide,get(find(t.doc,"Mission"),"NeutralTaskforce")||(optionsBySide.includes("Neutral")?"Neutral":optionsBySide[0]));
  const unit=pick(t.body,"Unit type",["Vessel","Aircraft","Biologic","Helicopter","Submarine"]);
  const sizes=row(t.body),count=numeric(sizes,"Count",8,1,500),seed=numeric(sizes,"Seed",17,0,999999);
  const width=numeric(sizes,"Spread NM",1,0,500,.1),limits=row(t.body),alt=numeric(limits,"Height ft",0,-35000,70000),speed=numeric(limits,"Telegraph",2,-1,5);
  const fisheries=row(t.body),zone=pick(fisheries,"Fishing boats",[]),fishCount=numeric(fisheries,"Extra boats",2,1,500);
  const fishNote=el("small",t.body);
  const wander=toggle(t.body,"Loop between area points",true);
  const spawnBox=el("div",t.body,"","tool-stack"),upper=row(spawnBox),bearings=row(spawnBox);
  const topHeight=numeric(upper,"Max height ft",0,-35000,70000),topSpeed=numeric(upper,"Max telegraph",2,-1,5);
  const course=numeric(bearings,"From °",0,0,360),endCourse=numeric(bearings,"To °",360,0,360),chance=numeric(bearings,"Chance %",100,0,100);
  const movement=pick(spawnBox,"Movement",["Wander","Random turns","Hold course"]);
  const repeats=toggle(spawnBox,"Allow repeated types",true),randomVariant=toggle(spawnBox,"Random variant or squadron");
  const fuel=toggle(spawnBox,"Unlimited fuel");
  function spawnSettings(){
    const air=/Aircraft|Helicopter/.test(unit.value);
    spawnBox.hidden=kind.value!=="Spawn circle";
    fuel.parentElement.hidden=!air;
    speed.min=topSpeed.min=air?"2":"-1";
    alt.parentElement.firstChild.textContent=spawnBox.hidden?"Height ft":"Min height ft";
    speed.parentElement.firstChild.textContent=spawnBox.hidden?"Telegraph":"Min telegraph";
    topHeight.value=alt.value;topSpeed.value=speed.value;
    movement.selectedIndex=0;course.value="0";endCourse.value="360";chance.value="100";repeats.checked=true;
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
  function all(on:boolean){
    for(const c of pool.querySelectorAll("input")){
      c.checked=on;if(on)selected.add(c.value);else selected.delete(c.value);
    }
    preview();
  }
  action(buttons,"All shown",()=>all(true));action(buttons,"Clear",()=>{selected.clear();refresh();preview();});
  const settings=el("details",t.body);el("summary",settings,"Group settings");
  const name=input(t.body,"Group name","");
  mode.before(name.parentElement);
  const original=toggle(settings,"Show original units while editing");
  const replace=toggle(settings,"Replace manual edits to changed traffic fields");
  el("small",settings,"Settings are saved in INI comments. Updates reuse nearby units and keep referenced ships. Detach to keep the units without the group.");
  const detach=action(settings,"Detach units",()=>t.guard(()=>{
    if(detach.textContent!=="Confirm detach"){detach.textContent="Confirm detach";return;}
    t.commit({traffic:{id:batches.value}});
  }));
  const vesselTypes=(types:string[],fishing:boolean)=>[...t.catalog.values()].filter(u=>
    u.kinds.some(k=>/^vessel$/i.test(k))&&(types.length?types.some(v=>v.endsWith("_")?u.name.startsWith(v):u.name===v):
    fishing?/^civ_fv_|fish|trawl/i.test(u.name):/^civ_/i.test(u.name))&&
    (!fishing||!types.includes("civ_fv_")||civilianRole(u)==="Fishing")).map(u=>u.name);
  function populate(data?:Shipping){
    ({routes,zones}=data?suggestions(data,area):{routes:[],zones:[]});
    const trade=kind.value==="Trade route",fishing=kind.value==="Fishing area";
    template.replaceChildren(new Option("Draw on chart",""));
    const group=(name:string)=>{const g=el("optgroup",template);g.label=name;return g;};
    if(source)template.add(new Option(source,"saved"));
    ais.box.hidden=!trade;
    available.hidden=!trade||!routes.length;
    availableTitle.textContent="Port routes · "+routes.length+" suggested";
    renderPorts();
    if(fishing&&zones.length){
      const grounds=group("Fishing zones");
      zones.forEach((z,i)=>grounds.append(new Option(z.name,"z"+i)));
    }
    const authored=group("Copy existing route");
    for(const s of t.doc.sections)if(get(s,"Waypoints"))authored.append(new Option(t.label(s),s.name));
    template.value=source?"saved":"";
    zone.replaceChildren(new Option("None",""));
    if(fish)zone.add(new Option(fish.name+" · saved","saved"));
    zones.forEach((z,i)=>zone.add(new Option(z.name,String(i))));
    zone.value=fish?"saved":"";
    description.hidden=!trade&&!fishing;
    description.textContent=(trade?(routes.length?"Shipping network":"No linked port routes"):zones.length+" fishing zones")+
      (area.estimated?" · estimated area "+Math.round(area.limit/926)+" NM across":" · within mission bounds");
  }
  function portName(r:typeof routes[number],i:number){
    const name=r.from+" → "+r.to;
    return routes.some((s,j)=>j!==i&&s.from===r.from&&s.to===r.to)?name+" ("+Math.round(r.nm)+" NM · "+(i+1)+")":name;
  }
  function renderPorts(){
    const scroll=options.scrollTop;
    options.replaceChildren();
    const query=filter.value.toLowerCase();
    routes.forEach((r,i)=>{
      const source=portName(r,i);
      if(!source.toLowerCase().includes(query))return;
      const existing=lanes.findIndex(l=>l.source===source);
      const box=toggle(options,source,lanes[existing]?.enabled);
      box.ariaLabel=source;
      el("small",box.parentElement,Math.round(r.nm)+" NM");
      box.onchange=()=>t.guard(()=>{
        if(existing>=0){setEnabled(existing,box.checked);return;}
        const types=vesselTypes(r.types,false).filter(id=>!/^civ_(fv|raft|pod)_/.test(id));
        addRoute({source,types:types.length?types:[...selected],enabled:true,points:r.points,reverse:r.reverse,
          direction:r.reverse&&!r.reverse.length?"Forward":"Both",count:8,spread:1,seed:17+lanes.length});
      });
    });
    options.scrollTop=scroll;
    if(!options.childElementCount)el("small",options,"No matching ports.");
  }
  filter.oninput=renderPorts;
  function useLane(i:number){
    const path=lanes[i];
    active=i;editingBack=false;source=path.source;
    points.splice(0,points.length,...path.points);reverse=path.reverse?.slice();
    count.value=String(path.count);width.value=String(path.spread);seed.value=String(path.seed);
    direction.value=path.direction||"Both";
    category.value="All";civil.checked=path.types.every(id=>id.startsWith("civ_"));search.value="";
    selected.clear();poolTypes(path.types);populate(t.shipping);preview();
  }
  function setEnabled(i:number,on:boolean){
    lanes[i].enabled=on;
    const next=lanes.findIndex(l=>l.enabled);
    useLane(on||next<0?i:next);
  }
  function addRoute(path:Lane){
    if(lanes.length>=500)throw Error("Choose at most 500 routes.");
    const index=points.length||lanes[active]?.source?lanes.length:active;
    lanes[index]=path;
    useLane(index);
  }
  function renderChosen(){
    chosen.hidden=kind.value!=="Trade route"||lanes.length===1&&!lanes[0].source&&!points.length;
    chosen.replaceChildren();
    if(chosen.hidden)return;
    lanes.forEach((l,i)=>{
      const entry=row(chosen);
      entry.classList.toggle("editing",i===active);
      const label=l.source||"Custom path "+(i+1);
      const check=toggle(entry,"",l.enabled);check.ariaLabel="Enable "+label;
      check.onchange=()=>setEnabled(i,check.checked);
      const edit=action(entry,label,()=>useLane(i));
      edit.title="Edit "+label;edit.ariaPressed=String(i===active);
      el("small",entry,String(l.count));
    });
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
    const s=find(t.doc,template.value),origin=mapCenter(t.doc);points.length=0;
    editingBack=false;reverse=source=undefined;direction.value="Both";
    if(/^z\d+$/.test(template.value)){
      const z=zones[+template.value.slice(1)];
      source=z.name;points.push(...z.points);
      count.value=String(Math.min(500,Math.max(1,z.count)));
      poolTypes(vesselTypes(z.types,true));
    }else if(s)source=t.label(s);
    if(s){
      const start=placement(s,origin)?.point;
      if(start)points.push(start);
      for(const r of route(get(s,"Waypoints"),origin))if(r.point)points.push(r.point);
    }
    if(lanes[active]){lanes[active].ais=undefined;lanes[active].fromStart=false;lanes[active].enabled=true;}
    if(template.querySelector('option[value="saved"]'))template.querySelector('option[value="saved"]').remove();
    preview();renderPorts();
  };
  multiPoint(t,points,preview);
  const footer=el("div",t.body,"","traffic-footer");
  const result=el("p",footer),tools=row(footer);
  const report=el("small",t.body);
  let revision=0;
  const check=action(t.body,"Check terrain",async()=>{
    const current=revision,units=[...trafficUnits(read()).values()];
    check.disabled=true;
    let land=0,unknown=0;
    // Limit tile requests for large fleets. Check starts and samples along the
    // generated tracks, including the return legs, using the loaded map provider.
    const count=Math.min(units.length,24);
    const samples:Point[]=[];
    for(let i=0;i<count;i++){
      const u=units[Math.floor(i*units.length/count)];
      samples.push(u.point);
      const path=[u.point,...route(u.fields.Waypoints||"").map(w=>w.point).filter(Boolean)];
      const steps=Math.floor(24/count);
      for(let j=0;j<steps&&path.length>1;j++){
        const x=(j+(i+.5)/count)*(path.length-1)/steps,k=Math.floor(x);
        const leg=measure(path[k],path[k+1]);
        samples.push(destination(path[k],leg.range*(x-k),leg.bearing));
      }
    }
    for(const p of samples){
      if(!report.isConnected||current!==revision)return;
      report.textContent="Checking "+samples.length+" positions…";
      const height=await t.elevation(p).catch(()=>undefined);
      if(!Number.isFinite(height))unknown++;
      else if(height>0)land++;
    }
    if(current!==revision)return;
    report.className=land?"tool-warning":"";
    report.textContent=samples.length+" terrain samples · "+land+" above water · "+unknown+" unavailable";
    check.disabled=false;
  },"","globe");
  t.body.append(footer);
  const run=applyButton(t,"Generate",()=>{
    const recipe=read(),id=batches.value,old=saved.get(id);
    const edit={id,recipe,replace:replace.checked};
    const next=trafficBatches(parse(editTraffic(t.doc.lines.join("\n"),edit)));
    const batch=old?next.get(id):[...next.values()].find(b=>!saved.has(b.id));
    const delta=old?[...old.members.keys()].filter(k=>!batch.members.has(k)).length:0;
    if(delta&&!run.dataset.review){
      run.dataset.review="true";run.ariaLabel=run.title=run.lastChild.textContent="Confirm";
      t.status("Removes "+delta+" generated units and renumbers later units. Confirm to apply.");return;
    }
    const focus=[...batch.members.values()][0]?.section;
    t.commit({traffic:edit},focus);
  },tools);
  action(tools,"Reroll",()=>{seed.value=String((+seed.value+1)%1000000);preview();},"","refresh");
  action(tools,"Clear drawing",()=>{template.value="";template.onchange(new Event("change"));});
  function read():Recipe{
    lanes[active]={source,direction:direction.value as Lane["direction"],enabled:lanes[active]?.enabled??true,
      ais:lanes[active]?.ais,fromStart:lanes[active]?.fromStart,points:(editingBack?reverse:points).slice(),reverse:(editingBack?points:reverse)?.slice(),
      types:[...selected],count:number(count),spread:number(width),seed:number(seed)};
    return {name:name.value.trim()||(lanes.length===1&&source)||kind.value+" "+(batches.value||saved.size+1),side:side.value,
      spawn:spawnBox.hidden?undefined:{course:number(course),endCourse:number(endCourse),topSpeed:number(topSpeed),
        topHeight:number(topHeight),chance:number(chance),movement:movement.value as Recipe["spawn"]["movement"],
        repeats:repeats.checked,randomVariant:randomVariant.checked,fuel:fuel.checked},
      routes:lanes,altitude:number(alt),speed:number(speed),unitKind:unit.value,kind:kind.value,wander:wander.checked,
      fishing:fish&&{...fish,count:number(fishCount)}};
  }
  let savedSettings:string;
  function preview(){
    revision++;report.textContent="";check.disabled=true;
    if(run.dataset.review){delete run.dataset.review;run.ariaLabel=run.title=run.lastChild.textContent="Update traffic";t.status("");}
    const batch=saved.get(batches.value);
    t.hiddenUnits=undefined;
    check.hidden=/Aircraft|Helicopter/.test(unit.value);
    if(kind.value==="Spawn circle"&&points.length>1)points.splice(0,points.length-1);
    const trade=kind.value==="Trade route";
    flow.hidden=kind.selectedIndex>1;
    direction.disabled=!!reverse&&!reverse.length;
    lane.hidden=!reverse?.length;
    lane.lastChild.textContent=editingBack?"Edit outbound":"Edit return";
    fisheries.hidden=!trade;
    fishCount.parentElement.hidden=!fish;
    fishNote.hidden=!trade||!!zones.length&&!fish;
    fishNote.textContent=fish?fish.types.length+" local types · short loops inside the zone":"No fishing zones in this area.";
    add.hidden=!trade;add.disabled=points.length<2;fit.disabled=!points.length&&!fish&&lanes.length<2;
    summary.textContent="Unit pool · "+selected.size+" selected";
    t.lines=[{points:sketch(kind.value,points,+width.value)}];
    if(reverse?.length)t.lines.push({points:reverse,color:"#eabe74"});
    if(fish)t.lines.push({points:fish.points,closed:true,color:"#71d894"});
    t.dots=points.map(p=>({p}));run.disabled=true;
    try{
      if(batch?.error)throw Error(batch.error);
      const recipe=read();renderChosen();
      const unchanged=batch&&savedSettings===JSON.stringify(recipe);
      if(batch&&!unchanged&&!original.checked)t.hiddenUnits=new Set([...batch.members.values()].map(m=>m.section));
      const record=lanes[active].ais;
      if(record){
        const hull=t.catalog.get([...selected][0]);
        description.textContent="AIS · "+record.role+(record.length?" "+record.length+" m":"")+
          " · "+(record.complete?"complete":"partial")+" → "+(selected.size===1?(hull?.title||[...selected][0])+(hull?.length?" "+hull.length+" m":""):selected.size+" hulls");
      }
      for(const [i,path] of lanes.entries())if(path.enabled&&i!==active){
        t.lines.push({points:path.points,color:"#82bfff"});
        if(path.reverse?.length)t.lines.push({points:path.reverse,color:"#eabe74"});
      }
      const units=trafficUnits(recipe),bounds=scenarioBounds(t.doc);
      let outside=0,drawn=0;
      for(const [key,u] of units){
        if(bounds&&!bounds.contains(u.point))outside++;
        if(unchanged)continue;
        const boat=key.startsWith("f"),[index,i]=boat?[0,+key.slice(1)]:key.slice(1).split("m").map(Number);
        const dir=lanes[index].direction;
        const back=dir==="Reverse"||dir==="Both"&&i%2;
        const color=boat?"#91df82":back&&!flow.hidden?"#ffca71":"#81caff";
        t.dots.push({p:u.point,label:boat?"F"+(i+1):lanes.length>1?(index+1)+"."+(i+1):String(i+1),color,course:+u.fields.Heading});
        if(u.fields.Waypoints&&drawn++<40)t.lines.push({points:[u.point,...route(u.fields.Waypoints).filter(w=>w.point).map(w=>w.point)],color:color+"88"});
      }
      const enabled=lanes.filter(l=>l.enabled).length;
      result.textContent=units.size+(units.size===1?" unit":" units")+(fish?" · "+fishCount.value+" fishing":"")+(enabled>1?" · "+enabled+" routes":" · "+points.length+" points")+(outside?" · "+outside+" outside bounds":"");
      check.disabled=false;run.disabled=t.locked;
    }catch(e){result.textContent=e.message;}
    const track=ais.preview();
    if(track){
      t.lines.push({points:track.points,color:"#71d894"});
      t.dots.push({p:track.points[0],label:"Start",color:"#71d894"},{p:track.points.at(-1),label:"End",color:"#71d894"});
      if(!points.length)result.textContent="Preview only · Add route to include this passage";
    }
    t.draw();
  }
  t.catalogLoaded=()=>{
    ais.update();
    if(!selected.size&&!batches.value)reset();
    else refresh();
  };
  const reset=()=>{category.value="All";selected.clear();search.value="";refresh();all(true);};
  function preset(){
    const air=/Air/.test(kind.value),spawn=kind.value==="Spawn circle";
    unit.parentElement.hidden=!spawn;
    unit.value=air?"Aircraft":kind.value==="Biological area"?"Biologic":"Vessel";unit.disabled=!spawn;
    alt.value=air?"20000":"0";speed.value=air?"3":"2";speed.min=air?"2":"-1";
    speed.disabled=kind.value==="Port anchorage";width.value=spawn?"10":"1";
    width.parentElement.firstChild.textContent=spawn?"Radius NM":"Width ± NM";
    width.title=spawn?"Spawn radius":"Maximum distance to either side of the route centerline";
    populate(t.shipping);
    width.parentElement.hidden=!spawn&&kind.selectedIndex>1;
    spawnSettings();wander.parentElement.hidden=spawn||kind.selectedIndex<2||speed.disabled;
    civil.checked=!spawn;reset();
    if(kind.value==="Trade route")poolTypes([...selected].filter(id=>!/^civ_(fv_|.*raft|.*pod)/.test(id)));
    if(kind.value==="Fishing area"||kind.value==="Port anchorage"){
      const subset=[...selected].filter(id=>kind.value==="Fishing area"?/fish|trawl|dhow/i.test(id):!/fish|raft|pod/i.test(id));
      if(subset.length){selected.clear();subset.forEach(id=>selected.add(id));refresh();preview();}
    }
  }
  for(const f of [count,seed,width,alt,speed,wander,fishCount,direction,original,replace,topHeight,topSpeed,course,endCourse,chance,repeats,randomVariant,fuel,movement])f.oninput=preview;
  unit.onchange=()=>{
    const air=/Aircraft|Helicopter/.test(unit.value);
    alt.value=unit.value==="Aircraft"?"20000":air?"500":unit.value==="Submarine"?"-100":"0";
    speed.value=air?"3":"2";spawnSettings();reset();
  };
  civil.onchange=reset;search.oninput=refresh;
  kind.onchange=()=>{
    points.length=0;source=reverse=fish=undefined;editingBack=false;direction.value="Both";name.value="";
    template.value="";lanes=[];active=0;filter.value="";preset();preview();
  };
  batches.onchange=()=>{
    const selectedBatch=saved.get(batches.value),r=selectedBatch?.recipe;
    savedSettings=undefined;
    const drawing=!!t.pick;
    const shouldDraw=!selectedBatch;
    if(drawing!==shouldDraw)t.finish();
    kind.value=r?.kind||trafficKinds[0];kind.disabled=side.disabled=!!selectedBatch;
    kind.onchange(new Event("change"));
    original.checked=replace.checked=false;
    original.parentElement.hidden=replace.parentElement.hidden=detach.hidden=!selectedBatch;
    detach.textContent="Detach units";detach.disabled=t.locked;
    run.lastChild.textContent=r?"Update traffic":"Generate";
    run.ariaLabel=run.title=run.lastChild.textContent;
    t.status("");
    if(selectedBatch?.error){t.status(selectedBatch.error);run.disabled=true;return;}
    if(!r)return;
    name.value=r.name;unit.value=r.unitKind;unit.disabled=true;side.value=r.side;
    alt.value=String(r.altitude);speed.value=String(r.speed);wander.checked=r.wander!==false;
    spawnSettings();
    if(r.spawn){
      const p=r.spawn;
      course.value=String(p.course);endCourse.value=String(p.endCourse);chance.value=String(p.chance);
      topSpeed.value=String(p.topSpeed);topHeight.value=String(p.topHeight);movement.value=p.movement;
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
export function rulerTool(t:Tool){
  const points:Point[]=[];
  const radius=toggle(t.body,"Show radius",true);
  const readout=el("div",t.body,"","tool-stack");
  function refresh(){
    readout.replaceChildren();t.dots=points.map((p,i)=>({p,label:i?"B":"A"}));t.lines=[{points}];
    if(points.length<2)el("p",readout,points.length?"Choose an endpoint.":"Choose two points on the chart.");
    else {
      const [a,b]=points,q=measure(a,b);
      el("strong",readout,q.range.toFixed(2)+" NM · "+(q.range*1.852).toFixed(2)+" km");
      el("p",readout,"True bearing "+q.bearing.toFixed(1)+"° · reverse "+measure(b,a).bearing.toFixed(1)+"°");
      if(radius.checked)t.lines.push({points:circle(a,q.range)});
    }
    points.forEach(p=>el("small",readout,geo(p)));t.draw();
  }
  radius.onchange=refresh;
  t.pick=p=>{if(points.length===2)points.length=0;points.push(p);refresh();};
  t.drag=(p,i)=>{points[i]=p;refresh();};refresh();
}
export function symbolTool(t:Tool) {
  const points:Point[]=[];
  const kind=pick(t.body,"Graphic",["Line","Circle","Label","ThreatArrow","Polygon"]);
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
export function boundsTool(t:Tool) {
  const env=find(t.doc,"Environment");let center=mapCenter(t.doc)??t.point;
  const pole={lat:Number(get(env,"LambertAxisLatitude")),lon:Number(get(env,"LambertAxisLongitude"))};
  const fields=row(t.body),edge=numeric(fields,"Edge NM",Math.round((+get(env,"LambertParallel2")-45)*180)||100,1,5000);
  const angle=numeric(fields,"Rotation °",Math.round(measure(center,pole).bearing)||0,0,360,.1);
  const margin=numeric(t.body,"Margin NM",Number(get(env,"LambertMarginNm")??1),0,500,.1);
  const readout=el("p",t.body);
  const units=t.doc.sections.filter(s=>unitPattern.test(s.name)).map(s=>placement(s,mapCenter(t.doc))?.point).filter(Boolean);
  function changes(){
    const edits=playable(center,number(edge),number(angle),number(margin));
    previewArea(t.doc,edits);return edits;
  }
  function preview(){
    t.guard(()=>{
      const result=playable(center,number(edge),number(angle),number(margin));
      const b=scenarioBounds(parse(editScenario(t.doc.lines.join("\n"),result)));
      if(!b)throw Error("Check the play area settings.");
      t.lines=[{points:b.outline}];t.dots=[{p:center,label:"Center"},{p:destination(center,+edge.value/2,+angle.value),label:"Size / rotate"}];
      readout.textContent=geo(center)+" · "+units.filter(p=>!b.contains(p)).length+" units outside";
      t.draw();
    });
  }
  t.pick=p=>{center=p;preview();};
  t.drag=(p,i)=>{
    if(i===0)center=p;
    else {const q=measure(center,p);edge.value=String(Math.round(q.range*2));angle.value=heading(q.bearing).toFixed(1);}
    preview();
  };
  edge.onchange=angle.onchange=margin.onchange=preview;
  action(t.body,"Fit units",()=>t.guard(()=>{
    const result=fitPlayArea(units,+angle.value);center=result.center;edge.value=String(result.edge);
    preview();if(t.lines[0])t.map.fit(t.lines[0].points);t.draw();
  }),"","screen-full");
  el("small",t.body,"Click to move the center. Drag the outer handle to rotate and resize.");
  applyButton(t,"Update play area",()=>t.commit(changes(),"Environment"));preview();
}
