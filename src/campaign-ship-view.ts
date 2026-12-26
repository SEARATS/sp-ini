import {contextMenu} from "./scenario-menu";
import type {Fleet,CampaignUnit,ShipAction,ShipChange,ShipMission,ShipPool} from "./campaign-ships";
import type {VariableReport,VariableRow} from "./campaign-variables";
import type {MissionNode} from "./campaign-graph";

function el<K extends keyof HTMLElementTagNameMap>(tag:K,cls="",text="") {
  const item=document.createElement(tag);
  item.className=cls;item.textContent=text;return item;
}
const icon=(name:string)=>el("i","codicon codicon-"+name);
function button(label:string,run:()=>void,symbol="",cls="") {
  const b=el("button",cls,label);
  if(symbol)b.prepend(icon(symbol));
  b.type="button";b.onclick=run;return b;
}
function options(select:HTMLSelectElement,items:[string,string][],current?:string) {
  select.replaceChildren(...items.map(([value,label])=>new Option(label,value)));
  if(current!==undefined&&items.some(([k])=>k===current))select.value=current;
}
const pathName=(file:string)=>file.split(/[\\/]/).pop();
const label=(text:string,node:HTMLElement)=>{
  const row=el("label","ship-field",text);row.append(node);return row;
};
const groupName=(p:ShipPool)=>p.name.replace(/^(Surface|Submarines)(MajorFlagships|Persistent|Reusable)_?/i,"$2 · ").replaceAll("_"," ");
const missionName=(id:number,nodes:MissionNode[])=>"#"+id+"  "+(nodes.find(n=>n.id===id)?.name??"");
const hullName=(s:CampaignUnit)=>s.hull.id.replace(","," · ");
type Appearance={m:ShipMission;ship:CampaignUnit};
type Selected={id:number;section:string};
type Actions={
  open:(index:number,unit:boolean)=>void;jump:(id:number)=>void;variable:(name:string)=>void;
  edit:(change:ShipAction,revision:number)=>void;
  regroup:()=>void;
};
export function unitView(actions:Actions,tab:"ships"|"aircraft",byMission=false) {
  const air=tab==="aircraft",context=contextMenu();
  const root=el("div","ship-view"),left=el("div","ship-left"),right=el("div","ship-right");
  const search=el("input"),scope=el("select"),filter=el("select"),list=el("div","ship-list"),tools=el("div","ship-tools");
  const grouping=el("select"),natural=new Intl.Collator(undefined,{numeric:true,sensitivity:"base"});
  grouping.setAttribute("aria-label","Group appearances by");
  options(grouping,[["ship",air?"Group by aircraft":"Group by ship"],["mission","Group by mission"]],byMission?"mission":"ship");
  search.type="search";search.placeholder=air?"Aircraft, loadout or base":"Ship, hull or variable";search.setAttribute("aria-label",search.placeholder);
  scope.setAttribute("aria-label","Mission");filter.setAttribute("aria-label",air?"Aircraft filter":"Ship filter");
  options(filter,air?[["","All aircraft"],["Aircraft","Fixed wing"],["Helicopter","Helicopters"],["base","Campaign airbase"],["linked","Variable links"]]:
    [["","All ships"],["managed","Campaign managed"],["anchors","Deployment anchors"],["linked","Variable links"],["persistent","Loss tracked"],["dynamic","Dynamic slots"],["fixed","Fixed ships"]]);
  const count=el("span","stats"),partial=el("span","warning"),summary=el("div","ship-summary");
  const add=button("Import ship",()=>edit(true,true),"add","primary");
  summary.append(count,partial);if(!air)summary.append(add);
  tools.append(scope,grouping,search,filter);left.append(tools,summary,list);root.append(left,right);
  const dialog=el("dialog","ship-dialog"),error=el("p","warning");
  error.setAttribute("role","alert");root.append(dialog);
  let fleet:Fleet={missions:[],pools:[]},nodes:MissionNode[]=[],revision=0,locked=true;
  let selected:Selected,pending:number,active:HTMLButtonElement,awaiting:Selected;
  let uses=new Map<string,VariableRow[]>(),overview:string;
  const histories=new Map<string,Appearance[]>();
  const name=(id:number)=>missionName(id,nodes);
  const mission=(id:number)=>fleet.missions.find(m=>m.id===id);
  const jump=(id:number)=>button(name(id),()=>actions.jump(id),"type-hierarchy","ship-node");
  const source=(row:VariableRow)=>{
    const b=button("L"+(row.line+1),()=>actions.open(row.index,false),"go-to-file","ship-link");
    b.title=pathName(row.file)+":"+(row.line+1)+" · "+row.section;
    b.setAttribute("aria-label","Open "+b.title);return b;
  };
  const units=(m:ShipMission)=>m[tab];
  const labelFor=(s:CampaignUnit)=>s.managed??(s.flight?s.kind:s.dynamic?"Dynamic slot":"Fixed ship");
  const importSides=(m:ShipMission,s:CampaignUnit)=>m.importSides[/Submarine\d+$/i.test(s.section)?"Submarine":"Vessel"];
  const destinations=(m:ShipMission,s:CampaignUnit)=>fleet.missions.filter(n=>
    n.id>m.id&&!n.partial&&n.file!==m.file&&importSides(n,s).length);
  const writable=(m:ShipMission,s:CampaignUnit)=>!locked&&!m.partial&&!s.managed&&!s.flight;
  const keyFor=(s:CampaignUnit)=>JSON.stringify([s.name,s.hull.id,s.kind,s.side.toLowerCase()]);
  const managedInfo=(s:CampaignUnit)=>s.managed==="Deployment anchor"
    ?"This section places a deployed force. The named ship is a template. The campaign tracks the hull that actually deploys."
    :s.managed==="Replacement slot"?"The campaign fills this slot from the assigned force and tracks the deployed hull."
    :"The campaign supplies this ship from the player’s fleet and records losses automatically.";
  function focusUnit(m:ShipMission,s:CampaignUnit,query="") {
    overview=undefined;selected={id:m.id,section:s.section};scope.value=filter.value="";search.value=query;render();reveal();
  }
  function openHistory(ship:CampaignUnit) {
    overview=keyFor(ship);
    render();right.scrollTop=0;
    active?.focus({preventScroll:true});
  }
  function shipName(s:CampaignUnit,title:string) {
    const b=button(title,()=>openHistory(s),"","ship-name");
    b.title="Show all persistence for "+s.name;
    b.setAttribute("aria-label",b.title);
    b.setAttribute("aria-pressed",String(overview===keyFor(s)));
    return b;
  }
  // Start group actions from the full campaign, even when the list is filtered.
  function setupButton(ship:CampaignUnit,compact=false) {
    const group=histories.get(keyFor(ship));
    const start=group.find(({m,ship:s})=>writable(m,s));
    const tracked=start?.ship.links.some(l=>l.loss);
    const verb=start?tracked?"Manage persistence":"Make persistent":"View persistence";
    const b=button(compact?"":verb+"…",()=>start?persist(start.m,start.ship):openHistory(ship),"link",
      compact?"primary ship-group-link":"primary ship-track");
    b.title=start?verb+" · "+ship.name+" · From "+name(start.m.id):
      (ship.managed?"Campaign-managed persistence":"View persistence")+" · "+ship.name;
    b.setAttribute("aria-label",b.title);
    return b;
  }
  function inspectHistory(group:Appearance[]) {
    const ship=group[0].ship;
    right.replaceChildren();
    const head=el("div","ship-heading"),title=el("div");
    title.append(el("h2","",ship.name),el("div","ship-code",hullName(ship)+" · "+ship.side));
    head.append(title);
    if(group.some(({m,ship:s})=>writable(m,s)))head.append(setupButton(ship));
    right.append(head);
    const summary=el("section","ship-assignment");
    summary.append(el("strong","","Campaign persistence"),el("span","ship-muted",group.length+(group.length===1?" appearance":" appearances")));
    if(group.some(r=>r.ship.managed))summary.append(el("p","","The campaign tracks the deployed hull automatically. A deployment slot can be filled by a different ship."));
    if(group.some(r=>r.ship.dynamic&&!r.ship.managed))
      summary.append(el("p","ship-muted","Dynamic slots can draw a different hull each time. Their variables follow the slot."));
    if(group.some(r=>!r.ship.managed&&(locked||r.m.partial)))summary.append(el("p","ship-muted",locked?"Open a writable copy to change persistence.":"Missions with INI directives must be edited in source."));
    right.append(summary);
    const history=el("section","ship-history");
    for(const {m,ship:s} of group) {
      const step=el("div","ship-step"),line=el("div","ship-location");
      const go=button(name(m.id),()=>focusUnit(m,s),"","ship-node");
      go.title="Inspect "+s.section+" in "+name(m.id);
      const file=button(s.section+" · L"+(s.line+1),()=>actions.open(s.index,true),"go-to-file","ship-link");
      file.title=pathName(m.file);
      line.append(go,file);
      const loss=[...new Set(s.links.filter(l=>l.loss).map(l=>l.name))];
      const spawn=[...new Set(s.links.filter(l=>/^spawn /i.test(l.condition)).map(l=>l.name))];
      const status=s.managed?"Automatic":loss.length?"Records loss · "+loss.join(", "):"No direct loss trigger";
      step.append(line,el("div","ship-muted",[labelFor(s),status,spawn.length?"Spawn condition · "+spawn.join(", "):""].filter(Boolean).join(" · ")));
      history.append(step);
    }
    right.append(history);
    traces(group.flatMap(r=>r.ship.links));
  }
  function shipActions(m:ShipMission,s:CampaignUnit) {
    const link={title:writable(m,s)?s.links.some(l=>l.loss)?"Manage persistence…":"Make persistent…":"View persistence…",
      run:()=>writable(m,s)?persist(m,s):openHistory(s),icon:"link",cls:"secondary ship-track",disabled:false};
    if(s.managed)return [link];
    return [
      {title:"Edit assignment…",run:()=>edit(false),icon:"edit",cls:"secondary",disabled:!writable(m,s)},link,
      {title:"Import into…",run:()=>edit(true),icon:"arrow-right",cls:"primary",disabled:!writable(m,s)||!destinations(m,s).length}
    ];
  }
  function inspect(m:ShipMission,ship:CampaignUnit) {
    right.replaceChildren();right.scrollTop=0;
    if(!ship) {
      right.append(el("p","ship-empty",air?"Select an aircraft to inspect its flight and campaign variables.":"Select a ship to inspect its assignment and campaign variables."));return;
    }
    const head=el("div","ship-heading"),title=el("div"),bar=el("div","ship-buttons");
    const heading=el("h2");heading.append(air?ship.name:shipName(ship,ship.name));
    title.append(heading,el("div","ship-code",hullName(ship)));
    if(!air)for(const action of shipActions(m,ship)) {
      const b=button(action.title,action.run,action.icon,action.cls);b.disabled=action.disabled;
      if(locked&&b.disabled)b.title="Open a writable copy of this campaign to make changes.";
      bar.append(b);
    }
    head.append(title,bar);
    const meta=el("div","ship-location");
    const file=button(ship.section+" · L"+(ship.line+1),()=>actions.open(ship.index,true),"go-to-file","ship-link");
    file.title=pathName(m.file);meta.append(jump(m.id),file);
    right.append(head,meta);
    const assignment=el("div","ship-assignment");
    if(ship.flight) {
      const {base,home,details}=ship.flight;
      assignment.append(el("strong","",ship.kind),el("span","ship-muted",details.subtitle));
      const facts=el("dl","flight-facts");
      function fact(key:string,value:string) {
        if(value)facts.append(el("dt","ship-muted",key),el("dd","",value));
      }
      fact("Campaign airbase",base);
      fact("Home base",home&&m.targets[home]&&m.targets[home]!==home?m.targets[home]+" · "+home:home);
      for(const [label,value] of details.rows)if(label!=="Definition")fact(label,value);
      assignment.append(facts);
    } else if(ship.managed) {
      assignment.append(el("strong","",ship.managed),el("span","ship-muted","Managed by the campaign"),
        el("p","",managedInfo(ship)));
      if(ship.links.length)assignment.append(el("p","ship-muted","The variables below refer to the deployment slot, regardless of which hull occupies it."));
    } else if(ship.dynamic) {
      const groups=fleet.pools.filter(p=>p.kind===ship.kind&&p.roster.toLowerCase()===ship.roster.toLowerCase());
      const accepted=new Set(ship.allowed);
      const matching=[...new Map(groups.flatMap(p=>p.hulls).filter(h=>!accepted.size||accepted.has(h.id)||
        accepted.has(h.id.split(",")[0])).map(h=>[h.id,h])).values()];
      const pool=groups.find(p=>p.hulls.length===accepted.size&&p.hulls.every(h=>accepted.has(h.id)));
      const details=el("details");
      const desc=el("summary","","Dynamic slot · "+ship.roster+(pool?" · "+groupName(pool):""));
      details.append(desc);
      for(const h of matching)details.append(el("div","ship-candidate",h.label+" · "+h.id));
      if(!matching.length)details.append(el("p","ship-code",ship.allowed.join(" | ")||"No type filter"));
      assignment.append(details,el("p","ship-muted",(matching.length?matching.length+" roster matches. ":"")+
        "The game chooses the hull. A flag tracks the slot unless the mission fixes its identity."));
    } else assignment.append(el("strong","","Fixed ship"),el("span","ship-muted","Uses the authored hull and variant."));
    right.append(assignment);
    if(!ship.links.length&&!ship.managed)right.append(el("p","ship-empty","No linked loss triggers or variable spawn conditions."));
    traces(ship.links,m,ship);
  }
  function traces(links:CampaignUnit["links"],m?:ShipMission,ship?:CampaignUnit) {
    const keys=[...new Set([...links].sort((a,b)=>Number(!!b.loss)-Number(!!a.loss)).map(l=>l.name))];
    for(const key of keys) {
      const related=uses.get(key)??[],rows=related.filter(r=>r.role!=="Default");
      const group=el("section","ship-trace"),top=el("div","ship-trace-head");
      const variable=button(key,()=>actions.variable(key),"symbol-variable","ship-variable");
      variable.title="Inspect variable and defaults";
      const ids=[...new Set(rows.map(r=>r.entry??0))].sort((a,b)=>a-b);
      const entries=ids.filter(Boolean).length;
      top.append(variable,el("span","stats",entries+" "+(entries===1?"entry":"entries")));group.append(top);
      if(!m) {
        const defaults=related.filter(r=>r.role==="Default");
        if(defaults.length) {
          const values=el("details","ship-defaults");
          values.append(el("summary","","Defaults · "+[...new Set(defaults.map(r=>r.value))].join(", ")+" ("+defaults.length+")"));
          for(const row of defaults) {
            const line=el("div","ship-location");
            line.append(row.entry?jump(row.entry):el("span","","Campaign"),el("code","",row.value),source(row));values.append(line);
          }
          group.append(values);
        }
      }
      for(const id of ids) {
        const step=el("div","ship-step"),stage=mission(id);
        step.classList.toggle("here",id===m?.id);
        step.append(id?jump(id):el("strong","","Campaign"));
        for(const row of rows.filter(r=>(r.entry??0)===id)) {
          const line=el("div","ship-fact"),writer=row.role==="Write";
          const targets=stage?[...stage.ships,...stage.aircraft].filter(s=>s.links.some(l=>l.name===key&&l.line===row.line)):[];
          const owner=targets.length===1?targets[0]:undefined,link=targets[0]?.links.find(l=>l.name===key&&l.line===row.line);
          const subject=stage?.targets[row.section];
          const reason=row.reason==="Spawn AND"?"Spawn if":row.reason==="Spawn OR"?"Spawn if any":row.reason;
          const text=writer?[row.reason,link?.condition?.replace(/([a-z])([A-Z])/g,"$1 $2"),targets.length>1?targets.length+" units":owner?.managed?owner.section:owner?.name].filter(Boolean).join(" · "):
            [reason,subject,subject!==row.section?row.section:""].filter(Boolean).join(" · ");
          const item=el("span","ship-fact-label",text);
          item.title=row.section+" · "+row.reason;
          line.append(el("span",writer?"ship-write":"ship-read",writer?"Write":"Read"),item,el("code","",row.value),source(row));
          if(owner&&owner!==ship&&!!owner.flight===air) {
            const go=el("button","ship-link");go.append(icon("arrow-right"));
            go.title="Inspect "+owner.name;go.setAttribute("aria-label",go.title);
            go.onclick=()=>focusUnit(stage,owner);
            line.append(go);
          }
          step.append(line);
        }
        group.append(step);
      }
      right.append(group);
    }
    if(keys.length)right.append(el("p","ship-muted","Entries are ordered by campaign number. Branches and other conditions can change what spawns."));
  }
  function reveal() {active?.scrollIntoView({block:"nearest"});}
  function render(keepInspector=false) {
    context.close();
    const terms=search.value.toLowerCase().trim().split(/\s+/),id=Number(scope.value);
    const rows=fleet.missions.filter(m=>!id||m.id===id).flatMap(m=>units(m).filter(s=>{
      const f=filter.value;
      if(f==="persistent"&&!s.links.some(l=>l.loss)||f==="linked"&&!s.links.length)return false;
      if(f==="managed"&&!s.managed||f==="anchors"&&s.managed!=="Deployment anchor")return false;
      if(f==="fixed"&&(s.dynamic||s.managed)||f==="dynamic"&&(!s.dynamic||s.managed))return false;
      if(f==="base"&&!s.flight?.base||(f==="Aircraft"||f==="Helicopter")&&f!==s.kind)return false;
      const haystack=[s.name,s.section,s.hull.id,name(m.id),s.roster,labelFor(s),s.flight?.base,s.flight?.home,s.flight?.loadout,
        s.flight?.details.subtitle,...s.links.map(l=>l.name)].join(" ").toLowerCase();
      return terms.every(t=>haystack.includes(t));
    }).map(ship=>({m,ship})));
    // Group authored appearances, never infer identity from a loss flag or
    // section number. Multiple slots in one mission remain separate rows.
    const byShip=grouping.value==="ship",groups=new Map<string,typeof rows>();
    for(const row of rows) {
      const {ship:s,m}=row;
      const key=byShip?keyFor(s):String(m.id);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(row);
    }
    const ordered=[...groups.values()];
    if(byShip) {
      ordered.sort(([a],[b])=>natural.compare(a.ship.name,b.ship.name)||natural.compare(a.ship.hull.id,b.ship.hull.id));
      for(const group of ordered)group.sort((a,b)=>a.m.id-b.m.id||a.ship.line-b.ship.line);
    }
    if(overview&&!rows.some(r=>keyFor(r.ship)===overview))overview=undefined;
    const chosen=rows.find(r=>r.m.id===selected?.id&&r.ship.section===selected.section)??ordered[0]?.[0];
    list.replaceChildren();active=undefined;
    count.textContent=rows.length+(rows.length===1?" appearance":" appearances");
    add.disabled=air||locked||!fleet.missions.some(m=>!m.partial&&m.ships.some(s=>!s.managed&&destinations(m,s).some(t=>!id||id===t.id)));
    add.title=locked?"Open a writable copy to import a ship.":add.disabled?"A previous mission with ships is required.":"Import from an earlier mission";
    if(!chosen)list.append(el("p","ship-empty",fleet.missions.length?air?"No aircraft match these filters.":"No ships match these filters.":"No missions available."));
    for(const group of ordered) {
      const {ship:first,m:entry}=group[0];
      const heading=el("div","ship-group");
      const [type,variant]=first.hull.id.split(",");
      const shipTitle=[first.name,(air||first.name===type)&&variant,group.every(r=>!r.ship.managed&&r.ship.dynamic)&&"Dynamic slot"].filter(Boolean).join(" · ");
      const title=byShip?shipTitle:name(entry.id);
      heading.title=byShip?first.name+" · "+hullName(first):title;
      if(byShip&&!air) {
        const groupTitle=shipName(first,title);
        heading.append(groupTitle,setupButton(first,true));
        if(overview===keyFor(first))active=groupTitle;
      } else heading.append(el("span","",title));
      if(group.length>1)heading.append(el("span","var-count",String(group.length)));
      list.append(heading);
      for(const row of group) {
        const {ship:s,m}=row;
        const b=button("",()=>{
          overview=undefined;active?.setAttribute("aria-pressed","false");active=b;b.setAttribute("aria-pressed","true");
          selected={id:m.id,section:s.section};inspect(m,s);
        },"","ship-row");
        b.oncontextmenu=e=>{
          b.focus({preventScroll:true});b.click();
          context.show(e,s.name+" · #"+m.id,[
            ...(air?[]:shipActions(m,s)),
            ...(!air&&writable(m,s)?[{title:"View all persistence",run:()=>openHistory(s)}]:[]),
            {title:"Open mission on graph",run:()=>actions.jump(m.id)},
            {title:"Go to definition",run:()=>actions.open(s.index,true),disabled:s.index===undefined},
            {title:"Show all appearances",run:()=>focusUnit(m,s,s.name)}
          ]);
        };
        if(byShip&&row===group[0])heading.oncontextmenu=b.oncontextmenu;
        b.setAttribute("aria-pressed",String(!overview&&row===chosen));
        if(!overview&&row===chosen)active=b;
        const label=el("span"),detail=[s.section,labelFor(s),s.flight?.loadout].filter(Boolean).join(" · ");
        label.append(el("strong","",byShip?name(m.id):s.name),el("small","",detail));
        b.setAttribute("aria-label",[s.name,name(m.id),detail].join(", "));
        b.title=[s.name+" · "+hullName(s),name(m.id),...s.links.map(l=>l.name)].join("\n");
        b.append(icon(s.flight?"send":s.managed?"server-process":s.dynamic?"symbol-array":"symbol-object"),label);
        if(s.links.length)b.append(icon("link"));
        list.append(b);
      }
    }
    selected=chosen&&{id:chosen.m.id,section:chosen.ship.section};
    if(overview)inspectHistory(histories.get(overview));
    else if(!keepInspector)inspect(chosen?.m,chosen?.ship);
  }
  list.onkeydown=e=>{
    if(!["ArrowUp","ArrowDown","Home","End"].includes(e.key))return;
    const items=Array.from(list.querySelectorAll<HTMLButtonElement>("button.ship-row"));
    const group=active?.closest(".ship-group");
    const i=group?items.indexOf(group.nextElementSibling as HTMLButtonElement)-(e.key==="ArrowDown"?1:0):items.indexOf(active);
    const target=items[e.key==="Home"?0:e.key==="End"?items.length-1:i+(e.key==="ArrowUp"?-1:1)];
    if(target){e.preventDefault();target.click();target.focus();reveal();}
  };
  grouping.onchange=()=>{render(!overview);reveal();actions.regroup();};
  scope.onchange=filter.onchange=search.oninput=()=>{render();reveal();};
  search.onkeydown=e=>{if(e.key==="Enter")active?.focus();};
  list.append(el("p","ship-empty","Reading mission files…"));add.disabled=true;

  function persist(m:ShipMission,ship:CampaignUnit) {
    const snapshot=revision,form=el("div","ship-form ship-persist"),bar=el("div","bar"),foot=el("footer");
    const close=()=>dialog.close(),apply=button("Make persistent",save,"","primary");
    bar.append(el("h2","","Make "+ship.name+" persistent"),button("Close",close,"close"));
    const flags=[...new Set(ship.links.filter(l=>l.loss).map(l=>l.name))];
    const mode=el("select"),flag=el("input"),field=label("New loss variable",flag);
    const used=new Set([...uses.keys()].map(n=>n.toLowerCase()));
    const base=ship.name.replace(/[^\p{L}\p{N}]+/gu,"_").replace(/^_+|_+$/g,"")||ship.section;
    flag.value=base+"_Lost";
    for(let i=2;used.has(flag.value.toLowerCase());i++)flag.value=base+"_"+i+"_Lost";
    options(mode,[...flags.map(n=>[n,"Reuse "+n] as [string,string]),["","Create a new variable"]]);
    if(flags.length) {
      bar.querySelector("h2").textContent="Manage persistence for "+ship.name;
      apply.textContent="Apply changes";form.append(label("Loss variable",mode));
    }
    form.append(field,el("div","ship-muted","From "+name(m.id)+", destruction sets the variable to True. Later appearances require False and record losses too."));
    const title=el("div","ship-summary"),count=el("strong"),all=button("Show all missions",()=>{
      showAll=!showAll;refresh();
    },"","ship-link");
    title.append(count,all);
    const list=el("div","ship-matches"),pin=el("input"),pinRow=el("label","check");
    pin.type="checkbox";pin.checked=true;
    pinRow.append(pin,"Pin dynamic slots to their authored hulls");
    const help=el("div","ship-muted");
    form.append(title,list,pinRow,help,error);
    error.textContent="";foot.append(button("Cancel",close),apply);
    dialog.replaceChildren(bar,form,foot);
    const same=(s:CampaignUnit)=>!s.managed&&keyFor(s)===keyFor(ship);
    const unique=!ship.dynamic&&ship.hull.id.includes(",")&&m.ships.filter(same).length===1;
    const seen=new Set([m.file]);
    const rows=fleet.missions.filter(n=>n.id>m.id).flatMap(n=>{
      if(seen.has(n.file))return [];
      seen.add(n.file);
      const choices=n.ships.filter(s=>!s.managed&&s.kind===ship.kind);
      if(!choices.length)return [];
      const matches=choices.filter(same),match=matches.length===1?matches[0]:undefined;
      const auto=unique&&match&&!match.dynamic&&!match.spawnConflict&&!n.partial&&
        !match.links.some(l=>l.loss&&l.name!==mode.value);
      const row=el("label","ship-match"),caption=el("span","",name(n.id)),select=el("select");
      const blocked=n.partial?"INI directives · edit in source":match?.spawnConflict?"OR rule · review in source":
        matches.length>1?matches.length+" possible matches · choose one":match?"Possible match · confirm ship":"Skip mission";
      select.add(new Option(blocked,""));
      for(const s of [...matches,...choices.filter(s=>!same(s))]) {
        const suffix=s.spawnConflict?" · OR rule":s.dynamic?" · Dynamic":"";
        const option=new Option(s.name+" · "+s.section+suffix,s.section);
        option.disabled=!!s.spawnConflict;option.title=hullName(s);
        select.add(option);
      }
      select.disabled=n.partial||choices.every(s=>s.spawnConflict);
      if(auto)select.value=match.section;
      select.onchange=refresh;
      caption.title=n.file;row.append(caption,select);list.append(row);
      return [{n,row,select,matched:!!matches.length}];
    });
    let showAll=!rows.some(r=>r.matched);
    const chosen=()=>rows.filter(r=>r.select.value);
    function refresh() {
      field.hidden=!!mode.value;
      const selected=chosen();
      count.textContent="Later appearances ("+selected.length+")";
      all.hidden=!rows.some(r=>!r.matched);
      all.textContent=showAll?"Show matches":"Show all missions";
      for(const r of rows)r.row.hidden=!showAll&&!r.matched&&!r.select.value;
      pinRow.hidden=!ship.dynamic&&!selected.some(r=>r.n.ships.some(s=>s.section===r.select.value&&s.dynamic));
      help.textContent=(!pinRow.hidden?(pin.checked?"Selected dynamic slots will become fixed ships. ":"The variable will track each slot even if its hull changes. "):"")+
        (selected.length?"Existing orders, positions and spawn conditions are preserved.":
          "Only the starting mission will be tracked. Use Import ship to add a later appearance.");
      error.textContent="";
    }
    function save() {
      const loss=mode.value||flag.value.trim();
      if(!loss){error.textContent="Enter a loss variable.";return;}
      if(!mode.value&&used.has(loss.toLowerCase())){error.textContent="This variable already exists. Choose a new name.";return;}
      const later=chosen().map(r=>({id:r.n.id,section:r.select.value}));
      apply.disabled=true;error.textContent="";
      actions.edit({mode:"persist",from:m.id,section:ship.section,loss,createLoss:!mode.value,pin:pin.checked,later},snapshot);
    }
    mode.onchange=pin.onchange=refresh;
    refresh();dialog.showModal();dialog.scrollTop=0;
  }

  function edit(importing:boolean,pickSource=false) {
    const snapshot=revision,from=el("select"),unit=el("select"),to=el("select"),side=el("select");
    const lat=el("input"),lon=el("input"),mode=el("select"),roster=el("select"),pool=el("select"),fixed=el("select");
    const loss=el("select"),flag=el("input"),choices=el("div","ship-choices"),help=el("p","ship-muted");
    const form=el("div","ship-form"),bar=el("div","bar"),foot=el("footer");
    const record=el("input"),track=el("label","check");
    record.type="checkbox";record.checked=true;track.append(record,"Record losses in the destination mission too");
    let ship:CampaignUnit;
    const close=()=>dialog.close();
    const submit=button(importing?"Import ship":"Apply",save,"","primary");
    const latRow=label("Latitude",lat),lonRow=label("Longitude",lon),coords=el("div","ship-coords");
    coords.append(latRow,lonRow);
    for(const node of [lat,lon]){node.type="number";node.step="any";}
    bar.append(el("h2","",importing?"Import ship from a previous mission":"Edit ship assignment"),button("Close",close,"close"));
    const modeRow=label("Assignment",mode),rosterRow=label("Roster",roster),poolRow=label("Pool",pool);
    modeRow.classList.add("ship-mode");
    const fixedRow=label("Hull and variant",fixed),flagRow=label("New loss variable",flag);
    fixedRow.classList.add("ship-fixed");
    const available=fleet.missions.filter(m=>!m.partial);
    const opts=(ms:ShipMission[])=>ms.map(m=>[String(m.id),name(m.id)] as [string,string]);
    const preferred=pickSource&&mission(Number(scope.value));
    const candidates=(m:ShipMission)=>m.ships.filter(s=>!s.managed&&(!importing||destinations(m,s).some(t=>!preferred||preferred===t)));
    const origins=available.filter(m=>candidates(m).length);
    const initial=preferred?origins.at(-1)?.id:selected?.id;
    options(from,opts(origins),String(initial));
    if(importing)form.append(label("From mission",from),label("Ship or slot",unit),label("Destination mission",to),label("Side",side),coords);
    else form.append(el("strong","",name(selected.id)+" · "+mission(selected.id).ships.find(s=>s.section===selected.section).name));
    form.append(modeRow,rosterRow,fixedRow,poolRow,choices);
    if(importing)form.append(label("Spawn condition",loss),flagRow,track);
    error.textContent="";form.append(help,error);foot.append(button("Cancel",close),submit);
    dialog.replaceChildren(bar,form,foot);

    function groups() {
      return fleet.pools.filter(p=>p.kind===ship.kind&&p.roster.toLowerCase()===roster.value.toLowerCase());
    }
    function updateChoices() {
      const custom=mode.value==="custom",dynamic=mode.value==="pool"||custom;
      rosterRow.hidden=!dynamic&&(roster.options.length<2||mode.value==="keep");fixedRow.hidden=mode.value!=="fixed";
      poolRow.hidden=!dynamic;choices.hidden=!custom;
      const group=groups()[Number(pool.value)],hulls=group?.hulls??groups().flatMap(g=>g.hulls);
      choices.replaceChildren();
      const seen=new Set<string>();
      if(custom)for(const h of hulls) {
        if(seen.has(h.id))continue;
        seen.add(h.id);
        const check=el("input");check.type="checkbox";check.value=h.id;
        check.checked=ship.dynamic?ship.allowed.includes(h.id)||ship.allowed.includes(h.id.split(",")[0]):h.id===ship.hull.id;
        const row=el("label","check");row.title=h.id;row.append(check,h.label,el("small","",h.id));choices.append(row);
      }
      const groupMode=mode.value==="pool";
      help.textContent=(mode.value==="keep"?"Keeps the original slot and its filters. Some roster details are unavailable. ":
        groupMode?"Copies the pool’s current "+hulls.length+" hulls into the slot. ":
        custom?"The game picks from the checked hulls. ":fixed.value!==ship.hull.id?"Switching hulls resets the ship’s name to the selected variant. ":"The mission uses a fixed hull. ")+
        (dynamic?"The slot can draw a different hull in each mission. ":"")+
        (importing?"Orders, waypoints and formation membership stay in the source mission.":"");
    }
    function updatePools() {
      const optionsForHull=new Map([[ship.hull.id,ship.name+" · "+hullName(ship)]]);
      const gs=groups();
      for(const g of gs)for(const h of g.hulls)if(!optionsForHull.has(h.id))optionsForHull.set(h.id,h.label+" · "+h.id);
      options(fixed,[...optionsForHull],ship.hull.id);
      const poolOptions=gs.map((g,i)=>[String(i),groupName(g)+" ("+g.hulls.length+")"] as [string,string]);
      if(mode.value==="custom")poolOptions.unshift(["-1","All pools"]);
      const match=gs.findIndex(g=>g.hulls.length===ship.allowed.length&&g.hulls.every(h=>ship.allowed.includes(h.id)));
      const fallback=gs.findIndex(g=>g.hulls.some(h=>h.id===ship.hull.id));
      options(pool,poolOptions,String(match<0&&(!ship.dynamic||mode.value==="pool")?fallback:match));
      updateChoices();
    }
    function destination() {
      const dest=mission(Number(to.value));
      if(!dest)return;
      options(side,importSides(dest,ship).map(s=>[s,s]),ship.side);
      const pos=dest.center??ship.position;
      lat.value=pos?String(pos.lat):"";lon.value=pos?String(pos.lon):"";
    }
    function selectUnit() {
      const m=mission(Number(from.value));ship=m.ships.find(s=>s.section===unit.value);
      options(to,opts(destinations(m,ship)),String(preferred?preferred.id:to.value));
      const pools=fleet.pools.filter(p=>p.kind===ship.kind);
      const rosters=[...new Set(pools.map(p=>p.roster))];
      options(roster,rosters.map(r=>[r,r]),rosters.find(r=>r.toLowerCase()===ship.roster.toLowerCase()));
      const exact=groups().some(g=>g.hulls.length===ship.allowed.length&&g.hulls.every(h=>ship.allowed.includes(h.id)));
      const modes:[string,string][]=[["fixed","Fixed ship"]];
      if(pools.length)modes.push(["pool","Dynamic slot · whole pool"],["custom","Dynamic slot · choose hulls"]);
      const canMatch=roster.value.toLowerCase()===ship.roster.toLowerCase()&&ship.allowed.length&&
        ship.allowed.every(id=>groups().some(g=>g.hulls.some(h=>h.id===id)));
      if(ship.dynamic&&!canMatch)modes.push(["keep","Keep current dynamic slot"]);
      options(mode,modes,ship.dynamic?(canMatch?exact?"pool":"custom":"keep"):"fixed");
      const flags=[...new Set(ship.links.filter(l=>l.loss).map(l=>l.name))];
      const lossOptions:[string,string][]=flags.map(n=>[n,"Only if "+n+" is false"]);
      lossOptions.push(["","Always spawn"],["+","Create loss trigger in source mission"]);
      options(loss,lossOptions);flagRow.hidden=true;track.hidden=!loss.value;
      flag.value="M"+m.id+"_"+ship.section+"_Lost";
      destination();updatePools();
    }
    function changeOrigin() {
      const m=mission(Number(from.value));
      options(unit,candidates(m).map(s=>[s.section,s.name+" · "+s.section]),m.id===selected?.id?selected.section:undefined);
      selectUnit();
    }
    function save() {
      const change:ShipChange={from:Number(from.value),section:ship.section,mode:mode.value==="keep"?"keep":mode.value==="fixed"?"fixed":"dynamic",roster:roster.value};
      if(importing) {
        if(!lat.value||!lon.value){error.textContent="Enter a latitude and longitude.";return;}
        change.to=Number(to.value);change.side=side.value;change.point={lat:lat.valueAsNumber,lon:lon.valueAsNumber};
        change.createLoss=loss.value==="+";change.loss=change.createLoss?flag.value.trim():loss.value;
        change.recordLoss=!!change.loss&&record.checked;
        if(change.createLoss&&!change.loss){error.textContent="Enter the new variable name.";return;}
      }
      if(change.mode==="fixed")change.hull=fixed.value;
      else if(change.mode==="dynamic") {
        change.allowed=mode.value==="pool"?groups()[Number(pool.value)].hulls.map(h=>h.id):
          Array.from(choices.querySelectorAll<HTMLInputElement>("input:checked"),c=>c.value);
        if(!change.allowed.length){error.textContent="Select at least one eligible hull.";return;}
      }
      submit.disabled=true;error.textContent="";actions.edit(change,snapshot);
    }
    from.onchange=changeOrigin;unit.onchange=selectUnit;to.onchange=destination;
    loss.onchange=()=>{flagRow.hidden=loss.value!=="+";track.hidden=!loss.value;};
    mode.onchange=roster.onchange=updatePools;pool.onchange=fixed.onchange=updateChoices;
    changeOrigin();dialog.showModal();dialog.scrollTop=0;
  }
  return {root,search,reveal,
    get byMission(){return grouping.value==="mission";},
    filter(id:number) {overview=undefined;pending=id;scope.value=String(id);search.value=filter.value="";render();reveal();},
    result(msg:Selected&{error?:string}) {
      if(msg.error) {
        error.textContent=msg.error;
        const submit=dialog.querySelector<HTMLButtonElement>(".primary");
        if(submit)submit.disabled=false;
        return;
      }
      dialog.close();awaiting=msg;
    },
    update(data:Fleet,report:VariableReport,entries:MissionNode[],next:number,readOnly:boolean) {
      nodes=entries;revision=next;locked=readOnly;fleet=data??{missions:[],pools:[]};
      histories.clear();
      if(!air)for(const m of fleet.missions)for(const ship of m.ships) {
        const key=keyFor(ship);
        if(!histories.has(key))histories.set(key,[]);
        histories.get(key).push({m,ship});
      }
      for(const group of histories.values())group.sort((a,b)=>a.m.id-b.m.id||a.ship.line-b.ship.line);
      uses=new Map();
      for(const row of report.rows) {
        if(!uses.has(row.name))uses.set(row.name,[]);
        uses.get(row.name).push(row);
      }
      const missing=nodes.filter(n=>n.type==="Mission"&&!mission(n.id));
      partial.textContent=missing.length?missing.length+" unavailable":"";
      partial.title=missing.map(n=>n.file).join("\n");
      options(scope,[["","All missions"],...fleet.missions.map(m=>[String(m.id),name(m.id)] as [string,string])],
        pending?String(pending):scope.value);pending=undefined;
      if(awaiting) {
        overview=undefined;selected=awaiting;scope.value=String(awaiting.id);search.value=filter.value="";awaiting=undefined;
      }
      const top=right.scrollTop;render();right.scrollTop=top;
      if(!root.hidden)reveal();
    }
  };
}
