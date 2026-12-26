import type {CommanderState} from "./commander-editor";
import {configForm} from "./campaign-config-view";
import type {ConfigAction} from "./campaign-config";

export function commanderView(send:(msg:object)=>void) {
  const root=document.createElement("div");
  root.className="campaign-settings commander";
  root.hidden=true;
  root.innerHTML='<div><div class="settings-heading"><h2>Commander</h2><input type="search" aria-label="Find commander settings" placeholder="Find a setting or ribbon"></div>'+
    '<div class="settings-bulk"><strong></strong><button>Source</button><button class="primary">Save</button><button>Refresh</button></div>'+
    '<small></small><button class="primary"></button><p role="status"></p><div class="commander-list"></div></div>';
  const search=root.querySelector("input"),file=root.querySelector("strong"),status=root.querySelector("p");
  const [source,save,refresh,offer]=root.querySelectorAll("button"),info=root.querySelector("small"),list=root.querySelector(".commander-list");
  let state:CommanderState;
  const request=(operation:string,change?:ConfigAction)=>send({operation,change,stamp:state?.stamp});
  const form=configForm(change=>request("edit",change));
  root.append(form.dialog);
  const open=()=>request("read");
  refresh.onclick=open;
  source.onclick=()=>request("source");
  save.onclick=()=>request("save");
  offer.onclick=()=>request(state.offer);
  function render() {
    const query=search.value.trim().toLowerCase();
    list.replaceChildren();
    for(const group of state?.groups??[]) {
      const {title,section,keys,values}=group;
      if(query&&![title,section,...keys,...Object.values(values)].some(s=>s.toLowerCase().includes(query)))continue;
      const row=document.createElement("button"),name=document.createElement("span"),desc=document.createElement("small");
      name.textContent=title;
      desc.textContent=section==="CommanderSettings"?[values.CommanderDefaultNation,
        values.CommanderStartingRankLevel&&"Starting rank "+values.CommanderStartingRankLevel,
        values.SameNationUnitDiscount&&"Same-nation discount "+Number((+values.SameNationUnitDiscount*100).toFixed(2))+"%"].filter(Boolean).join(" · ")||"Set the nations, names and starting rank":
        section==="OfficerRanks"?keys.join(", "):section==="TaskForceRibbons"?(values.RibbonIds?.split("|").filter(Boolean).length||0)+" ribbons":
        section==="MissionRewards"?keys.length+" entries":section;
      row.append(name,desc);row.onclick=()=>form.open(group,state.locked);list.append(row);
    }
    if(query&&!list.childElementCount)list.textContent="No matching settings.";
  }
  search.oninput=render;
  function receive(msg:{state?:CommanderState;error?:string;note?:string}) {
    form.result(msg.error);
    status.className=msg.error?"warning":"";
    status.textContent=msg.error||msg.note||"";
    if(!msg.state)return;
    state=msg.state;
    file.textContent=state.file+(state.dirty?" · Unsaved":"")+(state.locked?" · Read-only":"");
    save.hidden=state.locked||!state.dirty;source.hidden=!!state.missing;
    info.textContent=state.missing?"This campaign points to a missing commander file.":state.inline?
      "The game reads commander settings from campaign.ini when CommanderSettingsFile is unset.":
      "This file supplies the commander settings for the campaign. Enable Commander under Campaign to use progression.";
    offer.hidden=state.locked||!state.offer;
    offer.textContent=(state.offer==="link"?"Link ":"Create ")+(state.missing?state.file:"commander_settings.ini");
    render();
  }
  return {root,open,receive,search};
}
