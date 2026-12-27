import {action,angleInput,applyButton,el,input,numeric,number,pick,row,toggle,type Tool} from "./scenario-toolkit";
import {find,get,geo,createItem,sides,unitPattern,placement,mapCenter} from "./scenario";
import {transferMembers,formationType,rad,historical,singleShip,customStations,deploy,resolveLabel,spawnBatch,formations,moveUnits,measure,heading,destination,fleetFromUnits,type Fleet,type Member,type Spawn} from "./scenario-placement";

export function groupTool(t:Tool) {
  const filter=row(t.body);
  const search=input(filter,"Find group","","search"),nation=pick(filter,"Navy",["All","US","USSR","Saved"]);
  const flags=row(t.body);flags.classList.add("fleet-filters");
  // A group explicitly opened from a campaign roster must remain selectable.
  const singles=toggle(flags,"Hide single ships",!t.roster||!singleShip(t.roster));
  const fictional=toggle(flags,"Hide fictional groups");
  fictional.parentElement.title="Hide presets marked fictional in Stations or with Fictional=True in groups.ini.";
  const list=el("select",t.body,"","fleet-list");list.size=5;list.ariaLabel="Formation presets";
  const details=el("div",t.body,"","tool-stack");
  const library=row(t.body);
  action(library,"Import groups.ini",()=>t.request({type:"groups",import:true}),"","folder-opened");
  const groups=()=>[...t.roster?[t.roster]:[],...t.groups,...historical];
  let current:Fleet;
  function refresh(){
    list.replaceChildren();
    let choice=-1;
    groups().forEach((g,i)=>{
      if((singles.checked&&singleShip(g))||(fictional.checked&&g.fictional))return;
      if(nation.value==="Saved"?!t.groups.includes(g):nation.value!=="All"&&nation.value!==g.nation)return;
      if(![g.name,g.area,g.date,...g.units.map(u=>u.hull||u.type)].join(" ").toLowerCase().includes(search.value.toLowerCase()))return;
      if(g===current)choice=list.options.length;
      list.add(new Option([g.date?.slice(0,4),g.name,g.fictional?"Fictional":""].filter(Boolean).join(" · "),String(i)));
    });
    // Keep the edited name, spacing and member choices when the preset still matches.
    if(choice>=0){list.selectedIndex=choice;return;}
    list.selectedIndex=0;
    select();
  }
  function select() {
    details.replaceChildren();t.dots=[];t.lines=[];t.pick=undefined;t.drag=undefined;t.status("");t.draw();
    current=list.selectedIndex<0?undefined:groups()[+list.value];
    if(!current){el("small",details,"No groups match these filters.");return;}
    const g:Fleet=structuredClone(current);
    const group=row(details),name=input(group,"Formation name",g.name);
    const grouped=toggle(group,"Start in group",true);
    grouped.parentElement.title="Create a mission formation. Uncheck to place the same units independently.";
    grouped.onchange=()=>{name.disabled=!grouped.checked;};
    const params=row(details);
    const side=pick(params,"Side",sides(t.doc),get(find(t.doc,"Mission"),"PlayerTaskforce"));
    let pattern=g.shape||"Loose";
    const saved=g.units.some(m=>m.range!==undefined&&m.bearing!==undefined);
    const shape=pick(params,"Pattern",["LineAstern","LineAbreast","Circle","Loose","Custom"],saved?"Custom":pattern);
    const values=row(details);
    const {field:course}=angleInput(values,"Heading °",0,.1);
    const spacing=numeric(values,"Spacing NM",1.5,.1,500,.1);
    const inset=el("div",details,"","tool-stack");
    const active:Fleet={name:g.name,units:[]};
    const labels=new Map(g.units.map((m,i)=>[m,i+1]));
    const label=(i:number)=>String(labels.get(active.units[i]));
    let plot:ReturnType<typeof stationPlot>;
    if(g.location)el("small",details,g.area||"Approximate original position");
    if(g.unverified&&!g.fictional)el("small",details,"Historical details unverified.","tool-warning");
    if(g.missing?.length)el("small",details,"Omitted in the original group · "+g.missing.join(", "),"tool-warning");
    const hint=el("small",details),members=el("div",details,"","tool-stack");
    let batch:Spawn[]=[];
    const skip=new Set<Member>();
    function move(i:number,range:number,bearing:number,snap:boolean) {
      setStation(active.units[i],range,bearing,+course.value,0,snap?plot.step():0);
      preview();
    }
    function configurePlot() {
      const custom=shape.value==="Custom";
      active.units=g.units.filter(m=>!skip.has(m));
      inset.hidden=!custom;
      if(custom&&(!spacing.value||!spacing.validity.valid))spacing.value="1.5";
      spacing.parentElement.hidden=custom;
      t.drag=undefined;
      if(!custom){pattern=shape.value;return;}
      customStations(active.units,skip,pattern,+spacing.value);
      if(!plot)plot=stationPlot(inset,active,()=>+course.value,move,label);
      else plot.fit();
      t.drag=(p,i,snap)=>{
        if(!i){t.point=p;preview();}
        else {const q=measure(t.point,p);move(i,q.range,q.bearing,snap);}
      };
    }
    function preview(){
      t.guard(()=>{
        batch=[];t.dots=[];t.lines=[];t.draw();
        const custom=shape.value==="Custom";
        if(custom)plot.draw();
        const units=custom?active.units:active.units.map(m=>({...m,range:undefined,bearing:undefined}));
        hint.textContent="";
        if(!units.length||units.some(m=>!m.reference||!t.catalog.has(m.type.toLowerCase())))throw Error("Choose a replacement or skip unresolved entries.");
        batch=deploy({...g,shape:shape.value,units},t.point,number(course),number(spacing),t.catalog);
        t.dots=batch.map((u,i)=>({p:u.point,label:label(i)}));
        t.lines=batch.slice(1).map(u=>({points:[batch[0].point,u.point]}));
        hint.textContent=batch.length+" units · "+geo(t.point)+" · click the chart to place the leader.";
        t.draw();
      });
    }
    t.pick=p=>{t.point=p;preview();};
    course.oninput=spacing.oninput=preview;
    shape.onchange=()=>{configurePlot();preview();};
    function rows(){
      members.replaceChildren();
      g.units.forEach((m,i)=>{
        const box=el("div",members,"","tool-item fleet-member");
        const u=t.catalog.get(m.type?.toLowerCase());
        const top=row(box);
        const match=resolveLabel(u,m.reference||m.hull);
        const enabled=toggle(top,String(i+1)+"  "+(u?.variants?.[match?.toLowerCase()]||m.hull||u?.title||m.type),!skip.has(m));
        enabled.onchange=()=>{if(enabled.checked)skip.delete(m);else skip.add(m);configurePlot();preview();};
        const edit=el("details",box);el("summary",edit,u?.title||"Missing unit · replace");
        const type=input(edit,"Unit ID",m.type);
        type.onchange=()=>{m.type=type.value.trim();m.reference=undefined;rows();};
        if(u){
          m.reference=resolveLabel(u,m.reference||m.hull)||(!m.hull&&!m.reference?"Default":undefined);
          const opts=Object.entries(u.variants??{}).map(([id,v])=>[id.replace(/^./,c=>c.toUpperCase()),v] as [string,string]);
          const variant=pick(edit,"Variant",[[ "","Select variant…" ],"Default",...opts],m.reference??"");
          variant.onchange=()=>{m.reference=variant.value;enabled.nextSibling.textContent=String(i+1)+"  "+(u.variants?.[variant.value.toLowerCase()]||u.title||m.type);preview();};
          if(u.source){
            const source=action(top,"",()=>t.request({type:"unitSource",name:u.name,source:u.source}),"","go-to-file");
            source.ariaLabel="Open "+(u.title||m.type)+" INI";source.title=u.source;
          }
          if(!m.reference)edit.open=true;
        } else edit.open=true;
        if(Array.isArray(m.airWing)){
          for(const a of m.airWing) {
            const aircraft=t.catalog.get(a.type.toLowerCase());
            const sq=pick(edit,a.count+" × "+a.type,["Default",...Object.entries(aircraft?.variants??{}).map(([id,v])=>[id.replace(/^./,c=>c.toUpperCase()),v] as [string,string])],
              a.squadron?resolveLabel(aircraft,a.squadron)||a.squadron:"Default");
            sq.onchange=()=>{a.squadron=sq.value;preview();};
          }
          el("small",box,m.airWing.map(a=>a.count+" × "+(a.squadron||a.type)).join(" · "));
        }else if(m.airWing==="default")el("small",box,"Inherit ship’s air wing");
      });
      preview();
    }
    const controls=row(details);controls.classList.add("tool-apply");
    applyButton(t,"Place group",()=>{
      if(!batch.length)throw Error("Check the group preview.");
      const formation=grouped.checked?{name:name.value,shape:shape.value,spacing:number(spacing)}:undefined;
      const result=spawnBatch(t.doc,side.value,batch,formation);
      t.commit(result.changes,result.ids[0]);
    },controls);
    action(controls,"Fit",()=>{t.map.fit(batch.map(u=>u.point));t.draw();},"","screen-full");
    if(g.location)action(controls,"Original area",()=>{t.point=g.location;preview();t.map.fit(batch.map(u=>u.point));t.draw();});
    configurePlot();rows();
  }
  search.oninput=nation.onchange=singles.onchange=fictional.onchange=refresh;list.onchange=select;
  t.library=groups=>{t.groups=groups;refresh();};
  refresh();
}

function membership(t:Tool,fleets:ReturnType<typeof formations>){
  if(!t.ids.length||t.locked)return;
  const type=formationType(t.ids[0]);
  if(t.ids.some(id=>formationType(id)!==type))return;
  const options:[string,string][]=fleets.filter(g=>g.ids.every(id=>formationType(id)===type)&&
    t.ids.some(id=>!g.ids.includes(id))).map(g=>[g.key.name,g.name+" · "+g.ids.length]);
  if(t.ids.length>1)options.push(["new","New formation"]);
  if(fleets.some(g=>g.ids.some(id=>t.ids.includes(id))))options.push(["","Detach from formation"]);
  if(!options.length)return;
  const box=el("details",t.body);
  el("summary",box,"Move selected units · "+t.ids.length);
  const pane=el("div",box,"","tool-stack");
  for(const id of t.ids)el("small",pane,t.label(find(t.doc,id))+" · "+id);
  const target=pick(pane,"Destination",options);
  const field=input(pane,"Formation name","My formation");
  const preview=el("div",pane,"","tool-stack");
  function review(){
    field.parentElement.hidden=target.value!=="new";preview.replaceChildren();
    try{
      const plan=transferMembers(t.doc,t.ids,target.value,field.value);
      for(const title of plan.updates)el("small",preview,title);
      el("small",preview,"Transfers keep starting positions. Apply any station edits separately first.");
      applyButton(t,"Apply membership",()=>t.commit(plan.changes,t.ids[0]),preview);
    }catch(e){el("small",preview,e.message,"tool-warning");}
  }
  target.onchange=field.oninput=review;review();
}

// A leader-centred, rotatable inset like the station plot in null's editor.
// The main chart keeps its north-up projection and both views edit the same offsets.
function stationPlot(parent:HTMLElement,fleet:Fleet,course:()=>number,move:(i:number,r:number,b:number,snap:boolean)=>void,label=(i:number)=>String(i+1)){
  const bar=row(parent),up=pick(bar,"Orientation",["Heading up","North up"]);
  const fit=()=>{radius=extent();draw();};
  action(bar,"Fit",fit,"","screen-full").title="Fit all members";
  const plot=el("canvas",parent,"","station-plot");
  plot.width=plot.height=600;
  const ctx=plot.getContext("2d"),legend=el("small",parent);
  const extent=()=>Math.max(.25,...fleet.units.map(u=>u.range*1.18));
  let radius=extent(),step=1,drag=-1;
  const rotation=()=>up.value==="Heading up"?course():0;
  const markers=()=>fleet.units.map(({range,bearing})=>{
    const direction=(bearing+course()-rotation())*rad,r=range/radius*130;
    return {x:150+Math.sin(direction)*r,y:150-Math.cos(direction)*r};
  });
  function draw(){
    const order=10**Math.floor(Math.log10(radius/3));
    step=order*[1,2,5,10].find(n=>n*order>=radius/5);
    ctx.setTransform(2,0,0,2,0,0);
    ctx.clearRect(0,0,300,300);ctx.lineWidth=1;
    ctx.strokeStyle="#334e60";ctx.fillStyle="#98b4c7";ctx.font="11px sans-serif";ctx.textAlign="center";
    for(let i=0;i<12;i++){
      const a=(30*i-rotation())*rad,x=Math.sin(a),y=-Math.cos(a);
      ctx.beginPath();ctx.moveTo(150,150);ctx.lineTo(150+130*x,150+130*y);ctx.stroke();
      if(i%3===0)ctx.fillText("NESW"[i/3],150+141*x,154+141*y);
    }
    for(let r=step;r<=radius;r+=step){
      ctx.beginPath();ctx.arc(150,150,r/radius*130,0,Math.PI*2);ctx.stroke();
    }
    const a=(course()-rotation())*rad;
    ctx.strokeStyle="#ffcb69";ctx.beginPath();ctx.moveTo(150,150);ctx.lineTo(150+Math.sin(a)*130,150-Math.cos(a)*130);ctx.stroke();
    ctx.font="bold 11px sans-serif";
    markers().forEach(({x,y},i)=>{
      ctx.fillStyle=i===0?"#ffcb69":drag===i?"#fff":"#77dfef";
      ctx.beginPath();ctx.arc(x,y,9,0,2*Math.PI);ctx.fill();
      ctx.fillStyle="#0a1e2b";ctx.fillText(label(i),x,y+4);
    });
    legend.textContent="Rings every "+Number(step.toFixed(4))+" NM · Scroll to zoom · Shift snaps to rings and 5°";
  }
  const xy=(e:PointerEvent)=>({x:e.offsetX*300/plot.clientWidth,y:e.offsetY*300/plot.clientHeight});
  plot.onpointerdown=e=>{
    if(e.button!==0)return;
    const p=xy(e);
    drag=markers().findLastIndex(({x,y},i)=>i>0&&Math.hypot(x-p.x,y-p.y)<13);
    if(drag>0)plot.setPointerCapture(e.pointerId);
  };
  plot.onpointermove=e=>{
    if(drag<1)return;
    const {x,y}=xy(e);
    move(drag,Math.hypot(x-150,y-150)*radius/130,Math.atan2(x-150,150-y)/rad+rotation(),e.shiftKey);
  };
  plot.onlostpointercapture=()=>{drag=-1;draw();};
  plot.onwheel=e=>{
    e.preventDefault();
    radius=Math.max(.01,Math.min(12000,radius*Math.exp(Math.sign(e.deltaY)*.2)));draw();
  };
  up.onchange=draw;
  return {draw,step:()=>step,fit};
}

function setStation(m:Member,range:number,bearing:number,course:number,reference:number,step:number) {
  const angle=heading(bearing-course);
  m.range=Math.min(12000,step?Math.round(range/step)*step:range);
  m.bearing=step?heading(Math.round((angle+reference)/5)*5-reference):angle;
}

export function stationsTool(t:Tool) {
  const fleets=formations(t.doc),selected=fleets.find(g=>g.ids.includes(t.selected));
  const options:[string,string][]=fleets.map(g=>[g.key.name,g.name+" · "+g.ids.length]);
  if(t.ids.length>1)options.unshift(["selection","Selected units · "+t.ids.length]);
  membership(t,fleets);
  if(!options.length){el("small",t.body,"Shift-click or Shift-drag on the chart to select units.");return;}
  const choice=pick(t.body,"Formation",options,t.ids.length>1?"selection":selected?.key.name);
  const pane=el("div",t.body,"","tool-stack");
  function render(){
    t.lines=[];t.dots=[];t.drag=undefined;t.draw();
    pane.replaceChildren();const source=fleets.find(g=>g.key.name===choice.value),ids=source?.ids||t.ids;
    const fleet=fleetFromUnits(t.doc,ids,source?.name||"My formation",source?.shape);
    const leader=find(t.doc,ids[0]),initial=Number(get(leader,"Heading"))||0;
    let course=initial;
    let center=placement(leader,mapCenter(t.doc)).point;
    const name=input(pane,"Preset name",fleet.name);
    const fictional=toggle(pane,"Fictional group",!!t.groups.find(g=>g.name===fleet.name)?.fictional);
    fictional.parentElement.title="Mark this saved preset as fictional in Place group.";
    el("strong",pane,t.label(leader)+" · leader");
    const tools=row(pane);
    const plot=stationPlot(pane,fleet,()=>course,move);
    const {field:headingField}=angleInput(pane,"Leader heading °",+heading(initial).toFixed(6),.000001);
    const relative=toggle(pane,"Bearings relative to leader");
    const routes=toggle(pane,"Move waypoints too");
    const stations=el("div",pane,"","tool-stack");
    const points=()=>fleet.units.map(m=>destination(center,m.range,m.bearing+course));
    const preview=()=>{
      plot.draw();
      const ps=points();
      t.dots=ps.map((p,i)=>({p,label:String(i+1)}));
      t.lines=ps.slice(1).map(p=>({points:[center,p]}));t.draw();
    };
    const fields=new Map<number,()=>void>();
    const reference=()=>relative.checked?0:course;
    for(const [i,m] of fleet.units.entries())if(i){
      const box=el("div",stations,"","tool-item");
      el("strong",box,(i+1)+"  "+t.label(find(t.doc,ids[i])));
      const line=row(box);
      const r=numeric(line,"Range NM",+m.range.toFixed(3),0,12000,.001);
      r.required=true;
      const bearing=()=>+heading(m.bearing+reference()).toFixed(2);
      const b=angleInput(line,"Bearing °",bearing(),.01,{relative:()=>relative.checked});
      fields.set(i,()=>{
        r.value=String(+m.range.toFixed(3));
        b.set(bearing());
      });
      r.onchange=()=>t.guard(()=>{m.range=number(r);preview();});
      b.field.oninput=()=>t.guard(()=>{m.bearing=heading(number(b.field)-reference());preview();});
    }
    function move(i:number,r:number,b:number,snap:boolean){
      setStation(fleet.units[i],r,b,course,reference(),snap?plot.step():0);
      fields.get(i)?.();preview();
    }
    t.drag=(p,i,snap)=>{
      if(!i){center={...center,...p};preview();}
      else {const q=measure(center,p);move(i,q.range,q.bearing,snap);}
    };
    function refreshBearings() {
      fields.forEach(sync=>sync());
      preview();
    }
    headingField.oninput=()=>t.guard(()=>{course=number(headingField);refreshBearings();});
    relative.onchange=refreshBearings;preview();
    action(tools,"Fit stations",()=>{t.map.fit(points());t.draw();},"","screen-full");
    function valid() {
      const invalid=pane.querySelector<HTMLInputElement>("input:invalid");
      if(invalid)invalid.reportValidity();
      return !invalid;
    }
    action(tools,"Save preset",()=>{
      if(!name.value.trim()||!valid())return;
      t.request({type:"groups",save:{...fleet,name:name.value.trim(),fictional:fictional.checked}});
      t.library=()=>t.status("Saved in Place group · "+name.value);
    },"","save");
    applyButton(t,source?"Apply positions":"Create formation",()=>{
      if(!valid())return;
      const targets=new Map(points().map((p,i)=>[ids[i],p]));
      const changes=moveUnits(t.doc,targets,routes.checked,true);
      if(course!==initial)changes.push({section:ids[0],key:"Heading",value:String(course)});
      if(!source) {
        if(fleets.some(g=>g.ids.some(id=>ids.includes(id))))throw Error("Use Move selected units → New formation to transfer existing members first.");
        if(ids.some(id=>formationType(id)!==formationType(ids[0])))throw Error("Choose compatible units on one side.");
        const side=unitPattern.exec(ids[0])[1];
        if(ids.some(id=>unitPattern.exec(id)[1]!==side))throw Error("Choose units on one side.");
        changes.push(...createItem(t.doc,"Formation",side,name.value,center,ids).changes);
      }
      t.commit(changes,ids[0]);
    });
  }
  choice.onchange=()=>t.guard(render);render();
}
