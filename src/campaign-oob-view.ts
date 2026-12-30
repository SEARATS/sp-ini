import type {UnitInfo} from "./scenario-details";
import {parse} from "./ini";
import {newOob,standardRosters,orderOfBattle,type OobStyle,type OrderOfBattle,oobChoices,oobPools,oobGroup,type OobGroup,type OobRow} from "./campaign-oob";
import {rosterFormationForm} from "./roster-formation-form";
import type {RosterFormation} from "./roster-formations";
import type {OobState} from "./oob-editor";

function node<K extends keyof HTMLElementTagNameMap>(tag:K,label="",cls="") {
  const el=document.createElement(tag);
  el.textContent=label;el.className=cls;
  return el;
}
function button(label:string,run:()=>void,primary=false) {
  const b=node("button",label,primary?"primary":"");
  b.type="button";b.onclick=run;return b;
}
function select(items:string[][],label:string) {
  const el=node("select");el.ariaLabel=label;
  for(const [key,name] of items)el.add(new Option(name,key));
  return el;
}
function field(parent:HTMLElement,title:string,control:HTMLElement) {
  const label=node("label",title);label.append(control);parent.append(label);
}
function groupTitle(g:OobGroup) {
  return g.pool?(g.nation+" · "+g.pool.replace(/([a-z])([A-Z])/g,"$1 $2")):
    (g.side===1?"Player":"Side 2")+" · "+g.kind;
}

export function oobView(post:(message:object)=>void) {
  const root=node("div","","oob"),bar=node("div","","oob-tools"),actions=node("div","","oob-tools"),
    feedback=node("div","","oob-message"),layout=node("div","","oob-layout"),left=node("div","","oob-left"),
    filters=node("div","","oob-tools"),rows=node("div","","oob-list"),inspector=node("div","","oob-inspector");
  const search=node("input");
  search.type="search";search.placeholder="Find a unit, variant or pool";search.ariaLabel=search.placeholder;
  feedback.setAttribute("role","status");
  left.append(filters,rows);layout.append(left,inspector);root.append(bar,actions,feedback,layout);root.hidden=true;
  let state:OobState,units=new Map<string,UnitInfo>(),group="",active="",pending=false;
  const title=(id:string)=>units.get(id.toLowerCase())?.title||id;
  const id=(row:OobRow)=>row.section+"/"+row.unit;
  function send(operation:string,extra:object={}) {
    if(pending)return;
    pending=true;root.inert=true;
    feedback.textContent="Loading…";
    post({type:"oob",file:state?.file,stamp:state?.stamp,operation,...extra});
  }
  function heading(text:string) {inspector.replaceChildren(node("h3",text));}
  let draft:{file:string;player:string;enemy:string;style:OobStyle;battle:OrderOfBattle};
  let creating=false;
  const tabs=node("div","","oob-tabs");
  tabs.ariaLabel="Roster files";
  const plus=button("",()=>create());
  plus.title="New roster";plus.ariaLabel=plus.title;
  plus.append(node("span","","codicon codicon-add"));
  function tabBar(current?:string) {
    tabs.replaceChildren();
    const list=[...standardRosters,...state.files.filter(f=>!standardRosters.includes(f.toLowerCase()))];
    if(current==="")list.push("");
    for(const name of list) {
      const file=state.files.find(f=>f.toLowerCase()===name.toLowerCase());
      const tab=button(file||name||"New roster",()=>{
        if(file)send("read",{file});
        else if(name)create(name);
      });
      tab.title=file||(!name?"New roster":"Create "+name+" on the first edit");
      tab.setAttribute("aria-pressed",String((file??name)===current));
      tab.append(node("span","","codicon codicon-file-code"));
      tab.prepend(tab.lastChild);
      tab.className=file?"":"missing";
      tabs.append(tab);
    }
    plus.disabled=state.readOnly;
    bar.replaceChildren(tabs,plus);
    tabs.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({block:"nearest",inline:"nearest"});
  }
  function create(name="") {
    creating=true;draft=undefined;
    group=active=feedback.textContent="";
    tabBar(name);actions.replaceChildren();filters.replaceChildren();rows.replaceChildren();
    layout.classList.add("creating");
    const form=node("div","","oob-stack oob-new");
    rows.append(form);heading("New roster");
    if(state.readOnly) {
      form.append(node("small","This file does not exist. Make an editable campaign copy to create it."));return;
    }
    const file=node("input"),player=node("input"),enemy=node("input");
    file.value=name||"campaign_theater_orbat.ini";file.readOnly=!!name;
    if(!name&&state.files.includes(file.value))file.value="alternate_roster.ini";
    const style=select([["enemy","Enemy roster"],["taskForce","Task force"],["combined","SP.ini"]],"Roster style");
    style.value=name===standardRosters[0]?"enemy":name===standardRosters[1]?"taskForce":"combined";
    player.value=state.battle?.player||"";enemy.value=state.battle?.enemy||"";
    player.placeholder="UK";enemy.placeholder="Argentina";
    field(form,"File in campaign folder",file);
    field(form,"Roster style",style);
    const note=node("small");form.append(note);
    field(form,"Player nation ID",player);field(form,"OPFOR nation ID",enemy);
    function describe() {
      feedback.textContent="";
      draft=undefined;heading("New roster");
      inspector.append(node("small","Add the first unit to create the file. You can assign it to this campaign from Overview."));
      player.parentElement.hidden=style.value!=="combined";enemy.parentElement.hidden=style.value==="taskForce";
      note.textContent=style.value==="enemy"?"Persistent ships, reusable units and aircraft pools by nation.":
        style.value==="taskForce"?"Player ships, submarines, helicopters, aircraft and loadout prices.":
        "Both sides and OPFOR pools in one game-compatible file.";
    }
    function prepare(empty=false) {
      try {
        const config={file:file.value.trim(),style:style.value as OobStyle,player:player.value.trim(),enemy:enemy.value.trim()};
        if(!config.file)throw Error("Enter a filename.");
        const battle=orderOfBattle(parse(newOob(config.player,config.enemy,"\n",config.style)));
        feedback.textContent="";
        if(empty)return send("create",config);
        draft={...config,battle};edit();
      } catch(e) {feedback.textContent=e.message;}
    }
    style.onchange=describe;
    for(const i of [file,player,enemy])i.oninput=describe;
    describe();
    const buttons=node("div","","oob-buttons");
    buttons.append(button("Add first unit",()=>prepare(),true),button("Create empty roster",()=>prepare(true)));
    if(!name||state.file)buttons.append(button("Cancel",()=>send("read")));
    form.append(buttons);
    if(!name)file.select();
  }
  function summary() {
    const battle=state.battle;
    heading("Roster overview");
    if(!battle) {
      inspector.append(node("small","Create a local roster for player forces, OPFOR or both sides."));return;
    }
    inspector.append(node("strong",state.file),node("small",battle.rows.length+" entries across "+battle.groups.length+" sections"));
    if(battle.player||battle.enemy)inspector.append(node("div",[battle.player,battle.enemy].filter(Boolean).join(" / ")));
    if(!battle.groups.length){inspector.append(node("small","No supported roster sections. Open this file in source."));return;}
    if(state.readOnly)return;
    const assignments:string[][]=[];
    if(battle.groups.some(g=>g.side===1))assignments.push(["player","Player roster"]);
    if(battle.groups.some(g=>g.side===2))assignments.push(["opfor","OPFOR roster"]);
    if(assignments.length===2)assignments.push(["both","Both sides"]);
    const role=select(assignments,"Campaign assignment");
    field(inspector,"Assign this file to",role);
    const note=node("small");
    role.onchange=()=>{
      const targets=[role.value!=="opfor"?"Player · "+(state.refs.player||"unset"):"",role.value!=="player"?"OPFOR · "+(state.refs.opfor||"unset"):""];
      note.textContent="Current assignment\n"+targets.filter(Boolean).join("\n")+"\nChanges campaign.ini. Existing files stay in place.";
    };
    role.dispatchEvent(new Event("change"));
    inspector.append(note,button("Assign to campaign",()=>send("link",{role:role.value})));
  }
  function edit(row?:OobRow) {
    const battle=draft?.battle??state.battle;
    const {groups}=battle;
    heading(row?title(row.unit):"Add unit");
    const target=select(groups.map(g=>[g.section,groupTitle(g)]),"Roster section");
    if(!row&&!draft)target.add(new Option("New OPFOR pool…","new"));
    target.value=row?.section||(group==="formations"?"":group)||groups[0]?.section||"new";
    field(inspector,"Roster section",target);
    const custom=node("div","","oob-stack"),nation=node("input"),pool=select(oobPools.map(k=>[k,k]),"Pool");
    nation.value=battle.enemy||groups.find(g=>g.nation)?.nation||"";
    field(custom,"Nation ID",nation);field(custom,"Pool",pool);inspector.append(custom);
    const unit=node("input"),catalog=node("datalist"),value=node("input"),variants=node("div","","oob-variants");
    catalog.id="oob-catalog";unit.setAttribute("list",catalog.id);unit.placeholder="Type an ID or class name";
    unit.value=row?.unit??"";value.value=row?.value??"";
    target.disabled=unit.disabled=!!row;
    field(inspector,"Unit type",unit);inspector.append(catalog);
    const hint=node("small"),caption=node("label");caption.append(node("span"),value);inspector.append(caption,hint,variants);
    const selected=()=>target.value==="new"?pool.value+"_"+nation.value.trim():target.value;
    function choices() {
      const g=oobGroup(selected()),info=units.get(unit.value.toLowerCase());
      const air=g.kind==="Aircraft"||g.kind==="Helicopter";
      const counted=air&&!!g.pool;
      caption.firstElementChild.textContent=air?"Squadrons":"Variants";
      value.placeholder=counted?"Squadron1,4|Squadron2,2":air?"Squadron1,Squadron2":"Variant1,Variant2";
      hint.textContent=counted?"Use squadron,count pairs separated by |.":air?"Separate squadrons with commas.":"Use commas between variants. Keep weapon tags after |.";
      variants.replaceChildren();
      for(const [key,name] of Object.entries(info?.variants??{})) {
        if(!key.startsWith(air?"squadron":"variant"))continue;
        const ref=key[0].toUpperCase()+key.slice(1),b=button(name+" · "+ref,()=>{
          const tokens=value.value.split("|"),refs=(counted?tokens:tokens[0].split(",")).filter(Boolean);
          const i=refs.findIndex(v=>v.split(",")[0].trim().toLowerCase()===key);
          if(i<0)refs.push(ref+(counted?",1":""));else refs.splice(i,1);
          value.value=counted?refs.join("|"):[refs.join(","),...tokens.slice(1)].join("|");
          choices();
        });
        b.setAttribute("aria-pressed",String(value.value.toLowerCase().split(/[,|]/).some(s=>s.trim()===key)));
        variants.append(b);
      }
    }
    function fill() {
      custom.hidden=target.value!=="new";
      const kind=oobGroup(selected()).kind.toLowerCase();
      catalog.replaceChildren();
      for(const u of units.values())if(u.kinds.includes(kind))catalog.append(new Option(u.title||u.name,u.name));
      choices();
    }
    target.onchange=pool.onchange=()=>{unit.value=value.value="";fill();};
    unit.oninput=choices;value.onchange=choices;unit.addEventListener("catalog",fill);fill();
    function save(remove=false) {
      const section=selected(),name=unit.value.trim();
      if(target.value==="new"&&!nation.value.trim()){feedback.textContent="Choose an OPFOR nation first.";return;}
      active=remove?"":section+"/"+name;group=section;
      const edit={section,unit:name,value:remove?null:value.value.trim(),add:!row};
      if(draft) {
        const {file,style,player,enemy}=draft;
        send("create",{file,style,player,enemy,edit});
      } else send("edit",{edit});
    }
    if(!draft&&state.locked) {value.disabled=true;variants.inert=true;return;}
    const bar=node("div","","oob-buttons");
    if(draft)inspector.scrollTop=0;
    bar.append(button(draft?"Create roster with unit":row?"Apply changes":"Add to roster",()=>save(),true),button("Cancel",()=>{active="";if(draft){draft=undefined;heading("New roster");}else{render();summary();}}));
    if(row) {
      const remove=button("Remove",()=>{
        if(remove.textContent==="Confirm removal")save(true);else remove.textContent="Confirm removal";
      });
      bar.append(remove);
    }
    inspector.append(bar);
  }
  let formationEditor:ReturnType<typeof rosterFormationForm>;
  function openFormation(original?:RosterFormation){
    formationEditor=rosterFormationForm(state,original,title,formation=>{
      send("edit",{formation,addFormation:!original});
    });
  }
  function render() {
    rows.replaceChildren();
    const filter=search.value.toLowerCase().trim();
    if(group===""||group==="formations"){
      let heading=false;
      for(const f of state.formations??[]){
        if(filter&&![f.id,f.id.replaceAll("_"," "),f.nation,...f.stations.map(s=>s.types)].join(" ").toLowerCase().includes(filter))continue;
        if(!heading){rows.append(node("h3","Generated formations"));heading=true;}
        const entry=button("",()=>openFormation(f));
        entry.append(node("span",f.id.replaceAll("_"," ")),node("small",
          [f.nation,f.pattern,f.stations.length+" stations",f.duplicates.length?"Repeated keys":""].filter(Boolean).join(" · ")));
        entry.title="DynamicGenerationFormation="+f.id;rows.append(entry);
      }
    }
    let section="";
    for(const row of state.battle?.rows??[]) {
      if(group&&group!==row.section)continue;
      const info=units.get(row.unit.toLowerCase());
      const labels=oobChoices(row).map(c=>(info?.variants?.[c.reference.toLowerCase()]||c.reference)+(c.count?" × "+c.count:""));
      if(filter&&![row.section,row.unit,title(row.unit),row.value,...labels].join(" ").toLowerCase().includes(filter))continue;
      if(section!==row.section) {
        section=row.section;const h=node("h3",groupTitle(row));h.title=section;rows.append(h);
      }
      const entry=button("",()=>{active=id(row);render();edit(row);});
      entry.setAttribute("aria-pressed",String(active===id(row)));
      entry.append(node("span",title(row.unit)),node("small",labels.join(", ")));
      entry.title=row.unit+"="+row.value;rows.append(entry);
    }
    if(!rows.childElementCount)rows.append(node("div",filter?"No matching units.":state.file?"No units in this selection.":"No local rosters.","oob-empty"));
  }
  search.oninput=render;
  function receive(msg:{state?:OobState;error?:string;units?:UnitInfo[];note?:string}) {
    if(msg.units) {
      units=new Map(msg.units.map(u=>[u.name.toLowerCase(),u]));
      if(formationEditor?.dialog.open)formationEditor.dialog.dispatchEvent(new Event("catalog"));
      if(state){if(!creating)render();inspector.querySelector<HTMLInputElement>("input[list]")?.dispatchEvent(new Event("catalog"));}
      return;
    }
    if(formationEditor?.dialog.open&&pending){
      if(msg.error){
        formationEditor.error.textContent=msg.error;
        formationEditor.apply.disabled=false;
      }else formationEditor.dialog.close();
    }
    pending=false;root.inert=false;feedback.textContent=msg.error||msg.note||"";
    if(!msg.state)return;
    if(msg.state.file!==state?.file){active=group=search.value="";}
    state=msg.state;
    creating=false;draft=undefined;layout.classList.remove("creating");
    const {file,dirty,refs,battle}=state;
    tabBar(file);actions.replaceChildren();filters.replaceChildren();
    if(file) {
      actions.append(button("Source",()=>send("source")),button("Refresh",()=>send("read")));
      if(dirty)actions.append(button("Save roster",()=>send("save"),true));
    }
    actions.append(node("span","Player · "+(refs.player||"None")),node("span","OPFOR · "+(refs.opfor||"None")));
    if(file) {
      const categories=select([["","All sections"],...battle.groups.map(g=>[g.section,groupTitle(g)])],"Filter roster section");
      const opfor=!!state.formations?.length||battle.groups.some(g=>g.side===2);
      if(opfor)categories.add(new Option("Generated formations","formations"),1);
      if(![...categories.options].some(o=>o.value===group))group="";
      categories.value=group;categories.onchange=()=>{group=categories.value;active="";render();summary();};
      filters.append(categories,search);
      if(!state.locked&&battle.groups.length)filters.append(button("Add unit",()=>{active="";edit();},true));
      if(opfor&&!state.locked&&battle.groups.length)filters.append(button("+ Formation",()=>openFormation()));
      filters.append(button("Overview",()=>{active="";render();summary();}));
    }
    render();
    const selected=battle?.rows.find(r=>id(r)===active);
    if(selected)edit(selected);else if(!file)create(standardRosters[0]);else summary();
  }
  return {root,search,receive,open(){send("read");if(!units.size)post({type:"oobCatalog"});}};
}
