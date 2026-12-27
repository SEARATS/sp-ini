import {type Tool,row,el,pick,applyButton,input,numeric,number,action,multiPoint,toggle} from "./scenario-toolkit";
import {spawnBatch,measure,circle,destination,heading} from "./scenario-placement";
import {find,get,mapCenter,sides,geo,placement,type Point,route,editScenario,unitPattern} from "./scenario";
import {parse} from "./ini";
import {generateTraffic,trafficKinds,sketch,playable,previewArea,fitPlayArea,graphic} from "./scenario-drawing";
import {scenarioBounds} from "./scenario-bounds";
import {symbolColors} from "./scenario-symbols";

export function trafficTool(t:Tool){
  const points:Point[]=[],kind=pick(t.body,"Traffic",trafficKinds);
  const line=row(t.body);
  const side=pick(line,"Side",sides(t.doc),get(find(t.doc,"Mission"),"NeutralTaskforce")||"Neutral");
  const unit=pick(line,"Unit type",["Vessel","Aircraft","Biologic","Helicopter","Submarine"]);
  const sizes=row(t.body),count=numeric(sizes,"Count",8,1,500),seed=numeric(sizes,"Seed",17,0,999999);
  const limits=row(t.body),width=numeric(limits,"Spread NM",1,0,500,.1),alt=numeric(limits,"Height ft",0,-35000,70000),speed=numeric(limits,"Telegraph",2,-1,5);
  const wander=toggle(t.body,"Loop between area points",true);
  const fleet=el("details",t.body),summary=el("summary",fleet);
  const civil=toggle(fleet,"Civilian types only",true);
  const search=input(fleet,"Filter types","","search"),buttons=row(fleet);
  const pool=el("div",fleet,"","tool-stack type-pool");
  const selected=new Set<string>();
  function refresh(){
    pool.replaceChildren();
    for(const u of t.catalog.values()) {
      if(!u.kinds.some(k=>k.toLowerCase()===unit.value.toLowerCase()))continue;
      if(civil.checked&&unit.value!=="Biologic"&&!/^civ_/i.test(u.name))continue;
      if(!(u.title+" "+u.name).toLowerCase().includes(search.value.toLowerCase()))continue;
      const check=toggle(pool,u.title||u.name,selected.has(u.name));check.value=u.name;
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
  const template=pick(t.body,"Copy path from",["Draw on chart",...t.doc.sections.filter(s=>get(s,"Waypoints")).map(s=>[s.name,t.label(s)] as [string,string])]);
  template.onchange=()=>{
    const s=find(t.doc,template.value),origin=mapCenter(t.doc);points.length=0;
    if(s){
      const start=placement(s,origin)?.point;
      if(start)points.push(start);
      for(const r of route(get(s,"Waypoints"),origin))if(r.point)points.push(r.point);
    }
    preview();
  };
  multiPoint(t,points,preview);
  const result=el("p",t.body),tools=row(t.body);
  const report=el("small",t.body);
  let revision=0;
  const check=action(t.body,"Check terrain",async()=>{
    const current=revision,units=generate();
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
  const run=applyButton(t,"Generate",()=>{
    const batch=spawnBatch(t.doc,side.value,generate(),undefined);
    t.commit(batch.changes,batch.ids[0]);
  },tools);
  action(tools,"Reroll",()=>{seed.value=String((+seed.value+1)%1000000);preview();},"","refresh");
  action(tools,"Clear drawing",()=>{points.length=0;preview();});
  function generate(){
    return generateTraffic({points,types:[...selected],count:number(count),spread:number(width),seed:number(seed),altitude:number(alt),speed:number(speed),
      unitKind:unit.value,kind:kind.value,wander:wander.checked});
  }
  function preview(){
    revision++;report.textContent="";check.disabled=true;
    check.hidden=/Aircraft|Helicopter/.test(unit.value);
    if(kind.value==="Spawn circle"&&points.length>1)points.splice(0,points.length-1);
    summary.textContent="Unit pool · "+selected.size+" selected";
    t.lines=[{points:sketch(kind.value,points,+width.value)}];
    t.dots=points.map(p=>({p}));run.disabled=true;
    try{
      const units=generate();
      const bounds=scenarioBounds(t.doc);
      let outside=0;
      for(const [i,u] of units.entries()){
        if(bounds&&!bounds.contains(u.point))outside++;
        t.dots.push({p:u.point,label:String(i+1)});
        if(u.fields.Waypoints&&i<30)t.lines.push({points:[u.point,...route(u.fields.Waypoints).filter(w=>w.point).map(w=>w.point)],color:"#81c8ff73"});
      }
      result.textContent=units.length+" units · "+points.length+" points"+(outside?" · "+outside+" outside bounds":"");
      check.disabled=false;run.disabled=t.locked;
    }catch(e){result.textContent=e.message;}
    t.draw();
  }
  const reset=()=>{selected.clear();search.value="";refresh();all(true);};
  function preset(){
    const air=/Air/.test(kind.value),spawn=kind.value==="Spawn circle";
    unit.value=air?"Aircraft":kind.value==="Biological area"?"Biologic":"Vessel";unit.disabled=!spawn;
    alt.value=air?"20000":"0";speed.value=air?"3":"2";speed.min=air?"2":"-1";
    speed.disabled=kind.value==="Port anchorage";width.value=spawn?"10":"1";
    width.parentElement.firstChild.textContent=spawn?"Radius NM":"Spread NM";
    width.parentElement.hidden=!spawn&&kind.selectedIndex>1;
    wander.parentElement.hidden=kind.selectedIndex<2||speed.disabled;
    civil.checked=!spawn;reset();
    if(kind.value==="Fishing area"||kind.value==="Port anchorage"){
      const subset=[...selected].filter(id=>kind.value==="Fishing area"?/fish|trawl|dhow/i.test(id):!/fish|raft|pod/i.test(id));
      if(subset.length){selected.clear();subset.forEach(id=>selected.add(id));refresh();preview();}
    }
  }
  for(const f of [count,seed,width,alt,speed,wander])f.oninput=preview;
  unit.onchange=()=>{
    const air=/Aircraft|Helicopter/.test(unit.value);
    alt.value=unit.value==="Aircraft"?"20000":air?"500":unit.value==="Submarine"?"-100":"0";
    speed.value=air?"3":"2";speed.min=air?"2":"-1";reset();
  };
  civil.onchange=reset;search.oninput=refresh;kind.onchange=preset;preset();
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
