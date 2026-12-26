import type {CampaignGraph} from "./campaign-graph";
import type {CampaignSwitch,MissionSwitch,SettingsAction} from "./campaign-settings";

function element<K extends keyof HTMLElementTagNameMap>(tag:K,text="",cls="") {
  const item=document.createElement(tag);
  item.textContent=text;item.className=cls;
  return item;
}

export function settingsView(edit:(action:SettingsAction)=>void,guide:()=>void) {
  const root=element("div","","campaign-settings"),panel=element("div"),fields=element("fieldset");
  const heading=element("div","","settings-heading"),help=element("button","Unit persistence guide");
  help.onclick=guide;
  heading.append(element("h2","Campaign settings"),help);
  panel.append(heading,fields);root.append(panel);root.hidden=true;
  let pending="";
  function change(action:SettingsAction) {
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
    const start=element("label","Starting rule","settings-select"),acquisition=element("select");
    acquisition.id="DefaultUnitAcquisitionRule";acquisition.title=acquisition.id;
    for(const r of rules)acquisition.add(new Option(r==="points"?"Points":"Historical reinforcements",r));
    acquisition.value=rule;acquisition.disabled=locked||rules.length===1;
    acquisition.onchange=()=>change({kind:"setting",key:"DefaultUnitAcquisitionRule",value:acquisition.value});
    start.append(acquisition);options.append(start);
    fields.append(options,element("small","Difficulty presets can override air wing and loadout costs. UnitAcquisitionRules controls which starting rules are available."));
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
    const bulk=element("div","","settings-bulk");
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
    for(const name of ["Mission",...keys.map(([,name])=>name)])head.append(element("th",name));
    for(const n of missions) {
      const row=body.insertRow(),title="#"+n.id+" "+n.name;
      const label=row.insertCell();
      label.append(title,element("small",n.force.generation));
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
  return {root,search,update};
}
