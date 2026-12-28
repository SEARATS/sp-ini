import {conditionList,actionConditions} from "./variable-condition-view";
import {listField} from "./campaign-list-view";
import {listCatalog,listKind,allowedKey,type ListCatalog} from "./campaign-lists";
import {threatLevel} from "./campaign-settings";
import {campaignTextMode} from "./campaign-text-mode";
import {flightList} from "./campaign-flight-view";
import {flightKey,groupChanges,groupSource,configType,missionGroups,type ConfigGroup,type ConfigAction} from "./campaign-config";

const labelFor=(s:string)=>s.replace(/^TaskForceMode(?=.)/,"").replace(/([a-z\d])([A-Z])/g,"$1 $2").replace(/_/g," ");
const hints:Record<string,string>={
  DefaultTaskForceName:"Name of the first task force",
  NewTaskForceNameFormat:"Use {0} for the number, e.g. CTG 317.{0}",
  TaskForceNameOptions:"Separate the available names with |",
  TaskForceDifficultyPresets:"Separate preset IDs with |. Apply to edit each preset.",
  Settings:"Separate player setting IDs with |. Apply to edit their options.",
  MaxUnitYear:"Latest year for purchasing units",MaxLoadoutYear:"Latest year for purchasing loadouts",
  RosterFile:"Player roster, relative to this campaign",TheaterOrbatFile:"Overrides RosterFile when present",
  Taskforce2RosterFile:"OPFOR roster, relative to this campaign",
  CommanderNations:"Separate nations with |. Apply to edit each navy and its ranks.",
  CommanderStartingRankLevel:"Use the numeric level listed in Officer ranks.",
  SameNationUnitDiscount:"Fraction of the unit price, e.g. 0.2 for 20%.",
  AutoRearmOnMissionComplete:"False blocks completion rearming. Leaving this unset allows matching conditions to grant it.",
  CampaignCompletionRepair:"Repair after the mission when the conditions pass. False blocks the repair.",
  CampaignCompletionRestoreAirGroup:"Restore the embarked air group after completion. False blocks the grant.",
  WavesAutoEquipLoadoutAfterMissions:"Change the wave loadout after these mission numbers.",
  TaskForceModeShipPrepReadyAircraft:"Ready across the fleet. Leave both counts blank for no limit.",
  TaskForceModeShipPrepInProgressAircraft:"Setting either count makes the other default to zero.",
  TaskForceModeDefaultDisposition:"Initial positioning of deployed ships",
  TaskForceModeMissionGenerationType:"Authored uses placed units. Generated deploys the fleet. Replaced fills slots.",
  TaskForceModeDeploymentOptions:"Deployment zones override the selected generation type."
};

export function configForm(commit:(action:ConfigAction)=>void) {
  const dialog=document.createElement("dialog");
  dialog.className="campaign-config";
  dialog.innerHTML='<form><div class="bar"><h2></h2><input type="search" aria-label="Filter settings" placeholder="Filter settings"><button type="button" aria-label="Close" class="codicon codicon-close"></button></div>'+
    '<div class="fields"></div><footer><span class="warning" role="status"></span><button type="button">Cancel</button><button class="primary">Apply</button></footer></form>';
  const form=dialog.querySelector("form"),fields=dialog.querySelector<HTMLElement>(".fields"),error=dialog.querySelector<HTMLElement>(".warning");
  const apply=dialog.querySelector<HTMLButtonElement>(".primary");
  const settings=configFields(dialog,fields,dialog.querySelector('input[type="search"]'),dirty=>{
    apply.disabled=!dirty;error.textContent="";
  });
  const mode=campaignTextMode(dialog,fields,error);
  mode.raw.oninput=()=>{apply.disabled=false;error.textContent="";};
  let submitting=false;
  for(const b of dialog.querySelectorAll<HTMLButtonElement>("button[type=button]"))b.onclick=()=>dialog.close();
  function open(group:ConfigGroup,locked:boolean) {
    submitting=false;
    apply.hidden=locked;apply.disabled=true;
    error.textContent="";
    dialog.querySelector("h2").textContent=group.title;
    fields.removeAttribute("inert");settings.load(group,locked);
    mode.open(group.section,locked,()=>groupSource(group,settings.values()),text=>{
      settings.load(group,locked,groupChanges(group,text));
      apply.disabled=!settings.dirty;
    });
    form.onsubmit=e=>{
      e.preventDefault();
      if(locked||apply.disabled||submitting)return;
      try {
        const values=mode.active?groupChanges(group,mode.raw.value):settings.values();
        if(!Object.keys(values).length)return dialog.close();
        submitting=true;apply.disabled=true;
        commit({kind:"configure",section:group.section,values});
      }catch(e){error.textContent=e.message;}
    };
    dialog.showModal();dialog.scrollTop=0;
  }
  function result(message:string) {
    if(!dialog.open)return;
    if(!submitting) {
      error.textContent="The campaign changed. Close and reopen these settings.";
      fields.setAttribute("inert","");mode.lock();
      apply.disabled=true;return;
    }
    submitting=false;
    if(!message)dialog.close();
    else {error.textContent=message;apply.disabled=false;}
  }
  return {dialog,open,result};
}

// Shared by the standalone settings dialog and the mission pane of the entry editor.
export function configFields(dialog:HTMLDialogElement,fields:Element,filter:HTMLInputElement,changed?:(dirty:boolean)=>void) {
  const form=dialog.querySelector("form"),dirty=new Map<string,string|null>();
  let catalog=listCatalog([],[],[]);
  const lists:ReturnType<typeof listField>[]=[];
  function setCatalog(next:ListCatalog) {
    catalog=next;
    if(dialog.open)for(const list of lists)list.refresh();
  }
  filter.oninput=()=>{
    const query=filter.value.trim().toLowerCase().replace(/[\s_]/g,"");
    let group:HTMLElement;
    for(const row of fields.querySelectorAll<HTMLElement>(":scope > *")) {
      if(row.tagName==="H3"){group=row;row.hidden=true;continue;}
      const control=row.querySelector("input,select,textarea");
      const text=[group?.textContent,row.firstChild?.textContent,row.dataset.key,control?.getAttribute("name")].join(" ");
      row.hidden=!text.toLowerCase().replace(/[\s_]/g,"").includes(query);
      if(group&&!row.hidden)group.hidden=false;
    }
    fields.scrollTop=0;dialog.scrollTop=0;
  };
  dialog.onkeydown=e=>{
    if(!dialog.classList.contains("text-mode")&&!filter.closest("[hidden]")&&(e.ctrlKey||e.metaKey)&&e.key==="f"){e.preventDefault();filter.focus();filter.select();}
    if(e.target===filter&&e.key==="Enter")e.preventDefault();
  };
  fields.addEventListener("invalid",()=>{
    if(filter.value){filter.value="";filter.dispatchEvent(new Event("input"));}
  },true);
  function load(group:ConfigGroup,locked:boolean,edits:ConfigAction["values"]={}) {
    const {keys,section}=group,values={...group.values};
    fields.replaceChildren();filter.value="";filter.hidden=keys.length<10;
    dirty.clear();lists.length=0;
    for(const [key,value] of Object.entries(edits)) {
      dirty.set(key,value);
      if(value===null)delete values[key];else values[key]=value;
    }
    function record(key:string,value:string|null) {
      const initial=group.values[key]??(key===allowedKey?null:"");
      if(value===initial)dirty.delete(key);else dirty.set(key,value);
      if(mission&&/rearm/i.test(key))reflectRearm();
      changed?.(!!dirty.size);
    }
    function heading(title:string) {
      const h=document.createElement("h3");h.textContent=title;fields.append(h);
    }
    function flag(key:string,name:string,checked:boolean) {
      const label=document.createElement("label"),input=document.createElement("input");
      input.type="checkbox";input.name=key;input.checked=checked;input.disabled=locked;
      label.className="check";label.title=key;label.append(input,name);fields.append(label);
      input.onchange=()=>record(key,input.checked?"True":"False");
      return input;
    }
    function threat(key:string,name:string) {
      const score=threatLevel(values[key]),active=!!score;
      const input=flag(key,name,active),level=document.createElement("select");
      level.ariaLabel=name+" threat level";level.disabled=locked||!active;
      for(let i=1;i<=5;i++)level.add(new Option(i+" / 5",String(i)));
      level.add(new Option("?  Unknown","?"));
      level.value=score||"3";
      input.onchange=level.onchange=()=>{
        level.disabled=!input.checked;
        record(key,input.checked?"True,"+level.value:"False");
      };
      const row=document.createElement("div");
      row.className="threat";row.append(input.parentElement,level);fields.append(row);
    }
    const mission=/^mission\d+$/i.test(section);
    const generation="TaskForceModeMissionGenerationType",deployment="TaskForceModeDeploymentOptions";
    const valueOf=(key:string)=>dirty.get(key)??values[key]??"";
    const deploymentHint=document.createElement("small");
    function reflectZones() {
      const mode=form.elements.namedItem(generation) as HTMLSelectElement;
      const zones=/^true$/i.test(valueOf(deployment)),stored=valueOf(generation);
      mode.value=zones?"Generated":stored;
      deploymentHint.textContent=zones&&stored!=="Generated"?
        "Deployment zones override "+(stored||"the default mode")+". Choosing another mode disables zones.":hints[deployment];
    }
    const rearmHint=document.createElement("small");
    rearmHint.className="warning";
    function reflectRearm() {
      const explicit=valueOf("TaskForceModeRearm");
      const gated=(base:string)=>valueOf(base+"ByVariableAND")||valueOf(base+"ByVariableOR");
      const off=!gated("TaskForceModeRearm")&&(valueOf("AutoRearmOnMissionComplete")||gated("AutoRearmOnMissionComplete"));
      rearmHint.textContent=explicit?(/^false$/i.test(explicit)?"Preparation rearming is off. These conditions have no effect.":""):
        "Before the mission, rearming defaults to "+(off?"off because a completion rule is set.":"on.");
    }
    function field(key:string) {
      const service=/^(AutoRearmOnMissionComplete|CampaignCompletionRepair|CampaignCompletionRestoreAirGroup)ByVariable(AND|OR)$/.exec(key);
      if(mission&&service) {
        const base=service[1]+"ByVariable";
        if(service[2]==="AND")fields.append(actionConditions(labelFor(service[1]),base,values[key],values[base+"OR"],locked,record));
        return;
      }
      if(mission&&/^(Reward(Points|Cap)ByVariable|TaskForceModeCompletionRestoreHistoricalAirgroupByVariableAND)$/.test(key)) {
        const title=key.startsWith("Reward")?labelFor(key):"Restore historical air group when all match";
        fields.append(conditionList(key,title,values[key],locked,v=>record(key,v)).root);return;
      }
      if(mission&&key==="TaskForceModeRearmByVariableAND") {
        const checks=actionConditions("Rearm","TaskForceModeRearmByVariable",values[key],values.TaskForceModeRearmByVariableOR,locked,record);
        checks.append(rearmHint);fields.append(checks);reflectRearm();return;
      }
      if(mission&&key==="TaskForceModeRearmByVariableOR")return;
      if(key==="VictoryByVariableAND") {
        fields.append(conditionList(key,"Victory when all match",values[key],locked,v=>record(key,v)).root);
        return;
      }
      const current=values[key]??"",label=document.createElement("label");
      const ranks=section==="OfficerRanks";
      const type=key==="CommanderDefaultNation"&&values.CommanderNations?values.CommanderNations.split("|").map(n=>n.trim()):
        /^Ribbon_/i.test(section)||ranks?"text":configType(key,current);
      const kind=type==="text"&&!ranks&&listKind(key,current);
      if(kind) {
        const list=listField(key,labelFor(key),kind,values[key],locked,value=>record(key,value),()=>catalog);
        fields.append(list.root);lists.push(list);return;
      }
      if(type==="threat")return threat(key,({Ship:"Ship",Air:"Air",Sub:"Submarine",Land:"Land"})[key.slice("TaskForceModeThreatProfile".length)]);
      if(mission&&/^(TaskForceMode(Includes(TaskForce|Airwing|Submarine)|RequireEntireTaskForce|EnableTaskForceBuilder))$/.test(key)) {
        const fallback=key.endsWith("TaskForceBuilder")||key.endsWith("IncludesTaskForce");
        flag(key,labelFor(key).replace("Airwing","Air Wing"),current?/^true$/i.test(current):fallback);
        return;
      }
      const control=Array.isArray(type)?document.createElement("select"):ranks||current.length>95||/^(Description|Name_)/.test(key)?document.createElement("textarea"):document.createElement("input");
      label.textContent=labelFor(key);
      label.title="["+section+"] "+key;
      control.name=key;control.disabled=locked;
      if(control instanceof HTMLSelectElement&&Array.isArray(type)) {
        control.add(new Option("Default (unset)",""));
        if(current&&!type.includes(current))control.add(new Option(current,current));
        for(const value of type)control.add(new Option(value==="True"?"On":value==="False"?"Off":value,value));
      } else if(control instanceof HTMLInputElement) {
        control.placeholder="Unset";
        if(type==="integer"||type==="number") {
          control.type="number";control.step=type==="integer"?"1":"any";
          if(type==="integer"||key==="SameNationUnitDiscount")control.min="0";
        }
        if(key==="DefaultTaskForceDifficultyPreset") {
          const list=document.createElement("datalist");list.id="preset-names";
          for(const name of (values.TaskForceDifficultyPresets||"").split("|"))list.append(new Option(name,name));
          control.setAttribute("list",list.id);label.append(list);
        }
      } else if(control instanceof HTMLTextAreaElement) {
        label.className="wide";control.rows=ranks?6:3;
        if(ranks)control.wrap="off";
      }
      control.value=ranks?current.replaceAll("|","\n"):current;
      control.oninput=control.onchange=()=>{
        const value=control.value.trim();
        record(key,ranks?value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).join("|"):value);
        if(mission&&(key===generation||key===deployment)) {
          if(key===generation&&value!=="Generated"&&/^true$/i.test(valueOf(deployment))) {
            (form.elements.namedItem(deployment) as HTMLSelectElement).value="False";
            record(deployment,"False");
          }
          reflectZones();
        }
      };
      label.append(control);
      const help=ranks?"One rank per line. Name, abbreviation, grade, level, insignia path":hints[key];
      if(help) {
        const hint=key===deployment?deploymentHint:document.createElement("small");hint.textContent=help;label.append(hint);
      }
      fields.append(label);
    }
    if(mission) {
      const other=new Set(keys.filter(key=>!flightKey.test(key)));
      for(const [title,options] of Object.entries(missionGroups)) {
        heading(title);
        for(const key of options)if(other.delete(key)) {
          field(key);
          if(key==="TaskForceModeAirTaskingAvailable") {
            fields.append(flightList("Air",values,locked,record),flightList("Helicopter",values,locked,record));
          }
        }
      }
      if(other.size)heading("Additional mission settings");
      other.forEach(field);
      reflectZones();
    } else keys.forEach(field);
  }
  return {load,setCatalog,get dirty(){return dirty.size>0;},values:()=>Object.fromEntries(dirty)};
}
