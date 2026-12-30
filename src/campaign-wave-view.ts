import "./campaign-wave.css";
import {deliveryState,projectWave,type waveConfig,type Formation,type Flight,type Pair,type WaveMission} from "./campaign-waves";
import {node,action,menu,field,check,popup,formationForm} from "./campaign-wave-form";
import type {WaveState} from "./wave-editor";
import type {UnitInfo} from "./scenario-details";
import type {CampaignGraph} from "./campaign-graph";
import type {ConfigAction} from "./campaign-config";

export type WaveSelection={selected?:number;choice?:string;level?:string;mode?:"waves"|"points"};
type Config=ReturnType<typeof waveConfig>;
const eq=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();
const summary=(n:number,word:string)=>n+" "+word+(n===1?"":"s");
export function waveView(send:(msg:object)=>void,edit:(change:ConfigAction)=>void,go:(id:number)=>void,settings:()=>void,saved:WaveSelection={},remember:()=>void) {
  const root=node("div","","wave-view"),rail=node("div","","wave-rail"),search=node("input"),list=node("div","","wave-list");
  const main=node("div","","wave-main"),toolbar=node("div","","wave-toolbar"),body=node("div","","wave-body");
  root.hidden=true;search.type="search";search.placeholder="Find mission, preset or unit";search.title="Unit matches use the selected economy and difficulty.";search.setAttribute("aria-label",search.placeholder);
  rail.append(search,list);main.append(toolbar,body);root.append(rail,main);
  let graph:CampaignGraph,config:Config,state:WaveState,locked=false;
  let {selected,choice,level,mode}=saved;
  let request=0,form:ReturnType<typeof popup>,error="",catalogRequested=false,modified=false;
  const units=new Map<string,UnitInfo>();
  const unit=(id:string)=>units.get(id.toLowerCase());
  const sub=(id:string)=>!!unit(id)?.kinds.includes("submarine");
  const label=(id:number)=>"#"+id+"  "+(graph.entries.find(n=>n.id===id)?.name||"Mission "+id);
  const levels=()=>[...new Set([...(config.difficulties.length?config.difficulties:["Easy","Moderate","Difficult"]),config.difficulty])];
  const options=(values:string[])=>values.map((v):[string,string]=>[v,v]);
  const available=()=>config.missions.filter(m=>graph.entries.some(e=>e.id===m.id&&e.type==="Mission")||m.points.length||m.waves.length);
  const project=(m:WaveMission,d=level)=>projectWave(state.presets,m[mode],d,sub);
  function ask(operation="read",extra={}) {
    send({type:"wave",choice,request:++request,operation,stamp:state?.stamp,...extra});
  }
  function open(id?:number) {
    if(id) {selected=id;search.value="";}
    if(!catalogRequested){catalogRequested=true;send({type:"oobCatalog"});}
    const missions=available();
    selected=missions.find(m=>m.id===selected)?.id??missions.find(m=>m[mode].length)?.id??missions.find(m=>m.waves.length||m.points.length)?.id??missions[0]?.id;
    if(id) {
      const m=missions.find(m=>m.id===selected);
      if(m&&!m[mode].length&&(m.points.length||m.waves.length))mode=m.waves.length?"waves":"points";
    }
    render();ask();
  }
  function refresh() {
    if(root.hidden)return;
    if(form?.dialog.open){modified=true;return;}
    ask();
  }
  function bind(m:WaveMission) {
    const draft=structuredClone(m);
    form=popup("Reinforcements · "+label(m.id),()=>{
      const values:ConfigAction["values"]={};
      for(const [k,v] of [["waves","CampaignForcePresets"],["points","CampaignForcePresetsPoints"]] as const)
        if(m[k].join("|")!==draft[k].join("|"))values[v]=draft[k].join("|");
      if(draft.after!==m.after)values.HistoricalReinforcementsAfter=draft.after;
      if(draft.open!==m.open)values.HistoricalReinforcementsOnMissionOpen=draft.open?"True":"False";
      if(draft.reserve!==m.reserve)values.HistoricalReinforcementsToReserve=draft.reserve;
      if(Object.keys(values).length)edit({kind:"configure",section:m.section,values});
      form.dialog.close();
    });
    const box=form.body,entries=graph.entries.map((e):[string,string]=>["Mission"+e.id,label(e.id)]);
    const warning=node("p","","warning");
    function milestone() {
      warning.textContent=(draft.waves.length||draft.points.length)&&!entries.some(([id])=>eq(id,draft.after))?
        "Choose a completed entry as the milestone. Without it the game skips this delivery.":"";
    }
    box.append(field("After completing",menu([["","No milestone"],...entries],m.after,v=>{draft.after=v;milestone();})),
      check("Wait until this mission opens",m.open,v=>draft.open=v));
    if(config.reserve)box.append(field("Destination",menu([["","Default (reserve)"],["True","Reserve"],["False","Active force"]],m.reserve,v=>draft.reserve=v)));
    const grid=node("div","","wave-assign"),labels=new Set<string>(),duplicates=new Set<string>();
    for(const {name} of state.presets) {
      if(labels.has(name.toLowerCase()))duplicates.add(name.toLowerCase());
      labels.add(name.toLowerCase());
    }
    for(const k of ["waves","points"] as const) {
      const pane=node("div"),total=node("small");
      pane.append(node("strong",k==="waves"?"Waves":"Points"),total);
      function preview() {
        const result=projectWave(state.presets,draft[k],level,sub);
        total.className=result.errors.length?"warning":"";
        total.textContent=result.errors[0]||level+" · "+summary(result.ships,"ship")+" · "+result.aircraft+" aircraft"+
          (result.detach?" · "+result.detach+" leaving":"");
        milestone();
      }
      const ids=state.presets.map(p=>p.id);
      for(const id of [...ids,...m[k].filter(v=>!ids.some(name=>eq(name,v)))]) {
        const p=state.presets.find(p=>eq(p.id,id));
        const row=check(p?.name??id+" (missing)",m[k].some(n=>eq(n,id)),on=>{
          draft[k]=draft[k].filter(n=>!eq(n,id));if(on)draft[k].push(id);preview();
        });
        if(p&&duplicates.has(p.name.toLowerCase()))row.append(node("small",id));
        row.title=id;pane.append(row);
      }
      preview();
      grid.append(pane);
    }
    box.append(warning,grid,node("small","Presets are shared across entries. Each economy uses its own list."));
    watchForm();
  }
  function watchForm() {
    form.dialog.addEventListener("close",()=>{if(modified){modified=false;refresh();}});
  }
  function refit() {
    const value=node("input"),ids=new Set(config.after);
    value.value=config.refit;value.placeholder="Loadout ID";
    form=popup("Wave refit",()=>{
      const loadout=value.value.trim();
      if(!!loadout!==!!ids.size){form.error.textContent="Choose a loadout and at least one entry, or clear both.";return;}
      edit({kind:"configure",section:"TaskForceMode",values:{WavesAutoEquipLoadout:loadout,WavesAutoEquipLoadoutAfterMissions:[...ids].join(",")}});
      form.dialog.close();
    });
    const list=node("datalist");list.id="refit-loadouts";value.setAttribute("list",list.id);
    const names=new Set([...units.values()].flatMap(u=>u.loadouts??[]));
    for(const name of names)list.append(new Option(name,name));
    const choices=node("div","","wave-milestones");
    const entries=new Set([...graph.entries.map(e=>String(e.id)),...ids]);
    for(const id of entries)choices.append(check(label(Number(id)),ids.has(id),on=>on?ids.add(id):ids.delete(id)));
    form.body.append(field("Equip compatible ships with",value),list,node("p","The refit triggers when the last checked entry is completed. Future arrivals can inherit it."),choices);
    watchForm();
  }
  function delivery(m:WaveMission) {
    const panel=node("details","","wave-delivery"),title=node("summary","Test delivery"),out=node("small");
    const flags={milestone:true,unlocked:true,opened:!m.open,complete:false,granted:false};
    const controls=node("div","","wave-gates");
    const update=()=>out.textContent=deliveryState(m,flags);
    for(const [key,name] of [["milestone",m.after+" complete"],["unlocked","Unlocked"],["opened","Opened"],["complete","Completed"],["granted","Already granted"]] as const)
      controls.append(check(name,flags[key],v=>{flags[key]=v;update();}));
    title.append(out);panel.append(title,controls,node("small","Preview only. These switches simulate campaign progress."));update();
    return panel;
  }
  function preset(p?:Formation,copy=false) {
    form=formationForm(copy?{...p,id:""}:p,units,levels().filter(l=>!eq(l,"Custom")),draft=>{
      form.apply.disabled=true;ask("edit",{preset:draft,create:!p||copy});
    });
    if(copy)form.body.prepend(node("p","Copying the editable fields from "+p.id+". Give the copy a new ID, then assign it in Edit delivery."));
    else if(p) {
      const uses=references(p);
      if(uses.length)form.body.prepend(node("p","Changes affect "+uses.map(r=>"#"+r.id+" ("+r.economy+")").join(", ")+"."));
    }
    watchForm();
  }
  function references(p:Formation) {
    return config.missions.flatMap(m=>{
      const matches=(id:string)=>eq(id,p.id);
      const economy=[m.waves.some(matches)&&"Waves",m.points.some(matches)&&"Points"].filter(Boolean).join(" + ");
      return economy?[{id:m.id,economy}]:[];
    });
  }
  function matchingUnits(result:ReturnType<typeof projectWave>,query:string) {
    const matches=new Set<string>();
    const match=(row:Pair,role:string)=>{
      const info=unit(row.unit),name=info?.variants?.[row.variant.toLowerCase()]||info?.title||row.unit;
      if([row.unit,row.variant,name,info?.title].some(text=>text?.toLowerCase().includes(query)))matches.add(role+" · "+name);
    };
    for(const group of result.groups) {
      for(const ship of group.arrivals) {
        match(ship,"Joins");
        for(const a of ship.aircraft)match(a,"Embarked");
      }
      for(const a of group.independent)match(a,"Independent");
      for(const ship of group.detach)match(ship,"Detaches");
    }
    return [...matches];
  }
  function showList() {
    list.replaceChildren();
    const query=search.value.toLowerCase().trim();
    let first:number;
    for(const m of available()) {
      const all=[...m.waves,...m.points],title=label(m.id);
      const r=m[mode].length&&state&&!state.problem?project(m):undefined;
      const hits=query&&r?matchingUnits(r,query):[];
      if(query&&!hits.length&&![title,...all,...(state?.presets??[]).filter(p=>all.some(id=>eq(p.id,id))).map(p=>p.name)].join(" ").toLowerCase().includes(query))continue;
      first??=m.id;
      const b=action(title,()=>{selected=m.id;body.scrollTop=0;showList();details();remember();});
      b.replaceChildren(node("span",title));b.setAttribute("aria-pressed",String(selected===m.id));
      if(r) {
        if(hits.length) {
          const note=node("span",hits[0]+(hits.length>1?" +"+(hits.length-1):""));
          note.title=hits.join("\n");b.append(note);
        }
        b.append(node("small",r.errors.length?"Check preset":summary(r.ships,"ship")+" · "+r.aircraft+" aircraft"+(r.detach?" · −"+r.detach:""),r.errors.length?"warning":""));
      } else if(all.length)b.append(node("small",m[mode].length?m[mode].join(", "):mode==="waves"?"Points only":"Waves only"));
      list.append(b);
    }
    if(!list.childElementCount)list.append(node("small","No matching missions."));
    else if(query&&!list.querySelector('[aria-pressed="true"]')) {
      selected=first;body.scrollTop=0;list.firstElementChild.setAttribute("aria-pressed","true");
    }
  }
  search.oninput=()=>{showList();details();remember();};
  function identity(r:Pair,amount="",detail="") {
    const info=unit(r.unit),variant=info?.variants?.[r.variant.toLowerCase()],title=variant||info?.title||r.unit;
    const line=node("div","","wave-line wave-unit"),names=node("div");
    names.append(node("span",title),node("small",[variant&&info?.title||title!==r.unit&&r.unit,r.variant,detail].filter(Boolean).join(" · ")));
    line.append(names,node("strong",amount));return line;
  }
  function flight(r:Flight){return identity(r,"× "+r.count);}
  function presetActions(p:Formation) {
    const group=node("div","","wave-buttons");
    if(!state.locked&&!p.errors.length)group.append(action("Edit preset",()=>preset(p),"edit"),action("Copy preset",()=>preset(p,true),"copy",true));
    group.append(action("Open "+p.id+" in source",()=>ask("source",{id:p.id}),"go-to-file",true));
    return group;
  }
  function details() {
    body.replaceChildren();
    const m=available().find(row=>row.id===selected);
    if(error)body.append(node("p",error,"warning"));
    if(!state){if(!error)body.append(node("p","Loading formations…"));return;}
    const enabled=graph.settings.switches.Enabled;
    if(!enabled||!graph.settings.rules.includes(mode)) {
      const notice=node("div","","wave-line");
      notice.append(node("span",!enabled?"Task force mode is off.":"This economy is disabled.","warning"),action("Campaign settings",settings,"gear"));body.append(notice);
    }
    if(config.setting&&!config.files[0].name)body.append(node("p",config.setting+" must be a fixed Choice setting. Using the base file.","warning"));
    if(state.problem) {
      const note=node("div","","wave-line");note.append(node("span",state.problem,"warning"));
      if(!locked)note.append(state.missing?action("Create file",()=>ask("create"),"new-file"):action("Campaign settings",settings,"gear"));
      body.append(note);
    }
    if(m) {
      const head=node("div","","wave-line"),link=action(label(m.id),()=>go(m.id),"type-hierarchy");link.className="wave-title";head.append(link);
      if(!locked&&graph.entries.some(e=>e.id===m.id&&e.type==="Mission"))head.append(action("Edit delivery",()=>bind(m),"edit"));
      body.append(head);
      const after=graph.entries.find(e=>eq("Mission"+e.id,m.after));
      if(m.waves.length||m.points.length) {
        if(!after)body.append(node("p",m.after?"Unknown milestone "+m.after:"No milestone selected. This wave cannot arrive.","warning"));
        else {
          const gate=node("div","","wave-gate");
          gate.append("After ",action(label(after.id),()=>go(after.id))," · "+(m.open?"On opening this mission":"When unlocked"));
          if(config.reserve)gate.append(/^false$/i.test(m.reserve)?" · Active force":" · Reserve");
          body.append(gate);
        }
      }
      if(!m[mode].length)body.append(node("p","No "+(mode==="waves"?"Waves":"Points")+" presets for this entry."));
      else if(!state.problem) {
        const r=project(m),totals=node("div","","wave-totals");
        for(const d of levels()) {
          const result=d===level?r:project(m,d);
          const b=action(d,()=>{level=d;render();});b.setAttribute("aria-pressed",String(d===level));
          b.replaceChildren(node("strong",d),node("span",result.errors.length?"Check preset":summary(result.ships,"ship")+" · "+result.aircraft+" aircraft"+(result.detach?" · "+result.detach+" leaving":"")));totals.append(b);
        }
        body.append(totals);
        for(const message of r.errors)body.append(node("p",message,"warning"));
        body.append(node("small",(!enabled||!after||!graph.settings.rules.includes(mode)||r.errors.length?"Inactive. ":"")+"Authored arrivals before losses, existing ownership or transfers. Each wave is granted once."+(eq(level,"custom")?" Custom uses Moderate filters.":"")));
        if(mode==="waves"&&(config.refit||config.after.length)) {
          const valid=config.refit&&config.after.length&&config.after.every(id=>graph.entries.some(e=>e.id===Number(id)));
          body.append(valid?node("p","Refit to "+config.refit+" after completing "+config.after.map(v=>"#"+v).join(" and ")+". Later arrivals can inherit this loadout.","wave-hint"):
            node("p","Check the refit loadout and required entry numbers.","warning"));
        }
        if(enabled&&after&&graph.settings.rules.includes(mode)&&!r.errors.length)body.append(delivery(m));
        for(const g of r.groups) {
          const group=node("section"),line=node("div","","wave-line"),name=node("div");
          name.append(node("strong",g.preset.name));
          if(g.preset.id!==g.preset.name)name.append(node("small",g.preset.id));
          line.append(name,presetActions(g.preset));group.append(line);
          for(const ship of g.arrivals) {
            const summary=node("summary"),row=identity(ship,ship.aircraft.length?ship.aircraft.reduce((n,f)=>n+Number(f.count),0)+" aboard":"",
              ["Station "+ship.station,ship.station===g.flagship?"Flagship":"",ship.loadout||"Default",ship.crew,ship.offset&&ship.offset+" NM"].filter(Boolean).join(" · "));
            if(ship.aircraft.length) {
              const wrap=node("details");wrap.open=true;summary.append(row);wrap.append(summary,...ship.aircraft.map(flight));group.append(wrap);
            } else group.append(row);
          }
          if(g.independent.length)group.append(node("small","Independent aircraft","wave-heading"),...g.independent.map(flight));
          if(!g.arrivals.length&&!g.independent.length)group.append(node("p","No arrivals on "+level+"."));
          if(g.detach.length)group.append(node("small","Requested detachments · if present","wave-heading"),...g.detach.map(v=>identity(v,"− 1")));
          body.append(group);
        }
      }
    }
    if(!state.problem) {
      const library=node("details","","wave-library"),title=node("summary","All presets · "+state.presets.length);
      library.append(title);
      for(const p of state.presets) {
        const row=node("div","","wave-line"),name=node("div",p.name===p.id?p.id:p.name+" · "+p.id);
        const links=node("div","","wave-gate"),uses=references(p);
        if(!uses.length)links.append(node("small","Unassigned"));
        for(const use of uses) {
          const link=action("#"+use.id+" · "+use.economy,()=>{
            open(use.id);body.scrollTop=0;
          });
          link.title=label(use.id);links.append(link);
        }
        name.append(links);row.append(name,presetActions(p));library.append(row);
      }
      if(!state.locked)body.append(action("New preset",()=>preset(),"add"));
      body.append(library);
    }
  }
  function render() {
    toolbar.replaceChildren(field("Economy",menu([["waves","Waves"],["points","Points"]],mode,v=>{mode=v==="waves"?"waves":"points";render();})),
      field("Difficulty",menu(options(levels()),level,v=>{level=v;render();})));
    if(config.files[0].name)toolbar.append(field(config.setting,menu(config.files.map(f=>[f.name,f.name]),choice,v=>{choice=v;state=undefined;render();ask();})));
    if(mode==="waves"&&!locked)toolbar.append(action("Wave refit",refit,"settings-gear"));
    if(state?.file&&!state.problem)toolbar.append(action(state.file,()=>ask("source"),"go-to-file"));
    if(state?.dirty&&!state.locked)toolbar.append(action("Save presets",()=>ask("save"),"save"));
    toolbar.append(action("Refresh",refresh,"refresh",true),action("Campaign settings",settings,"gear",true),
      action("Reinforcements and fleet economy",()=>send({type:"waveGuide"}),"book",true));
    showList();details();remember();
  }
  return {root,search,open,refresh,selection:()=>({selected,choice,level,mode}),
    update(data:CampaignGraph,c:Config,readonly:boolean) {
      graph=data;config=c;locked=readonly;
      level??=c.difficulty;mode??=data.settings.rule==="waves"?"waves":"points";
      if(!c.files.some(f=>f.name===choice))choice=c.defaultChoice;
      if(state&&state.file!==c.files.find(f=>f.name===choice)?.file)state=undefined;
      if(form?.dialog.open){form.apply.disabled=true;form.error.textContent="Campaign changed. Reopen to edit.";modified=true;}
      else if(!root.hidden)open();
    },
    catalog(rows:UnitInfo[]) {
      for(const u of rows)units.set(u.name.toLowerCase(),u);
      if(!root.hidden&&state)render();
      if(form?.dialog.open)form.dialog.dispatchEvent(new Event("catalog"));
    },
    receive(msg:{request:number;state?:WaveState;error?:string;operation:string}) {
      if(msg.request!==request)return;
      if(form?.dialog.open&&msg.operation==="edit") {
        if(msg.error){form.error.textContent=msg.error;form.apply.disabled=false;return;}
        form.dialog.close();
      }
      error=msg.error||"";
      if(msg.state){state=msg.state;choice=state.choice;}
      else if(msg.operation==="read")state=undefined;
      if(!root.hidden) {
        render();
        const active=list.querySelector<HTMLElement>('[aria-pressed="true"]');
        if(active&&msg.operation==="read"&&!search.value)active.scrollIntoView({block:"nearest"});
      }
    }
  };
}
