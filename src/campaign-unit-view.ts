import {enemyShip,enemyPoolOptions,rosterHull,fixedChoices,flightLoadouts,slotPools} from "./campaign-unit-options";
import {contextMenu} from "./scenario-menu";
import type {Fleet,CampaignUnit,UnitAction,UnitChange,UnitMission,UnitPool,UnitTab} from "./campaign-units";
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
const groupName=(p:UnitPool)=>p.name.replace(/^(Surface|Submarines|Aircraft|Helicopters)(MajorFlagships|Persistent|Reusable)_?/i,"$2 · ").replaceAll("_"," ");
const missionName=(id:number,nodes:MissionNode[])=>"#"+id+"  "+(nodes.find(n=>n.id===id)?.name??"");
const hullName=(s:CampaignUnit)=>s.hull.id.replace(","," · ");
function sideName(s:CampaignUnit) {
  const name=s.nation||s.side;
  return s.role==="Other"||s.role.toLowerCase()===name.toLowerCase()?name:s.role+" · "+name;
}
const sideKey=(s:CampaignUnit)=>[["Player","OPFOR","Friendly","Neutral","Other"].indexOf(s.role),s.side.toLowerCase(),s.nation].join("/");
const labelFor=(s:CampaignUnit)=>s.alternatives?"Unit choices":s.managed??(s.formation?"Dynamic formation":s.dynamic?"Dynamic slot":
  s.theater?s.theater.persistent?"Persistent enemy ship":"Reusable enemy ship":
  s.flight?s.kind:s.kind==="LandUnit"?"Ground unit":"Fixed ship");
type Appearance={m:UnitMission;unit:CampaignUnit};
type Selected={id:number;section:string};
type Actions={
  open:(index:number,unit:boolean)=>void;jump:(id:number)=>void;variable:(name:string)=>void;
  edit:(change:UnitAction,revision:number,tab:UnitTab)=>void;
  regroup:()=>void;
};
export function unitView(actions:Actions,tab:UnitTab,byMission=false) {
  const air=tab==="aircraft",ground=tab==="ground",context=contextMenu();
  const noun=air?"aircraft":ground?"ground unit":"ship",choice=air?"squadron":ground?"unit":"hull",importLabel="Import "+noun;
  const root=el("div","ship-view"),left=el("div","ship-left"),right=el("div","ship-right");
  const search=el("input"),scope=el("select"),filter=el("select"),list=el("div","ship-list"),tools=el("div","ship-tools");
  const grouping=el("select"),natural=new Intl.Collator(undefined,{numeric:true,sensitivity:"base"});
  grouping.setAttribute("aria-label","Group appearances by");
  options(grouping,[["ship","Group by "+noun],["mission","Group by mission"]],byMission?"mission":"ship");
  search.type="search";search.placeholder=air?"Aircraft, loadout or base":ground?"Ground unit, side or variable":"Ship, side, hull or variable";search.setAttribute("aria-label",search.placeholder);
  scope.setAttribute("aria-label","Mission");filter.setAttribute("aria-label",air?"Aircraft filter":ground?"Ground unit filter":"Ship filter");
  const specific:[string,string][]=air?[["","All aircraft"],["Aircraft","Fixed wing"],["Helicopter","Helicopters"],["base","Campaign airbase"]]:
    ground?[["","All ground units"]]:
    [["","All ships"],["managed","Campaign managed"],["anchors","Deployment anchors"],["theater","Persistent enemy ships"],
      ["reusable","Reusable enemy ships"],["formation","Dynamic formations"]];
  if(!ground)specific.push(["dynamic","Dynamic slots"],["fixed","Fixed "+tab]);
  options(filter,[...specific,["linked","Variable links"],["persistent","Loss tracked"]]);
  const count=el("span","stats"),partial=el("span","warning"),summary=el("div","ship-summary");
  const add=button(importLabel,()=>edit(true,true),"add","primary");
  summary.append(count,partial,add);
  tools.append(scope,grouping,search,filter);left.append(tools,summary,list);root.append(left,right);
  const dialog=el("dialog","ship-dialog"),error=el("p","warning");
  error.setAttribute("role","alert");root.append(dialog);
  let fleet:Fleet={missions:[],pools:[],loadouts:{},taskForceMode:false},nodes:MissionNode[]=[],revision=0,locked=true;
  let selected:Selected,pending:number,active:HTMLButtonElement,awaiting:Selected;
  let uses=new Map<string,VariableRow[]>(),overview:string;
  const histories=new Map<string,Appearance[]>();
  const lossNames=new Set<string>();
  const name=(id:number)=>missionName(id,nodes);
  const mission=(id:number)=>fleet.missions.find(m=>m.id===id);
  const jump=(id:number)=>button(name(id),()=>actions.jump(id),"type-hierarchy","ship-node");
  const source=(row:VariableRow)=>{
    const b=button("L"+(row.line+1),()=>actions.open(row.index,false),"go-to-file","ship-link");
    b.title=pathName(row.file)+":"+(row.line+1)+" · "+row.section;
    b.setAttribute("aria-label","Open "+b.title);return b;
  };
  const units=(m:UnitMission)=>m[tab];
  const importSides=(m:UnitMission,s:CampaignUnit)=>m.importSides[s.sectionKind];
  const destinations=(m:UnitMission,s:CampaignUnit)=>fleet.missions.filter(n=>
    n.id>m.id&&!n.partial&&n.file!==m.file&&importSides(n,s).length);
  const writable=(m:UnitMission,s:CampaignUnit)=>!locked&&!m.partial&&!s.managed&&!s.alternatives;
  const tracked=(s:CampaignUnit)=>s.theater?.persistent||s.links.some(l=>l.loss||(/^spawn /i.test(l.condition)&&lossNames.has(l.name)));
  const keyFor=(s:CampaignUnit)=>JSON.stringify([sideKey(s),s.name,s.hull.id,s.alternatives,s.kind,s.formation||s.dynamic]);
  const canTrack=(m:UnitMission,s:CampaignUnit)=>writable(m,s)&&(!enemyShip(s)||enemyPoolOptions(fleet,s).length>0);
  const trackLabel=(s:CampaignUnit)=>enemyShip(s)?"Add to persistent roster":s.links.some(l=>l.loss)?"Manage persistence":"Make persistent";
  function trackingInfo(s:CampaignUnit) {
    if(s.formation)return "Formation rule · "+s.formation.split("|").join(", ")+(s.zone?" · Spawn zone "+s.zone:"");
    if(!enemyShip(s))return "";
    if(s.dynamic)return "The roster tracks the ships drawn for this slot. Choose a fixed ship to add a specific variant.";
    if(s.theater)return (s.theater.persistent?"Losses carry forward automatically.":"Losses are counted. This variant can be drawn again.")+
      " "+s.theater.pool+" · "+pathName(fleet.enemyRoster.file);
    if(!/^taskforce2$/i.test(s.side))return "Enemy roster persistence is only available for Taskforce2.";
    if(!fleet.enemyRoster)return "Set Taskforce2RosterFile in [DynamicUnitGeneration] to enable OPFOR persistence.";
    return fleet.enemyRoster.problem||(!fleet.enemyRoster.nations.length?"Define a nation in the OPFOR roster first.":"This variant is outside the persistent roster.");
  }
  const managedInfo=(s:CampaignUnit)=>s.managed==="Deployment anchor"
    ?"This section places a deployed force. The named ship is a template. The campaign tracks the hull that actually deploys."
    :s.managed==="Replacement slot"?"The campaign fills this slot from the assigned force and tracks the deployed hull."
    :"The campaign supplies this ship from the player’s fleet and records losses automatically.";
  function focusUnit(m:UnitMission,s:CampaignUnit,query="") {
    overview=undefined;selected={id:m.id,section:s.section};scope.value=filter.value="";search.value=query;render();reveal();
  }
  function openHistory(unit:CampaignUnit) {
    overview=keyFor(unit);
    render();right.scrollTop=0;
    active?.focus({preventScroll:true});
  }
  function unitName(s:CampaignUnit,title:string) {
    const b=button(title,()=>openHistory(s),"","ship-name");
    b.title="Show all persistence for "+s.name;
    b.setAttribute("aria-label",b.title);
    b.setAttribute("aria-pressed",String(overview===keyFor(s)));
    return b;
  }
  // Start group actions from the full campaign, even when the list is filtered.
  function setupButton(unit:CampaignUnit,compact=false) {
    const group=histories.get(keyFor(unit));
    const editable=group.filter(r=>canTrack(r.m,r.unit));
    const existing=editable.find(r=>r.unit.links.some(l=>l.loss));
    if(!editable.length||compact&&group.some(r=>tracked(r.unit)))return;
    const start=existing??editable[0];
    const verb=trackLabel(start.unit);
    const b=button(compact?"":verb+"…",()=>persist(start.m,start.unit),"link",
      compact?"primary ship-group-link":"primary ship-track");
    b.title=verb+" · "+unit.name+(enemyShip(unit)?" · "+fleet.enemyRoster.file:" · From "+name(start.m.id));
    b.setAttribute("aria-label",b.title);
    return b;
  }
  function inspectHistory(group:Appearance[]) {
    const unit=group[0].unit;
    right.replaceChildren();
    const head=el("div","ship-heading"),title=el("div");
    title.append(el("h2","",unit.name),el("div","ship-code",hullName(unit)+" · "+sideName(unit)));
    head.append(title);
    const setup=setupButton(unit);
    if(setup)head.append(setup);
    right.append(head);
    const summary=el("section","ship-assignment");
    summary.append(el("strong","","Campaign persistence"),el("span","ship-muted",group.length+(group.length===1?" appearance":" appearances")));
    if(group.some(r=>r.unit.managed))summary.append(el("p","","The campaign tracks the deployed hull automatically. A deployment slot can be filled by a different ship."));
    if(trackingInfo(unit))summary.append(el("p","",trackingInfo(unit)));
    if(air)summary.append(el("p","ship-muted","These are mission placements. A squadron can have multiple aircraft. Each loss rule applies to the selected placement."));
    if(group.some(r=>r.unit.dynamic&&!r.unit.managed&&!enemyShip(r.unit)&&!r.unit.formation))
      summary.append(el("p","ship-muted","Dynamic slots can draw a different unit each time. Their variables follow the slot."));
    if(group.some(r=>!r.unit.managed&&(locked||r.m.partial)))summary.append(el("p","ship-muted",locked?"Open a writable copy to change persistence.":"Missions with INI directives must be edited in source."));
    right.append(summary);
    const history=el("section","ship-history");
    for(const {m,unit:s} of group) {
      const step=el("div","ship-step"),line=el("div","ship-location");
      const go=button(name(m.id),()=>focusUnit(m,s),"","ship-node");
      go.title="Inspect "+s.section+" in "+name(m.id);
      const file=button(s.section+" · L"+(s.line+1),()=>actions.open(s.index,true),"go-to-file","ship-link");
      file.title=pathName(m.file);
      line.append(go,file);
      const loss=[...new Set(s.links.filter(l=>l.loss).map(l=>l.name))];
      const spawn=[...new Set(s.links.filter(l=>/^spawn /i.test(l.condition)).map(l=>l.name))];
      const status=s.managed||s.theater?.persistent?"Automatic":loss.length?"Records loss · "+loss.join(", "):"No direct loss trigger";
      step.append(line,el("div","ship-muted",[labelFor(s),status,spawn.length?"Spawn condition · "+spawn.join(", "):""].filter(Boolean).join(" · ")));
      history.append(step);
    }
    right.append(history);
    traces(group.flatMap(r=>r.unit.links));
  }
  function unitActions(m:UnitMission,s:CampaignUnit) {
    const track=canTrack(m,s);
    const link={title:track?trackLabel(s)+"…":"View persistence…",
      run:()=>track?persist(m,s):openHistory(s),icon:"link",cls:"secondary ship-track",disabled:false};
    if(s.managed||s.alternatives)return [link];
    return [
      {title:"Edit assignment…",run:()=>edit(false),icon:"edit",cls:"secondary",disabled:!writable(m,s)},link,
      {title:"Import into…",run:()=>edit(true),icon:"arrow-right",cls:"primary",disabled:!writable(m,s)||!destinations(m,s).length}
    ];
  }
  function inspect(m:UnitMission,unit:CampaignUnit) {
    right.replaceChildren();right.scrollTop=0;
    if(!unit) {
      right.append(el("p","ship-empty",air?"Select an aircraft to inspect its flight and campaign variables.":ground?"Select a ground unit to inspect its assignment and campaign variables.":"Select a ship to inspect its assignment and campaign variables."));return;
    }
    const head=el("div","ship-heading"),title=el("div"),bar=el("div","ship-buttons");
    const heading=el("h2");heading.append(unitName(unit,unit.name));
    title.append(heading,el("div","ship-code",sideName(unit)+" · "+hullName(unit)));
    for(const action of unitActions(m,unit)) {
      const b=button(action.title,action.run,action.icon,action.cls);b.disabled=action.disabled;
      if(locked&&b.disabled)b.title="Open a writable copy of this campaign to make changes.";
      bar.append(b);
    }
    head.append(title,bar);
    const meta=el("div","ship-location");
    const file=button(unit.section+" · L"+(unit.line+1),()=>actions.open(unit.index,true),"go-to-file","ship-link");
    file.title=pathName(m.file);meta.append(jump(m.id),file);
    right.append(head,meta);
    const assignment=el("div","ship-assignment");
    if(unit.flight) {
      const {base,home,details}=unit.flight;
      assignment.append(el("strong","",unit.kind),el("span","ship-muted",details.subtitle));
      const facts=el("dl","flight-facts");
      function fact(key:string,value:string) {
        if(value)facts.append(el("dt","ship-muted",key),el("dd","",value));
      }
      fact("Campaign airbase",base);
      fact("Home base",home&&m.targets[home]&&m.targets[home]!==home?m.targets[home]+" · "+home:home);
      for(const [label,value] of details.rows)if(label!=="Definition")fact(label,value);
      assignment.append(facts);
    }
    if(unit.alternatives){
      assignment.append(el("strong","","Unit choices"));
      for(const row of unit.alternatives)assignment.append(el("div","ship-candidate",row));
      assignment.append(el("p","ship-muted","Edit these choices in the scenario. The preview alone does not establish a persistent identity."));
    }else if(unit.managed) {
      assignment.append(el("strong","",unit.managed),el("span","ship-muted","Managed by the campaign"),
        el("p","",managedInfo(unit)));
      if(unit.links.length)assignment.append(el("p","ship-muted","The variables below refer to the deployment slot, regardless of which hull occupies it."));
    } else if(unit.formation) {
      assignment.append(el("strong","","Dynamic formation"),el("span","ship-muted",unit.roster));
    } else if(unit.dynamic) {
      const groups=slotPools(fleet,unit,unit.roster);
      const accepted=new Set(unit.allowed);
      const matching=[...new Map(groups.flatMap(p=>p.hulls).filter(h=>!accepted.size||accepted.has(h.id)||
        accepted.has(h.id.split(",")[0])).map(h=>[h.id,h])).values()];
      const pool=groups.find(p=>p.hulls.length===accepted.size&&p.hulls.every(h=>accepted.has(h.id)));
      const details=el("details");
      const desc=el("summary","","Dynamic slot · "+unit.roster+(pool?" · "+groupName(pool):""));
      details.append(desc);
      for(const h of matching)details.append(el("div","ship-candidate",h.label+" · "+h.id+(h.count?" · ×"+h.count:"")));
      if(!matching.length)details.append(el("p","ship-code",unit.allowed.join(" | ")||"No type filter"));
      assignment.append(details,el("p","ship-muted",(matching.length?matching.length+" roster matches. ":"")+
        (enemyShip(unit)?"":"The game chooses the unit. A loss flag follows the slot unless its identity is fixed.")));
    } else if(!unit.flight)assignment.append(el("strong","",labelFor(unit)),el("span","ship-muted",unit.theater?"":ground?"Uses the authored type and variant.":"Uses the authored hull and variant."));
    if(trackingInfo(unit))assignment.append(el("p","",trackingInfo(unit)));
    right.append(assignment);
    if(!unit.links.length&&!unit.managed&&!enemyShip(unit))right.append(el("p","ship-empty","No linked loss triggers or variable spawn conditions."));
    traces(unit.links,m,unit);
  }
  function traces(links:CampaignUnit["links"],m?:UnitMission,unit?:CampaignUnit) {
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
          if(owner&&owner!==unit&&!!owner.flight===air) {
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
  // Build hidden subtab rows only when the user opens the subtab.
  let deferred=false;
  function reveal() {
    if(root.hidden)return;
    if(deferred)render();
    active?.scrollIntoView({block:"nearest"});
  }
  function render(keepInspector=false) {
    deferred=root.hidden;
    if(deferred)return;
    context.close();
    const terms=search.value.toLowerCase().trim().split(/\s+/),id=Number(scope.value);
    const rows=fleet.missions.filter(m=>!id||m.id===id).flatMap(m=>units(m).filter(s=>{
      const f=filter.value;
      if(f==="persistent"&&!tracked(s)||f==="linked"&&!s.links.length)return false;
      if(f==="managed"&&!s.managed||f==="anchors"&&s.managed!=="Deployment anchor")return false;
      if(f==="theater"&&!s.theater?.persistent||f==="reusable"&&s.theater?.persistent!==false||f==="formation"&&!s.formation)return false;
      if(f==="fixed"&&(s.dynamic||s.managed||s.theater)||f==="dynamic"&&(!s.dynamic||s.managed))return false;
      if(f==="base"&&!s.flight?.base||(f==="Aircraft"||f==="Helicopter")&&f!==s.kind)return false;
      const haystack=[s.name,s.section,s.hull.id,name(m.id),s.roster,sideName(s),s.theater?.pool,s.formation,s.zone,labelFor(s),s.flight?.base,s.flight?.home,s.flight?.loadout,
        s.flight?.details.subtitle,...s.links.map(l=>l.name)].join(" ").toLowerCase();
      return terms.every(t=>haystack.includes(t));
    }).map(unit=>({m,unit})));
    // Group authored appearances, never infer identity from a loss flag or
    // section number. Multiple slots in one mission remain separate rows.
    const byUnit=grouping.value==="ship",groups=new Map<string,typeof rows>();
    for(const row of rows) {
      const {unit:s,m}=row;
      const key=byUnit?keyFor(s):String(m.id);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(row);
    }
    const ordered=[...groups.values()];
    if(byUnit) {
      ordered.sort(([a],[b])=>natural.compare(sideKey(a.unit),sideKey(b.unit))||natural.compare(a.unit.name,b.unit.name)||natural.compare(a.unit.hull.id,b.unit.hull.id));
      for(const group of ordered)group.sort((a,b)=>a.m.id-b.m.id||a.unit.line-b.unit.line);
    }
    if(overview&&!rows.some(r=>keyFor(r.unit)===overview))overview=undefined;
    const chosen=rows.find(r=>r.m.id===selected?.id&&r.unit.section===selected.section)??ordered[0]?.[0];
    list.replaceChildren();active=undefined;
    count.textContent=rows.length+(rows.length===1?" appearance":" appearances");
    add.disabled=locked||!fleet.missions.some(m=>!m.partial&&units(m).some(s=>!s.managed&&destinations(m,s).some(t=>!id||id===t.id)));
    add.title=locked?"Open a writable campaign copy to import units.":add.disabled?"An earlier mission with eligible units is required.":"Import from an earlier mission";
    if(!chosen)list.append(el("p","ship-empty",fleet.missions.length?air?"No aircraft match these filters.":ground?"No ground units match these filters.":"No ships match these filters.":"No missions available."));
    list.classList.toggle("by-unit",byUnit);
    let lastSide="";
    for(const group of ordered) {
      const {unit:first,m:entry}=group[0];
      if(byUnit&&lastSide!==sideKey(first)) {
        lastSide=sideKey(first);
        const heading=el("h3","ship-side",sideName(first));
        heading.dataset.side=first.role;heading.title=first.side;
        list.append(heading);
      }
      const heading=el("div","ship-group");
      const [type,variant]=first.hull.id.split(",");
      const unitTitle=[first.name,(air||first.name===type)&&variant,first.formation?"Dynamic formation":first.dynamic&&"Dynamic slot"].filter(Boolean).join(" · ");
      const title=byUnit?unitTitle:name(entry.id);
      heading.title=byUnit?first.name+" · "+hullName(first):title;
      if(byUnit) {
        const groupTitle=unitName(first,title),setup=setupButton(first,true);
        heading.append(groupTitle);
        if(setup)heading.append(setup);
        if(overview===keyFor(first))active=groupTitle;
      } else heading.append(el("span","",title));
      if(group.length>1)heading.append(el("span","var-count",String(group.length)));
      list.append(heading);
      for(const row of group) {
        const {unit:s,m}=row;
        const b=button("",()=>{
          overview=undefined;active?.setAttribute("aria-pressed","false");active=b;b.setAttribute("aria-pressed","true");
          selected={id:m.id,section:s.section};inspect(m,s);
        },"","ship-row");
        b.oncontextmenu=e=>{
          b.focus({preventScroll:true});b.click();
          context.show(e,s.name+" · #"+m.id,[
            ...unitActions(m,s),
            ...(canTrack(m,s)?[{title:"View all persistence",run:()=>openHistory(s)}]:[]),
            {title:"Open mission on graph",run:()=>actions.jump(m.id)},
            {title:"Go to definition",run:()=>actions.open(s.index,true),disabled:s.index===undefined},
            {title:"Show all appearances",run:()=>focusUnit(m,s,s.name)}
          ]);
        };
        if(byUnit&&row===group[0])heading.oncontextmenu=b.oncontextmenu;
        b.setAttribute("aria-pressed",String(!overview&&row===chosen));
        if(!overview&&row===chosen)active=b;
        const label=el("span"),detail=[s.section,labelFor(s),s.flight?.loadout].filter(Boolean).join(" · ");
        label.append(el("strong","",byUnit?name(m.id):s.name),el("small","",detail));
        b.setAttribute("aria-label",[s.name,sideName(s),name(m.id),detail].join(", "));
        b.title=[s.name+" · "+hullName(s),sideName(s),name(m.id),detail,...s.links.map(l=>l.name)].join("\n");
        b.append(icon(s.flight?"send":ground?"location":s.managed?"server-process":s.dynamic?"symbol-array":"symbol-object"),label);
        if(!byUnit) {
          const badge=el("small","ship-side-badge",s.role==="Other"?s.side:s.role);
          badge.title=sideName(s);badge.dataset.side=s.role;label.append(badge);
        }
        if(s.links.length||s.theater?.persistent)b.append(icon("link"));
        list.append(b);
      }
    }
    selected=chosen&&{id:chosen.m.id,section:chosen.unit.section};
    if(overview)inspectHistory(histories.get(overview));
    else if(!keepInspector)inspect(chosen?.m,chosen?.unit);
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

  function linkRoster(m:UnitMission,unit:CampaignUnit) {
    const snapshot=revision,roster=fleet.enemyRoster,pools=enemyPoolOptions(fleet,unit);
    if(!pools.length)return;
    const close=()=>dialog.close(),bar=el("div","bar"),form=el("div","ship-form ship-roster"),foot=el("footer");
    bar.append(el("h2","","Make "+unit.name+" persistent"),button("Close",close,"close"));
    const to=el("select"),apply=button("Add to roster",save,"link","primary");
    options(to,pools.map(p=>[p,p]));
    if(pools.length>1){to.add(new Option("Choose the destination pool…",""),0);to.value="";}
    const hull=rosterHull(unit);
    const affected=fleet.missions.flatMap(n=>{
      const matches=n.ships.filter(s=>enemyShip(s)&&!s.dynamic&&s.side.toLowerCase()===unit.side.toLowerCase()&&
        rosterHull(s).toLowerCase()===hull.toLowerCase());
      return matches.length?[{mission:n,count:matches.length}]:[];
    });
    form.append(el("strong","",sideName(unit)+" · "+hull),el("div","ship-code",roster.file));
    if(unit.theater)form.append(el("div","","Move this variant out of "+unit.theater.pool+". Other variants stay in the reusable pool."));
    const pool=label("Persistent pool",to),hint=el("div","ship-muted");
    pool.classList.add("ship-roster-pool");
    form.append(pool,hint,el("div","","The game tracks losses for this type and variant across the campaign. Only the roster file will change."));
    const affectedList=el("details");
    const count=affected.reduce((sum,r)=>sum+r.count,0);
    affectedList.append(el("summary","",count+(count===1?" placement in ":" placements in ")+affected.length+(affected.length===1?" mission":" missions")));
    if(affected.some(r=>r.count>1))form.append(el("div","warning","Several ships share this variant in one mission. A loss can suppress all of them in later missions."));
    for(const r of affected)affectedList.append(el("div","ship-code",name(r.mission.id)+(r.count>1?" × "+r.count:"")));
    affectedList.open=affected.length<=5;
    form.append(affectedList,error);error.textContent="";
    function refresh() {
      apply.disabled=!to.value;
      hint.textContent=to.value&&!roster.sections.includes(to.value)?"Creates ["+to.value+"] in the roster.":"";
      hint.hidden=!hint.textContent;
    }
    function save() {
      if(!to.value)return;
      apply.disabled=true;error.textContent="";
      actions.edit({mode:"roster",from:m.id,section:unit.section,pool:to.value},snapshot,tab);
    }
    to.onchange=refresh;refresh();
    foot.append(button("Cancel",close),apply);
    dialog.replaceChildren(bar,form,foot);dialog.showModal();dialog.scrollTop=0;
  }

  function persist(m:UnitMission,unit:CampaignUnit) {
    if(enemyShip(unit))return linkRoster(m,unit);
    const snapshot=revision,form=el("div","ship-form ship-persist"),bar=el("div","bar"),foot=el("footer");
    const close=()=>dialog.close(),apply=button("Make persistent",save,"","primary");
    bar.append(el("h2","","Make "+unit.name+" persistent"),button("Close",close,"close"));
    const flags=[...new Set(unit.links.filter(l=>l.loss).map(l=>l.name))];
    const mode=el("select"),flag=el("input"),field=label("New loss variable",flag);
    const used=new Set([...uses.keys()].map(n=>n.toLowerCase()));
    const identity=air?unit.name+"_"+m.id+"_"+unit.section:unit.name;
    const base=identity.replace(/[^\p{L}\p{N}]+/gu,"_").replace(/^_+|_+$/g,"")||unit.section;
    flag.value=base+"_Lost";
    for(let i=2;used.has(flag.value.toLowerCase());i++)flag.value=base+"_"+i+"_Lost";
    options(mode,[...flags.map(n=>[n,"Reuse "+n] as [string,string]),["","Create a new variable"]]);
    if(flags.length) {
      bar.querySelector("h2").textContent="Manage persistence for "+unit.name;
      apply.textContent="Apply changes";form.append(label("Loss variable",mode));
    }
    form.append(field,el("div","ship-muted","From "+name(m.id)+", destruction sets the variable to True. Later appearances require False and record losses too."));
    if(air)form.append(el("p","ship-muted","Choose the matching placement in each later mission. The campaign tracks airbase stock separately."));
    const title=el("div","ship-summary"),count=el("strong"),all=button("Show all missions",()=>{
      showAll=!showAll;refresh();
    },"","ship-link");
    title.append(count,all);
    const list=el("div","ship-matches"),pin=el("input"),pinRow=el("label","check");
    pin.type="checkbox";pin.checked=true;
    pinRow.append(pin,"Pin dynamic slots to their authored "+choice+"s");
    const help=el("div","ship-muted");
    form.append(title,list,pinRow,help,error);
    error.textContent="";foot.append(button("Cancel",close),apply);
    dialog.replaceChildren(bar,form,foot);
    const same=(s:CampaignUnit)=>!s.managed&&keyFor(s)===keyFor(unit);
    const unique=!air&&!unit.dynamic&&unit.hull.id.includes(",")&&units(m).filter(same).length===1;
    const seen=new Set([m.file]);
    const rows=fleet.missions.filter(n=>n.id>m.id).flatMap(n=>{
      if(seen.has(n.file))return [];
      seen.add(n.file);
      const choices=units(n).filter(s=>!s.managed&&!enemyShip(s)&&s.kind===unit.kind);
      if(!choices.length)return [];
      const matches=choices.filter(same),match=matches.length===1?matches[0]:undefined;
      const auto=unique&&match&&!match.dynamic&&!match.spawnConflict&&!n.partial&&
        !match.links.some(l=>l.loss&&l.name!==mode.value);
      const row=el("label","ship-match"),caption=el("span","",name(n.id)),select=el("select");
      const blocked=n.partial?"INI directives · edit in source":match?.spawnConflict?"OR rule · review in source":
        matches.length>1?matches.length+" possible matches · choose one":match?"Possible match · confirm "+noun:"Skip mission";
      select.add(new Option(blocked,""));
      for(const s of [...matches,...choices.filter(s=>!same(s))]) {
        const suffix=s.spawnConflict?" · OR rule":s.dynamic?" · Dynamic":"";
        const option=new Option([s.name,s.section,s.flight?.loadout,s.flight?.base].filter(Boolean).join(" · ")+suffix,s.section);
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
      pinRow.hidden=!unit.dynamic&&!selected.some(r=>units(r.n).some(s=>s.section===r.select.value&&s.dynamic));
      help.textContent=(!pinRow.hidden?(pin.checked?"Selected dynamic slots will become fixed units. ":"The variable will track each slot even if the unit changes. "):"")+
        (selected.length?"Existing orders, positions and spawn conditions are preserved.":
          "Only the starting mission will be tracked. Use "+importLabel+" to add a later appearance.");
      error.textContent="";
    }
    function save() {
      const loss=mode.value||flag.value.trim();
      if(!loss){error.textContent="Enter a loss variable.";return;}
      if(!mode.value&&used.has(loss.toLowerCase())){error.textContent="This variable already exists. Choose a new name.";return;}
      const later=chosen().map(r=>({id:r.n.id,section:r.select.value}));
      apply.disabled=true;error.textContent="";
      actions.edit({mode:"persist",from:m.id,section:unit.section,loss,createLoss:!mode.value,pin:pin.checked,later},snapshot,tab);
    }
    mode.onchange=pin.onchange=refresh;
    refresh();dialog.showModal();dialog.scrollTop=0;
  }

  function edit(importing:boolean,pickSource=false) {
    const snapshot=revision,from=el("select"),placementSelect=el("select"),to=el("select"),side=el("select");
    const lat=el("input"),lon=el("input"),mode=el("select"),roster=el("select"),pool=el("select"),fixed=el("select");
    const loss=el("select"),flag=el("input"),choices=el("div","ship-choices"),help=el("p","ship-muted");
    const form=el("div","ship-form"),bar=el("div","bar"),foot=el("footer");
    const record=el("input"),track=el("label","check");
    record.type="checkbox";record.checked=true;track.append(record,"Record losses in the destination mission too");
    let unit:CampaignUnit;
    const close=()=>dialog.close();
    const submit=button(importing?importLabel:"Apply",save,"","primary");
    const latRow=label("Latitude",lat),lonRow=label("Longitude",lon),coords=el("div","ship-coords");
    coords.append(latRow,lonRow);
    const altitude=el("input"),loadout=el("select"),loadoutRow=label("Loadout",loadout);
    for(const node of [lat,lon,altitude]){node.type="number";node.step="any";}
    altitude.min="0";
    bar.append(el("h2","",importing?importLabel+" from a previous mission":"Edit "+noun+" assignment"),button("Close",close,"close"));
    const modeRow=label("Assignment",mode),rosterRow=label("Roster",roster),poolRow=label("Pool",pool);
    modeRow.classList.add("ship-mode");
    const fixedRow=label(air?"Aircraft and squadron":ground?"Unit and variant":"Hull and variant",fixed),flagRow=label("New loss variable",flag);
    fixedRow.classList.add("ship-fixed");
    const available=fleet.missions.filter(m=>!m.partial);
    const opts=(ms:UnitMission[])=>ms.map(m=>[String(m.id),name(m.id)] as [string,string]);
    const preferred=pickSource&&mission(Number(scope.value));
    const candidates=(m:UnitMission)=>units(m).filter(s=>!s.managed&&(!importing||destinations(m,s).some(t=>!preferred||preferred===t)));
    const origins=available.filter(m=>candidates(m).length);
    const initial=preferred?origins.at(-1)?.id:selected?.id;
    options(from,opts(origins),String(initial));
    if(importing)form.append(label("From mission",from),label(air?"Aircraft or slot":ground?"Ground unit":"Ship or slot",placementSelect),label("Destination mission",to),label("Side",side),coords);
    else form.append(el("strong","",name(selected.id)+" · "+units(mission(selected.id)).find(s=>s.section===selected.section).name));
    if(ground)modeRow.hidden=true;
    if(air&&importing)form.append(label("Altitude (ft)",altitude));
    form.append(modeRow,rosterRow,fixedRow,poolRow,choices);
    if(air)form.append(loadoutRow);
    if(importing)form.append(label("Spawn condition",loss),flagRow,track);
    error.textContent="";form.append(help,error);foot.append(button("Cancel",close),submit);
    dialog.replaceChildren(bar,form,foot);

    function groups() {
      return slotPools(fleet,unit,roster.value);
    }
    function updateChoices() {
      const custom=mode.value==="custom",dynamic=mode.value==="pool"||custom;
      rosterRow.hidden=!dynamic&&(roster.options.length<2||mode.value==="keep");fixedRow.hidden=mode.value!=="fixed";
      poolRow.hidden=!dynamic;choices.hidden=!custom;
      if(air) {
        loadoutRow.hidden=mode.value!=="fixed";
        const names=flightLoadouts(fleet,unit,fixed.value);
        options(loadout,[["","Use aircraft default"],...names.map(v=>[v,v] as [string,string])],unit.flight.loadout);
      }
      const group=groups()[Number(pool.value)],hulls=group?.hulls??groups().flatMap(g=>g.hulls);
      choices.replaceChildren();
      const seen=new Set<string>();
      if(custom)for(const h of hulls) {
        if(seen.has(h.id))continue;
        seen.add(h.id);
        const check=el("input");check.type="checkbox";check.value=h.id;
        check.checked=unit.dynamic?unit.allowed.includes(h.id)||unit.allowed.includes(h.id.split(",")[0]):h.id===unit.hull.id;
        const row=el("label","check");row.title=h.id;row.append(check,h.label,el("small","",h.id+(h.count?" · ×"+h.count:"")));choices.append(row);
      }
      const groupMode=mode.value==="pool";
      help.textContent=(mode.value==="keep"?"Keeps the original slot and its filters. Some roster details are unavailable. ":
        groupMode?"Copies the pool’s current "+hulls.length+" "+choice+"s into the slot. ":
        custom?"The game picks from the checked "+choice+"s. ":fixed.value!==unit.hull.id?"Switching units resets the display name. ":"The mission uses a fixed "+choice+". ")+
        (dynamic?"The slot can draw a different unit in each mission. ":"")+
        (importing?"Orders, base assignments, waypoints and formations stay in the source mission.":"");
    }
    function updatePools() {
      const gs=groups(),available=fixedChoices(fleet,unit,roster.value);
      options(fixed,Array.from(available.values(),h=>[h.id,(h.id===unit.hull.id?unit.name:h.label)+" · "+h.id]),unit.hull.id);
      const poolOptions=gs.map((g,i)=>[String(i),groupName(g)+" ("+g.hulls.length+")"] as [string,string]);
      if(mode.value==="custom")poolOptions.unshift(["-1","All pools"]);
      const match=gs.findIndex(g=>g.hulls.length===unit.allowed.length&&g.hulls.every(h=>unit.allowed.includes(h.id)));
      const fallback=gs.findIndex(g=>g.hulls.some(h=>h.id===unit.hull.id));
      options(pool,poolOptions,String(match<0&&(!unit.dynamic||mode.value==="pool")?fallback:match));
      updateChoices();
    }
    function destination() {
      const dest=mission(Number(to.value));
      if(!dest)return;
      options(side,importSides(dest,unit).map(s=>[s,s]),unit.side);
      const pos=dest.center??unit.position;
      lat.value=pos?String(pos.lat):"";lon.value=pos?String(pos.lon):"";
    }
    function selectUnit() {
      const m=mission(Number(from.value));unit=units(m).find(s=>s.section===placementSelect.value);
      if(air)altitude.value=unit.position?.height||"1000";
      options(to,opts(destinations(m,unit)),String(preferred?preferred.id:to.value));
      const pools=fleet.pools.filter(p=>p.kind===unit.kind);
      const rosters=[...new Set(pools.map(p=>p.roster))];
      options(roster,rosters.map(r=>[r,r]),rosters.find(r=>r.toLowerCase()===unit.roster.toLowerCase()));
      const exact=groups().some(g=>g.hulls.length===unit.allowed.length&&g.hulls.every(h=>unit.allowed.includes(h.id)));
      const modes:[string,string][]=[["fixed","Fixed "+noun]];
      if(pools.length)modes.push(["pool","Dynamic slot · whole pool"],["custom","Dynamic slot · choose "+choice+"s"]);
      const canMatch=!unit.formation&&roster.value.toLowerCase()===unit.roster.toLowerCase()&&unit.allowed.length&&
        unit.allowed.every(id=>groups().some(g=>g.hulls.some(h=>h.id===id)));
      if(unit.dynamic&&!canMatch)modes.push(["keep","Keep current dynamic slot"]);
      options(mode,modes,unit.dynamic?(canMatch?exact?"pool":"custom":"keep"):"fixed");
      const flags=[...new Set(unit.links.filter(l=>l.loss).map(l=>l.name))];
      const lossOptions:[string,string][]=flags.map(n=>[n,"Only if "+n+" is false"]);
      lossOptions.push(["",unit.theater?.persistent?"Campaign roster handles losses":"Always spawn"]);
      if(!enemyShip(unit))lossOptions.push(["+","Create loss trigger in source mission"]);
      options(loss,lossOptions);flagRow.hidden=true;track.hidden=!loss.value;
      flag.value="M"+m.id+"_"+unit.section+"_Lost";
      destination();updatePools();
    }
    function changeOrigin() {
      const m=mission(Number(from.value));
      options(placementSelect,candidates(m).map(s=>[s.section,s.name+" · "+s.section]),m.id===selected?.id?selected.section:undefined);
      selectUnit();
    }
    function save() {
      const change:UnitChange={from:Number(from.value),section:unit.section,mode:mode.value==="keep"?"keep":mode.value==="fixed"?"fixed":"dynamic",roster:roster.value};
      if(importing) {
        if(!lat.value||!lon.value){error.textContent="Enter a latitude and longitude.";return;}
        if(air) {
          if(!altitude.value||!altitude.validity.valid){error.textContent="Enter a valid altitude.";return;}
          change.altitude=altitude.valueAsNumber;
        }
        change.to=Number(to.value);change.side=side.value;change.point={lat:lat.valueAsNumber,lon:lon.valueAsNumber};
        change.createLoss=loss.value==="+";change.loss=change.createLoss?flag.value.trim():loss.value;
        change.recordLoss=!!change.loss&&record.checked;
        if(change.createLoss&&!change.loss){error.textContent="Enter the new variable name.";return;}
      }
      if(change.mode==="fixed") {
        change.hull=fixed.value;
        if(air)change.loadout=loadout.value;
      }
      else if(change.mode==="dynamic") {
        change.allowed=mode.value==="pool"?groups()[Number(pool.value)].hulls.map(h=>h.id):
          Array.from(choices.querySelectorAll<HTMLInputElement>("input:checked"),c=>c.value);
        if(!change.allowed.length){error.textContent="Select at least one eligible "+choice+".";return;}
      }
      submit.disabled=true;error.textContent="";actions.edit(change,snapshot,tab);
    }
    from.onchange=changeOrigin;placementSelect.onchange=selectUnit;to.onchange=destination;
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
      nodes=entries;revision=next;locked=readOnly;fleet=data??{missions:[],pools:[],loadouts:{},taskForceMode:false};
      histories.clear();
      lossNames.clear();
      for(const m of fleet.missions)for(const unit of units(m)) {
        for(const link of unit.links)if(link.loss)lossNames.add(link.name);
        const key=keyFor(unit);
        if(!histories.has(key))histories.set(key,[]);
        histories.get(key).push({m,unit});
      }
      for(const group of histories.values())group.sort((a,b)=>a.m.id-b.m.id||a.unit.line-b.unit.line);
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
