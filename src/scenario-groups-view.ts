import {action,applyButton,el,input,numeric,number,pick,row,toggle,type Tool} from "./scenario-toolkit";
import {find,get,geo,createItem,sides,unitPattern,placement,mapCenter} from "./scenario";
import {historical,deploy,resolveLabel,spawnBatch,formations,moveUnits,measure,heading,destination,fleetFromUnits,type Fleet,type Member,type Spawn} from "./scenario-placement";

export function groupTool(t:Tool) {
  const filter=row(t.body);
  const search=input(filter,"Find group","","search"),nation=pick(filter,"Navy",["All","US","USSR","Saved"]);
  const list=el("select",t.body,"","fleet-list");list.size=5;list.ariaLabel="Formation presets";
  const details=el("div",t.body,"","tool-stack");
  const library=row(t.body);
  action(library,"Import groups.ini",()=>t.request({type:"groups",import:true}),"","folder-opened");
  const groups=()=>[...t.roster?[t.roster]:[],...t.groups,...historical];
  function refresh(){
    const choice=list.value;
    list.replaceChildren();
    groups().forEach((g,i)=>{
      if(nation.value==="Saved"?!t.groups.includes(g):nation.value!=="All"&&nation.value!==g.nation)return;
      if(![g.name,g.area,g.date,...g.units.map(u=>u.hull||u.type)].join(" ").toLowerCase().includes(search.value.toLowerCase()))return;
      list.add(new Option([g.date?.slice(0,4),g.name].filter(Boolean).join(" · "),String(i)));
    });
    if(Array.from(list.options).some(o=>o.value===choice))list.value=choice;
    else list.selectedIndex=0;
    select();
  }
  function select() {
    details.replaceChildren();t.dots=[];t.lines=[];t.pick=undefined;t.draw();
    if(list.selectedIndex<0)return;
    const g:Fleet=structuredClone(groups()[+list.value]);
    const name=input(details,"Formation name",g.name);
    const params=row(details);
    const side=pick(params,"Side",sides(t.doc),get(find(t.doc,"Mission"),"PlayerTaskforce"));
    const shape=pick(params,"Pattern",["LineAstern","LineAbreast","Circle","Loose"],g.shape||"Loose");
    const values=row(details);
    const course=numeric(values,"Heading °",0,0,360,.1),spacing=numeric(values,"Spacing NM",1.5,.1,500,.1);
    if(g.location)el("small",details,g.area||"Approximate original position");
    if(g.unverified)el("small",details,"Historical details unverified.","tool-warning");
    if(g.missing?.length)el("small",details,"Omitted in the original group · "+g.missing.join(", "),"tool-warning");
    const hint=el("small",details),members=el("div",details,"","tool-stack");
    let batch:Spawn[]=[];
    const skip=new Set<Member>();
    function preview(){
      t.guard(()=>{
        batch=[];t.dots=[];t.lines=[];t.draw();
        const units=g.units.filter(m=>!skip.has(m));
        if(!units.length||units.some(m=>!m.reference||!t.catalog.has(m.type.toLowerCase())))throw Error("Choose a replacement or skip unresolved entries.");
        batch=deploy({...g,shape:shape.value,units},t.point,number(course),number(spacing),t.catalog);
        t.dots=batch.map((u,i)=>({p:u.point,label:String(i+1)}));
        t.lines=batch.slice(1).map(u=>({points:[batch[0].point,u.point]}));
        hint.textContent=batch.length+" units · "+geo(t.point)+" · click the chart to place the leader.";
        t.draw();
      });
    }
    t.pick=p=>{t.point=p;preview();};
    course.oninput=spacing.oninput=shape.onchange=preview;
    function rows(){
      members.replaceChildren();
      g.units.forEach((m,i)=>{
        const box=el("div",members,"","tool-item");
        const u=t.catalog.get(m.type?.toLowerCase());
        const top=row(box);
        const match=resolveLabel(u,m.reference||m.hull);
        const enabled=toggle(top,String(i+1)+"  "+(u?.variants?.[match?.toLowerCase()]||m.hull||u?.title||m.type),!skip.has(m));
        enabled.onchange=()=>{if(enabled.checked)skip.delete(m);else skip.add(m);preview();};
        const edit=el("details",box);el("summary",edit,u?.title||"Missing unit · replace");
        const type=input(edit,"Unit ID",m.type);
        type.onchange=()=>{m.type=type.value.trim();m.reference=undefined;rows();};
        if(u){
          m.reference=resolveLabel(u,m.reference||m.hull)||(!m.hull&&!m.reference?"Default":undefined);
          const opts=Object.entries(u.variants??{}).map(([id,v])=>[id.replace(/^./,c=>c.toUpperCase()),v] as [string,string]);
          const variant=pick(edit,"Variant",[[ "","Select variant…" ],"Default",...opts],m.reference??"");
          variant.onchange=()=>{m.reference=variant.value;enabled.nextSibling.textContent=String(i+1)+"  "+(u.variants?.[variant.value.toLowerCase()]||u.title||m.type);preview();};
          if(u.source)action(edit,u.source,()=>t.request({type:"unitSource",name:u.name,source:u.source}),"tool-link","go-to-file");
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
      const result=spawnBatch(t.doc,side.value,batch,{name:name.value,shape:shape.value,spacing:number(spacing)});
      t.commit(result.changes,result.ids[0]);
    },controls);
    action(controls,"Fit",()=>{t.map.fit(batch.map(u=>u.point));t.draw();},"","screen-full");
    if(g.location)action(controls,"Original area",()=>{t.point=g.location;preview();t.map.fit(batch.map(u=>u.point));t.draw();});
    rows();
  }
  search.oninput=nation.onchange=refresh;list.onchange=select;
  t.library=groups=>{t.groups=groups;refresh();};
  refresh();
}

export function stationsTool(t:Tool) {
  const fleets=formations(t.doc),selected=fleets.find(g=>g.ids.includes(t.selected));
  const options:[string,string][]=fleets.map(g=>[g.key.name,g.name+" · "+g.ids.length]);
  if(t.ids.length>1)options.unshift(["selection","Selected units · "+t.ids.length]);
  if(!options.length)throw Error("Shift-click units on the chart to select a formation.");
  const choice=pick(t.body,"Formation",options,t.ids.length>1?"selection":selected?.key.name);
  const pane=el("div",t.body,"","tool-stack");
  function render(){
    pane.replaceChildren();const source=fleets.find(g=>g.key.name===choice.value),ids=source?.ids||t.ids;
    const fleet=fleetFromUnits(t.doc,ids,source?.name||"My formation",source?.shape);
    const leader=find(t.doc,ids[0]),initial=Number(get(leader,"Heading"))||0;
    let course=initial;
    let center=placement(leader,mapCenter(t.doc)).point;
    const name=input(pane,"Preset name",fleet.name);
    el("strong",pane,t.label(leader)+" · leader");
    const headingField=numeric(pane,"Leader heading °",heading(initial),0,360,.01);
    const relative=toggle(pane,"Bearings relative to leader");
    const routes=toggle(pane,"Move waypoints too");
    const stations=el("div",pane,"","tool-stack");
    const points=()=>fleet.units.map(m=>destination(center,m.range,m.bearing+course));
    const preview=()=>{
      const ps=points();
      t.dots=ps.map((p,i)=>({p,label:String(i+1)}));
      t.lines=ps.slice(1).map(p=>({points:[center,p]}));t.draw();
    };
    function rows(){
      stations.replaceChildren();
      for(const [i,m] of fleet.units.entries())if(i){
        const box=el("div",stations,"","tool-item");
        el("strong",box,(i+1)+"  "+t.label(find(t.doc,ids[i])));
        const line=row(box);
        const r=numeric(line,"Range NM",+m.range.toFixed(3),0,12000,.001);
        const b=numeric(line,"Bearing °",+heading(m.bearing+(relative.checked?0:course)).toFixed(2),0,360,.01);
        r.onchange=b.onchange=()=>t.guard(()=>{m.range=number(r);m.bearing=heading(number(b)-(relative.checked?0:course));preview();});
      }
      preview();
    }
    t.drag=(p,i)=>{
      if(!i)center={...center,...p};
      else {const q=measure(center,p);Object.assign(fleet.units[i],{range:q.range,bearing:heading(q.bearing-course)});}
      rows();
    };
    headingField.onchange=()=>t.guard(()=>{course=number(headingField);rows();});
    relative.onchange=rows;rows();
    const tools=row(pane);
    action(tools,"Fit stations",()=>{t.map.fit(points());t.draw();},"","screen-full");
    action(tools,"Save preset",()=>{
      if(!name.value.trim())return;
      t.request({type:"groups",save:{...fleet,name:name.value.trim()}});
      t.library=()=>t.status("Saved in Place group · "+name.value);
    },"","save");
    applyButton(t,source?"Apply positions":"Create formation",()=>{
      const targets=new Map(points().map((p,i)=>[ids[i],p]));
      const changes=moveUnits(t.doc,targets,routes.checked,true);
      if(course!==initial)changes.push({section:ids[0],key:"Heading",value:String(course)});
      if(!source) {
        if(fleets.some(g=>g.ids.some(id=>ids.includes(id))))throw Error("Remove existing memberships first.");
        const side=unitPattern.exec(ids[0])[1];
        if(ids.some(id=>unitPattern.exec(id)[1]!==side))throw Error("Choose units on one side.");
        changes.push(...createItem(t.doc,"Formation",side,name.value,center,ids).changes);
      }
      t.commit(changes,ids[0]);
    });
  }
  choice.onchange=()=>t.guard(render);render();
}
