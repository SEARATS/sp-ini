import type {CampaignGraph,MissionNode} from "./campaign-graph";
import {campaignOptions} from "./campaign-fields";
import {configForm} from "./campaign-config-view";
import type {ConfigAction,ConfigGroup} from "./campaign-config";
import type {CampaignSwitch,MissionSwitch,SettingsAction} from "./campaign-settings";

function element<K extends keyof HTMLElementTagNameMap>(tag:K,text="",cls="") {
  const item=document.createElement(tag);
  item.textContent=text;item.className=cls;
  return item;
}

export function settingsView(edit:(action:SettingsAction|ConfigAction)=>void,guide:()=>void,battle:()=>void,openEntry:(n:MissionNode)=>void) {
  const form=configForm(edit);
  let groups:ConfigGroup[]=[],chosen="Task forces";
  const mission=(id:number)=>groups.find(g=>g.section.toLowerCase()==="mission"+id);
  const root=element("div","","campaign-settings"),panel=element("div"),fields=element("fieldset");
  const heading=element("div","","settings-heading"),help=element("button","Unit persistence guide");
  help.onclick=guide;
  heading.append(element("h2","Campaign settings"),help);
  panel.append(heading,fields);root.append(panel);root.hidden=true;
  let pending="";
  function change(action:SettingsAction|ConfigAction) {
    pending=(document.activeElement as HTMLElement)?.id;
    fields.disabled=true;
    edit(action);
  }
  const search=element("input");
  search.type="search";search.placeholder="Find a mission";
  search.setAttribute("aria-label",search.placeholder);
  function update(graph:CampaignGraph,locked:boolean) {
    const prior=pending||(document.activeElement as HTMLElement)?.id,scroll=root.scrollTop;
    pending="";
    const {switches,rule,rules,purchaseOverride}=graph.settings;
    const missions=graph.entries.filter(n=>n.force);
    fields.replaceChildren();fields.disabled=false;
    function toggle(name:string,key:string,on:boolean,commit:(value:string)=>void,id=key) {
      const input=element("input");
      input.type="checkbox";input.disabled=locked;input.checked=on;input.id=id;input.title=key;
      input.setAttribute("aria-label",name);
      input.onchange=()=>commit(input.checked?"True":"False");
      return input;
    }
    function option(key:CampaignSwitch,name:string,hint:string) {
      const label=element("label","","settings-option");
      const input=toggle(name,key,switches[key],value=>change({kind:"setting",key,value}));
      const text=element("span",name);
      text.append(element("small",hint));label.append(input,text);
      label.title="[TaskForceMode] "+key;return label;
    }
    const mode=option("Enabled","Task Force Mode","Use the campaign fleet in missions that request it. Turning this off keeps the roster and mission settings intact.");
    mode.classList.add("settings-mode");
    fields.append(mode);
    const options=element("div","","settings-options");
    const purchase=option("PurchaseLoadouts","Purchase loadouts",purchaseOverride?"The PURCHASE_LOADOUTS override controls this setting.":"Charge points for aircraft loadouts.");
    if(purchaseOverride)purchase.querySelector("input").disabled=true;
    options.append(
      option("EnableCommander","Commander","Enable commander progression."),
      option("EnableMultipleTaskForces","Multiple task forces","Allow the player to manage several fleets."),
      option("ShipIncludesAirwing","Include air wing","Include embarked aircraft with a ship."),
      purchase,
      option("EnableStoresEditor","Stores editor","Let the player adjust stores.")
    );
    const allowed=element("label","Available economies","settings-select"),economies=element("select");
    economies.id="UnitAcquisitionRules";economies.title=economies.id;economies.disabled=locked;
    const both=rules.length===2?rules.join("|"):"points|waves";
    for(const [value,title] of [["points","Points only"],["waves","Waves only"],[both,"Points and Waves"]])
      economies.add(new Option(title,value));
    economies.value=rules.join("|");
    economies.onchange=()=>{
      // Change the allowed rules and keep the starting rule valid in one undoable edit.
      const values={UnitAcquisitionRules:economies.value,DefaultUnitAcquisitionRule:economies.value===both?rule:economies.value};
      change({kind:"configure",section:"TaskForceMode",values});
    };
    allowed.append(economies);options.append(allowed);
    const start=element("label","Starting rule","settings-select"),acquisition=element("select");
    acquisition.id="DefaultUnitAcquisitionRule";acquisition.title=acquisition.id;
    for(const r of rules)acquisition.add(new Option(r==="points"?"Points":"Waves",r));
    acquisition.value=rule;acquisition.disabled=locked||rules.length===1;
    acquisition.onchange=()=>change({kind:"setting",key:"DefaultUnitAcquisitionRule",value:acquisition.value});
    start.append(acquisition);options.append(start);
    fields.append(options,element("small","Points lets players buy units. Waves delivers preset groups. Both can grant reinforcements. Difficulty presets can override air wing and loadout costs."));
    const controls=element("div","","settings-bulk"),open=element("button","Edit settings"),list=element("select"),oob=element("button","Open roster");
    list.ariaLabel="Settings group";
    const global=groups.filter(g=>!/^Mission\d+$/i.test(g.section));
    for(const g of global)list.add(new Option(g.title,g.title));
    if(global.some(g=>g.title===chosen))list.value=chosen;
    list.onchange=()=>{chosen=list.value;};
    open.textContent=locked?"View settings":"Edit settings";open.className="primary";
    open.onclick=()=>form.open(global[list.selectedIndex],locked);
    oob.onclick=battle;
    if(global.length)controls.append(list,open);
    controls.append(oob);
    fields.append(element("h3","Campaign rules and files"),controls);
    fields.append(element("h3","Mission access"));
    const hint=!switches.Enabled?"Task Force Mode is off. These choices are stored for when you enable it.":
      rule==="waves"?"Historical reinforcements hide the fleet builder. Builder permissions apply when the player uses points.":
      "Fleet builder lets players adjust their force. Use fleet lets the mission deploy it, even when the builder is hidden.";
    fields.append(element("div",hint,"settings-hint"));
    if(!missions.length) {
      fields.append(element("small","Add a mission in Graph to set fleet access. Story events have no fleet settings."));
      return;
    }

    const keys: [MissionSwitch,string][]=[
      ["TaskForceModeEnableTaskForceBuilder","Fleet builder"],["TaskForceModeIncludesTaskForce","Use fleet"]
    ];
    function generation(mission:number|"all",mode:string) {
      const select=element("select");
      select.id="generation-"+mission;select.disabled=locked;
      select.ariaLabel=mission==="all"?"Generation for all missions":"Generation for mission "+mission;
      select.title="Authored uses placed units. Generated deploys the player force. Replaced fills numbered slots.";
      if(!campaignOptions.campaignGeneration.includes(mode)) {
        const item=new Option(mode||"Mixed",mode);item.disabled=true;select.add(item);
      }
      for(const value of campaignOptions.campaignGeneration)select.add(new Option(value,value));
      select.value=mode;
      select.onchange=()=>change({kind:"setting",key:"TaskForceModeMissionGenerationType",mission,value:select.value});
      return select;
    }
    const bulk=element("div","","settings-bulk"),modes=new Set(missions.map(m=>m.force.zones?"Generated":m.force.generation));
    const all=element("label","Generation","settings-select");
    all.append(generation("all",modes.size===1?[...modes][0]:""));bulk.append(all);
    if(missions.some(n=>n.force.zones))fields.append(element("small","Deployment zones force Generated mode. Choosing Authored or Replaced turns zones off and keeps their definitions."));
    for(const [key,name] of keys) {
      const count=missions.filter(n=>n.force[key]).length,select=element("select");
      const label=element("label",name,"settings-select");
      select.id=key;select.title=key;select.disabled=locked;
      select.setAttribute("aria-label",name+" for all missions");
      if(count&&count<missions.length) {
        const mixed=new Option("Mixed ("+count+" of "+missions.length+" on)","");
        mixed.disabled=true;select.add(mixed);
      }
      select.add(new Option("On for all","True"));select.add(new Option("Off for all","False"));
      select.value=count===0?"False":count===missions.length?"True":"";
      select.onchange=()=>change({kind:"setting",key,mission:"all",value:select.value});
      label.append(select);bulk.append(label);
    }
    fields.append(bulk);
    const group=element("div","","settings-heading"),count=element("h3");
    group.append(count,search);fields.append(group);
    const table=element("table"),head=table.createTHead().insertRow(),body=table.createTBody();
    for(const name of ["Mission","Generation",...keys.map(([,name])=>name)])head.append(element("th",name));
    for(const n of missions) {
      const row=body.insertRow(),title="#"+n.id+" "+n.name;
      const label=row.insertCell();
      if(mission(n.id)) {
        const button=element("button",title);
        button.title=locked?"View mission":"Edit mission";button.onclick=()=>openEntry(n);
        label.append(button);
      } else label.append(title);
      if(n.force.zones)label.append(element("small","Deployment zones"));
      row.insertCell().append(generation(n.id,n.force.zones?"Generated":n.force.generation));
      for(const [key,name] of keys) {
        const input=toggle(name+" for "+title,key,n.force[key],value=>change({kind:"setting",key,mission:n.id,value}),key+"-"+n.id);
        const hit=element("label");hit.append(input);row.insertCell().append(hit);
      }
    }
    const empty=element("small","No matching missions.");
    fields.append(table,empty);
    function filter() {
      const q=search.value.trim().toLowerCase();
      let shown=0;
      for(const row of body.rows) {
        row.hidden=!row.cells[0].textContent.toLowerCase().includes(q);
        if(!row.hidden)shown++;
      }
      count.textContent="Missions ("+shown+")";
      table.hidden=!shown;empty.hidden=shown>0;
    }
    search.id="mission-settings-search";search.oninput=filter;filter();
    if(prior&&fields.contains(document.getElementById(prior)))document.getElementById(prior).focus({preventScroll:true});
    root.scrollTop=scroll;
  }
  function config(data:ConfigGroup[],error:string) {
    groups=data??[];
    form.result(error);
  }
  return {root,search,update,config,mission,dialog:form.dialog};
}
