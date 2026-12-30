import {action,addSearch,angleInput,applyButton,el,input,numeric,number,pick,row,toggle,type Tool} from "./scenario-toolkit";
import {find,get,geo,createItem,sides,unitPattern,placement,mapCenter} from "./scenario";
import {placementIcon} from "./scenario-symbols";
import {transferMembers,formationType,rad,historical,singleShip,stationLayout,deploy,resolveLabel,spawnBatch,formationChoices,moveUnits,measure,heading,destination,fleetFromUnits,type Fleet,type Member,type Spawn} from "./scenario-placement";

export function groupTool(t:Tool) {
  const search=addSearch(t.body,"Find group");
  const filters=row(t.body);
  const nation=pick(filters,"Library",["All","US","USSR","Saved","Scenarios","Campaigns"]);
  const domain=pick(filters,"Units",["All","Ships","Aircraft","Ground"]);
  const flags=row(t.body);flags.classList.add("fleet-filters");
  // A group explicitly opened from a campaign roster must remain selectable.
  const singles=toggle(flags,"Hide single ships",!t.roster||!singleShip(t.roster));
  const fictional=toggle(flags,"Hide fictional groups");
  fictional.parentElement.title="Hide scenario and campaign groups and presets marked fictional.";
  const list=el("select",t.body,"","fleet-list");list.size=5;list.ariaLabel="Formation presets";
  const details=el("div",t.body,"","tool-stack");
  const library=row(t.body);
  action(library,"Import groups.ini",()=>t.request({type:"groups",import:true}),"","folder-opened");
  const groups=()=>[...t.roster?[t.roster]:[],...t.groups,...historical,...t.presets??[]];
  const campaign=(path:string)=>/\bcampaigns[\\/]/i.test(path);
  const category=(m:Member)=>m.kind==="LandUnit"?"Ground":m.kind==="Aircraft"||m.kind==="Helicopter"?"Aircraft":"Ships";
  let current:Fleet;
  function refresh(){
    list.replaceChildren();
    const query=search.value.trim().toLowerCase().replace(/\bsa(?=\d)/g,"sa-");
    let choice=-1;
    groups().forEach((g,i)=>{
      if((singles.checked&&singleShip(g))||(fictional.checked&&g.fictional))return;
      if(domain.value!=="All"&&!g.units.some(m=>category(m)===domain.value))return;
      if(nation.value==="Campaigns"||nation.value==="Scenarios"){
        if(!g.sources?.some(path=>campaign(path)===(nation.value==="Campaigns")))return;
      }else if(nation.value==="Saved"?!t.groups.includes(g):nation.value!=="All"&&nation.value!==g.nation)return;
      if(![g.name,g.area,g.date,...g.aliases??[],...g.sources??[],...g.units.flatMap(u=>[u.hull,u.type,t.catalog.get(u.type?.toLowerCase())?.title])].join(" ").toLowerCase().includes(query))return;
      if(g===current)choice=list.options.length;
      const source=g.sources?.[0]?.split(/[\\/]/).pop().replace(/\.ini$/i,"");
      list.add(new Option([g.date?.slice(0,4),g.name,g.units.every(m=>m.kind==="LandUnit")?g.units.length+" units":"",source,g.inferred?"Inferred":g.fictional?"Fictional":""].filter(Boolean).join(" · "),String(i)));
    });
    // Keep the edited name, spacing and member choices when the preset still matches.
    if(choice>=0){list.selectedIndex=choice;return;}
    list.selectedIndex=0;
    select();
  }
  function select() {
    details.replaceChildren();t.dots=[];t.lines=[];t.pick=undefined;t.aim=undefined;t.status("");t.draw();
    current=list.selectedIndex<0?undefined:groups()[+list.value];
    if(!current){el("small",details,"No groups match these filters.");return;}
    const g:Fleet=structuredClone(current);
    const group=row(details),name=input(group,"Formation name",g.name);
    const grouped=toggle(group,"Start in group",true);
    grouped.parentElement.title="Create a mission formation. Uncheck to place the same units independently.";
    grouped.onchange=()=>{name.disabled=!grouped.checked;};
    const params=row(details);
    const side=pick(params,"Side",sides(t.doc),get(find(t.doc,"Mission"),"PlayerTaskforce"));
    const saved=g.units.some(m=>m.range!==undefined&&m.bearing!==undefined);
    const shape=pick(params,"Pattern",["LineAstern","LineAbreast","Circle","Vic","Loose"],saved||!g.shape||g.shape==="Custom"?"Loose":g.shape);
    const values=row(details);
    const {field:course,set:setCourse}=angleInput(values,"Heading °",0,.1);
    const spacing=numeric(values,"Spacing NM",g.spacing??1.5,.1,500,.01);
    let included:Member[]=[],units:Member[]=[];
    const label=(i:number)=>String(g.units.indexOf(included[i])+1);
    if(g.sources?.length){
      const info=el("details",details);
      el("summary",info,(g.inferred?"Inferred site":"Mission formation")+" · "+g.units.length+" units");
      if(g.aliases?.length)el("small",info,"Original names · "+g.aliases.join(", "));
      for(const source of g.sources)el("small",info,source);
      if(g.inferred)el("small",info,"Nearby ground objects on the same side, within 2 NM of the first unit.");
    }else if(g.location)el("small",details,g.area||"Approximate original position");
    if(g.unverified&&!g.fictional)el("small",details,"Historical details unverified.","tool-warning");
    if(g.missing?.length)el("small",details,"Missing in the original group · "+g.missing.join(", "),"tool-warning");
    const hint=el("small",details),members=el("div",details,"","tool-stack");
    let batch:Spawn[]=[];
    const skip=new Set<Member>();
    const project=(point:Tool["point"],angle:number)=>deploy({...g,shape:shape.value,units},point,angle,number(spacing),t.catalog);
    const mission=find(t.doc,"Mission");
    function plot(batch:Spawn[]){
      t.dots=batch.map((u,i)=>u.kind==="LandUnit"
        ?{p:u.point,icon:placementIcon(mission,side.value,u.kind,t.catalog.get(u.type.toLowerCase())?.classification,u.type)}
        :{p:u.point,label:label(i),course:Number(u.fields.Heading)});
      t.lines=batch.slice(1).filter(u=>u.kind!=="LandUnit"&&batch[0].kind!=="LandUnit").map(u=>({points:[batch[0].point,u.point]}));
      t.draw();
    }
    function preview(){
      t.guard(()=>{
        batch=[];
        hint.textContent="";
        try{
          if(!units.length||units.some(m=>!m.reference||!t.catalog.has(m.type.toLowerCase())))throw Error("Choose a replacement or skip unresolved entries.");
          batch=project(t.point,number(course));
          hint.textContent=batch.length+" units · "+geo(t.point)+" · Click to position the leader or drag to set heading.";
        }finally{plot(batch);}
      });
    }
    // Keep the previous placement until release so a cancelled drag is reversible.
    let initialCourse:number;
    t.aim=(p,angle)=>{
      if(!batch.length)return;
      initialCourse??=number(course);
      setCourse(angle??initialCourse);
      if(!p)initialCourse=undefined;
      plot(p?project(p,number(course)):batch);
    };
    t.pick=(p,angle)=>{
      t.point=p;
      if(angle!==undefined)setCourse(angle);
      initialCourse=undefined;
      preview();
    };
    function layout(){
      const preserve=saved&&shape.value==="Loose";
      spacing.parentElement.hidden=preserve;
      if(preserve&&(!spacing.value||!spacing.validity.valid))spacing.value="1.5";
      included=g.units.filter(m=>!skip.has(m));
      units=stationLayout(included,shape.value,spacing.validity.valid?+spacing.value:1.5);
      preview();
    }
    side.onchange=course.oninput=preview;
    shape.onchange=spacing.oninput=layout;
    function rows(){
      members.replaceChildren();
      g.units.forEach((m,i)=>{
        const box=el("div",members,"","tool-item fleet-member");
        const u=t.catalog.get(m.type?.toLowerCase());
        const edit=el("details",box),top=el("summary",edit,"","tool-row");
        el("span",top,"","codicon codicon-chevron-right");
        const enabled=el("input",top);enabled.type="checkbox";enabled.checked=!skip.has(m);
        const title=el("span",top);
        function updateTitle(label:string){
          title.textContent=(i+1)+"  "+label;
          title.title=u?.title||"Missing unit · replace";
          enabled.ariaLabel="Include "+title.textContent;
        }
        const match=resolveLabel(u,m.reference||m.hull);
        updateTitle(u?.variants?.[match?.toLowerCase()]||m.hull||u?.title||m.type);
        enabled.onchange=()=>{if(enabled.checked)skip.delete(m);else skip.add(m);layout();};
        if(!u)el("small",edit,"Missing unit · replace","tool-warning");
        const type=input(edit,"Unit ID",m.type);
        type.onchange=()=>{m.type=type.value.trim();m.reference=undefined;rows();};
        if(u){
          m.reference=resolveLabel(u,m.reference||m.hull)||(g.sources&&m.reference)||(!m.hull&&!m.reference?"Default":undefined);
          const opts=Object.entries(u.variants??{}).map(([id,v])=>[id.replace(/^./,c=>c.toUpperCase()),v] as [string,string]);
          const variant=pick(edit,"Variant",[[ "","Select variant…" ],"Default",...opts],m.reference??"");
          variant.onchange=()=>{m.reference=variant.value;updateTitle(u.variants?.[variant.value.toLowerCase()]||u.title||m.type);layout();};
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
      layout();
    }
    const controls=row(details);controls.classList.add("tool-apply");
    applyButton(t,"Place group",()=>{
      if(!batch.length)throw Error("Check the group preview.");
      const formation=grouped.checked?{name:name.value,shape:shape.value,spacing:number(spacing)}:undefined;
      const result=spawnBatch(t.doc,side.value,batch,formation);
      t.commit(result.changes,result.ids[0]);
    },controls);
    function fitGroup(){
      const site=batch.length>1&&batch.every(u=>u.kind==="LandUnit");
      t.map.fit(batch.map(u=>u.point),undefined,site?Infinity:undefined);
      t.draw();
    }
    action(controls,"Fit",fitGroup,"","screen-full");
    if(g.location)action(controls,"Original area",()=>{t.point=g.location;preview();fitGroup();});
    rows();
  }
  search.oninput=nation.onchange=domain.onchange=singles.onchange=fictional.onchange=refresh;list.onchange=select;
  t.catalogLoaded=refresh;
  t.library=groups=>{t.groups=groups;refresh();};
  refresh();
}

function membership(t:Tool,fleets:ReturnType<typeof formationChoices>){
  if(!t.ids.length||t.locked)return;
  const type=formationType(t.ids[0]);
  if(t.ids.some(id=>formationType(id)!==type))return;
  const options:[string,string][]=fleets.filter(g=>g.ids.every(id=>formationType(id)===type)&&
    t.ids.some(id=>!g.ids.includes(id))).map(g=>[g.key.name,g.label+" ("+g.ids.length+")"]);
  if(t.ids.length>1)options.push(["new","New formation"]);
  if(fleets.some(g=>g.ids.some(id=>t.ids.includes(id))))options.push(["","Detach from formation"]);
  if(!options.length)return;
  const box=el("details",t.body);
  const summary=el("summary",box,"Move selected units · "+t.ids.length);
  const updateTitle=()=>{summary.title=t.ids.map(id=>t.label(find(t.doc,id))+" · "+id).join("\n");};
  updateTitle();
  const pane=el("div",box,"","tool-stack");
  const target=pick(pane,"Target",options);
  const field=input(pane,"Formation name","My formation");
  const preview=el("div",pane,"","tool-stack");
  function review(){
    field.parentElement.hidden=target.value!=="new";preview.replaceChildren();
    try{
      const plan=transferMembers(t.doc,t.ids,target.value,field.value);
      const apply=applyButton(t,"Apply membership",()=>t.commit(plan.changes,t.ids[0]),preview);
      apply.title=[...plan.updates,"Transfers keep starting positions. Apply any station edits separately first."].join("\n");
    }catch(e){el("small",preview,e.message,"tool-warning");}
  }
  target.onchange=field.oninput=review;review();
  return updateTitle;
}

// A leader-centred, rotatable inset like the station plot in null's editor.
function stationPlot(parent:HTMLElement,fleet:Fleet,course:()=>number,move:(i:number,r:number,b:number,snap:boolean)=>void){
  const frame=el("div",parent,"","station-frame");
  const plot=el("canvas",frame,"","station-plot editable");
  let relative=true;
  const orientation=action(frame,"",()=>{relative=!relative;draw();},"station-orientation");
  const fit=action(frame,"",()=>{radius=extent();draw();},"station-fit","screen-full");
  fit.title=fit.ariaLabel="Fit all stations";
  plot.width=plot.height=600;
  const ctx=plot.getContext("2d"),legend=el("small",parent);
  const extent=()=>Math.max(.25,...fleet.units.map(u=>u.range*1.18));
  let radius=extent(),step=1,drag=-1;
  const rotation=()=>relative?course():0;
  const markers=()=>fleet.units.map(({range,bearing})=>{
    const direction=(bearing+course()-rotation())*rad,r=range/radius*130;
    return {x:150+Math.sin(direction)*r,y:150-Math.cos(direction)*r};
  });
  function draw(){
    orientation.title=orientation.ariaLabel=relative?"Heading up · Switch to north up":"North up · Switch to heading up";
    orientation.className="station-orientation codicon codicon-"+(relative?"arrow-up":"compass");
    const order=10**Math.floor(Math.log10(radius/3));
    step=order*[1,2,5,10].find(n=>n*order>=radius/5);
    ctx.setTransform(2,0,0,2,0,0);
    ctx.clearRect(0,0,300,300);ctx.lineWidth=1;
    ctx.strokeStyle="#334e60";ctx.fillStyle="#98b4c7";ctx.font="11px sans-serif";ctx.textAlign="center";
    for(let i=0;i<12;i++){
      const a=30*i*rad,x=Math.sin(a),y=-Math.cos(a);
      ctx.beginPath();ctx.moveTo(150,150);ctx.lineTo(150+130*x,150+130*y);ctx.stroke();
      if(!relative&&i%3===0)ctx.fillText("NESW"[i/3],150+141*x,154+141*y);
    }
    for(let r=step;r<=radius;r+=step){
      ctx.beginPath();ctx.arc(150,150,r/radius*130,0,Math.PI*2);ctx.stroke();
    }
    const a=(course()-rotation())*rad;
    ctx.save();ctx.translate(150,150);ctx.rotate(a);
    ctx.strokeStyle="#ffcb69";ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-130);ctx.stroke();
    if(relative){
      ctx.fillStyle="#ffcb69";ctx.beginPath();ctx.moveTo(0,-139);ctx.lineTo(-5,-126);ctx.lineTo(5,-126);ctx.fill();
    }
    ctx.restore();
    const points=markers();
    for(let r=step;r<=radius;r+=step){
      const text=Number(r.toFixed(4))+" NM",w=ctx.measureText(text).width+5;
      const d=r/radius*130;
      for(const angle of [225,135,315,45]){
        const x=150+Math.sin(angle*rad)*d,y=150-Math.cos(angle*rad)*d;
        if(points.some(p=>Math.abs(x-p.x)<w/2+10&&Math.abs(y-p.y)<18))continue;
        ctx.fillStyle="#102333";ctx.fillRect(x-w/2,y-7,w,14);
        ctx.fillStyle="#b7d0de";ctx.fillText(text,x,y+4);break;
      }
    }
    ctx.font="bold 11px sans-serif";
    points.forEach(({x,y},i)=>{
      ctx.fillStyle=i===0?"#ffcb69":drag===i?"#fff":"#77dfef";
      ctx.beginPath();ctx.arc(x,y,9,0,2*Math.PI);ctx.fill();
      ctx.fillStyle="#0a1e2b";ctx.fillText(String(i+1),x,y+4);
    });
    legend.textContent="Scroll to zoom · Shift snaps to rings and 5°";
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
  return {draw,step:()=>step};
}

function setStation(m:Member,range:number,bearing:number,course:number,reference:number,step:number) {
  const angle=heading(bearing-course);
  m.range=Math.min(12000,step?Math.round(range/step)*step:range);
  m.bearing=step?heading(Math.round((angle+reference)/5)*5-reference):angle;
}

export function stationsTool(t:Tool,inline=false) {
  const current=t.selected?.toLowerCase();
  const fleets=formationChoices(t.doc),selected=fleets.find(g=>g.ids.some(id=>id.toLowerCase()===current));
  const options:[string,string][]=fleets.filter(g=>!inline||g===selected).map(g=>[g.key.name,g.label+" ("+g.ids.length+")"]);
  if(t.ids.length>1)options.unshift(["selection","Selected units · "+t.ids.length]);
  const updateTitle=membership(t,fleets);
  let updateLabels:()=>void;
  t.catalogLoaded=()=>{updateTitle?.();updateLabels?.();};
  if(!options.length){el("small",t.body,"Shift-click other units on the chart to create a formation.");return;}
  const choice=pick(t.body,"Formation",options,t.ids.length>1?"selection":selected?.key.name);
  choice.parentElement.hidden=inline&&options.length===1;
  const pane=el("div",t.body,"","tool-stack");
  function render(){
    t.lines=[];t.dots=[];t.drag=undefined;t.draw();
    pane.replaceChildren();const source=fleets.find(g=>g.key.name===choice.value),ids=source?.ids||t.ids;
    t.formation={name:source?.name||"Selected units",ids};
    const fleet=fleetFromUnits(t.doc,ids,source?.name||"My formation",source?.shape);
    const leader=find(t.doc,ids[0]),initial=Number(get(leader,"Heading"))||0;
    let course=initial;
    let center=placement(leader,mapCenter(t.doc)).point;
    const labels=[el("strong",pane)];
    // Refresh names in place so a late catalog never resets station edits.
    updateLabels=()=>labels.forEach((label,i)=>{
      const name=t.label(find(t.doc,ids[i]));
      label.textContent=i?(i+1)+"  "+name:name+" · leader";
    });
    const plot=stationPlot(pane,fleet,()=>course,move);
    const {field:headingField}=angleInput(pane,"Leader heading °",+heading(initial).toFixed(6),.000001);
    headingField.parentElement.classList.add("station-heading");
    const relative=toggle(pane,"Bearings relative to leader");
    const routes=toggle(pane,"Move waypoints too");
    const stations=el("div",pane,"","tool-stack station-list");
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
      const box=el("div",stations,"","tool-item station-member");
      labels.push(el("strong",box));
      const r=numeric(box,"Range NM",+m.range.toFixed(3),0,12000,.001);
      r.required=true;
      const bearing=()=>+heading(m.bearing+reference()).toFixed(2);
      const b=angleInput(box,"Bearing °",bearing(),.01,{relative:()=>relative.checked});
      for(const field of [r,b.field]){
        const label=field.parentElement;
        label.title=field.ariaLabel;
        const caption=el("span",label);
        const [name,unit]=field.ariaLabel.split(" ");
        el("span",caption,name+" ");
        caption.append(unit);
        label.firstChild.replaceWith(caption);
      }
      fields.set(i,()=>{
        r.value=String(+m.range.toFixed(3));
        b.set(bearing());
      });
      r.onchange=()=>t.guard(()=>{m.range=number(r);preview();});
      b.field.oninput=()=>t.guard(()=>{m.bearing=heading(number(b.field)-reference());preview();});
    }
    updateLabels();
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
    action(pane,"Fit stations on chart",()=>{t.map.fit(points(),undefined,Infinity);t.draw();},"","screen-full");
    function valid() {
      const invalid=pane.querySelector<HTMLInputElement>("input:invalid");
      if(invalid)invalid.reportValidity();
      return !invalid;
    }
    const preset=el("details",pane);
    el("summary",preset,"Formation preset");
    const name=input(preset,source?"Preset name":"Formation name",fleet.name);
    const fictional=toggle(preset,"Fictional group",!!t.groups.find(g=>g.name===fleet.name)?.fictional);
    fictional.parentElement.title="Mark this saved preset as fictional in Place group.";
    action(preset,"Save preset",()=>{
      if(!name.value.trim()||!valid())return;
      t.request({type:"groups",save:{...fleet,name:name.value.trim(),fictional:fictional.checked}});
      t.library=()=>t.status("Saved in Place group · "+name.value);
    },"","save");
    if(!source)preset.before(name.parentElement);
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
      t.commit(changes,inline?t.selected:ids[0]);
    },pane);
  }
  choice.onchange=()=>t.guard(render);render();
}
