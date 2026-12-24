import {campaignOptions} from "./campaign-fields";
import type {CampaignGraph,NewEntry} from "./campaign-graph";

export function entryDialog(post:(message:unknown)=>void) {
  const dialog=document.createElement("dialog");
  dialog.setAttribute("aria-labelledby","new-title");
  // All values from the campaign are assigned as text or input values.
  dialog.innerHTML=`
  <form>
    <div class="bar"><h2 id="new-title">New campaign entry</h2><span id="number"></span>
      <button type="button" aria-label="Cancel" title="Cancel" class="codicon codicon-close cancel"></button></div>
    <div class="fields">
      <label>Type<select id="type"><option value="Mission">Mission</option>
        <option value="FreeEvent">Story page</option><option value="NewspaperEvent">Newspaper</option></select></label>
      <label>Name<input id="name" required autofocus autocomplete="off"></label>
      <div id="path">
        <label for="file" id="file-label"></label>
        <div class="row"><input id="file" required autocomplete="off" spellcheck="false">
          <button id="browse" type="button" class="secondary"><i class="codicon codicon-folder-opened"></i>Browse…</button></div>
        <small>Relative to <span id="folder"></span> or enter a full campaigns/ path.</small>
      </div>
      <label>Minimum result<select id="result"></select></label>
      <label>Headline<input id="headline"></label>
      <label>Article<input id="article"></label>
      <fieldset><legend>Prerequisites</legend>
        <input type="search" aria-label="Filter prerequisites" placeholder="Filter by name or number">
        <div class="choices"></div>
      </fieldset>
      <label class="check"><input type="checkbox" id="initial">Initially unlocked</label>
      <div role="alert" class="warning"></div>
    </div>
    <footer><button type="button" class="secondary cancel">Cancel</button><button class="primary" type="submit">Create entry</button></footer>
  </form>`;
  document.body.append(dialog);
  const get=<T extends HTMLElement>(selector:string)=>dialog.querySelector<T>(selector);
  const input=(key:string)=>get<HTMLInputElement>("#"+key);
  const form=get<HTMLFormElement>("form"),type=get<HTMLSelectElement>("#type"),name=input("name");
  const file=input("file"),headline=input("headline"),article=input("article"),initial=input("initial");
  const result=get<HTMLSelectElement>("#result"),choices=get(".choices"),filter=get<HTMLInputElement>("[type=search]");
  const submit=get<HTMLButtonElement>("[type=submit]"),warning=get("[role=alert]");
  for (const item of campaignOptions.campaignResult) result.add(new Option(item,item));
  let version:number,folder:string,request=0,manuallySet=false;
  const parents=()=>Array.from(choices.querySelectorAll<HTMLInputElement>("input:checked"),c=>Number(c.value));
  function sync() {
    request++;
    const news=type.value==="NewspaperEvent",mission=type.value==="Mission";
    get("#path").hidden=news;
    file.required=!news;
    headline.required=news;
    headline.parentElement.hidden=article.parentElement.hidden=!news;
    result.parentElement.hidden=!mission;
    get("#file-label").textContent=mission ? "Mission INI" : "Story page";
    get("#folder").textContent=folder+"/";
    file.placeholder=mission ? "missions/Patrol.ini" : "art/Orders.xml";
    if (news && !headline.value) headline.value=name.value;
    warning.textContent="";
  }
  type.onchange=()=>{file.value="";sync();};
  initial.onchange=()=>{manuallySet=true;};
  choices.onchange=()=>{if (!manuallySet) initial.checked=!parents().length;};
  filter.oninput=()=>{
    const query=filter.value.trim().toLowerCase();
    for (const row of choices.querySelectorAll("label")) row.hidden=!row.textContent.toLowerCase().includes(query);
  };
  get("#browse").onclick=()=>post({type:"browse",entryType:type.value,request:++request});
  dialog.querySelectorAll<HTMLButtonElement>(".cancel").forEach(b=>b.onclick=()=>dialog.close());
  form.onsubmit=e=>{
    e.preventDefault();
    if (submit.disabled) return;
    const path=file.value.trim().replaceAll("\\","/");
    const action:NewEntry={kind:"append",type:type.value as NewEntry["type"],name:name.value,parents:parents(),
      unlocked:initial.checked,file:!path || /^campaigns\//i.test(path) ? path : folder+"/"+path,
      headline:headline.value,body:article.value,result:result.value};
    submit.disabled=true;
    post({type:"edit",version,action});
  };
  return {
    get open(){return dialog.open;},
    show(graph:CampaignGraph,base:string,revision:number,parent?:number) {
      form.reset();folder=base;version=revision;manuallySet=false;submit.disabled=false;
      initial.checked=!parent;result.value="CostlyVictory";
      get("#number").textContent="[Mission"+(graph.entries.length+1)+"]";
      choices.replaceChildren();
      get("fieldset").hidden=!graph.entries.length;
      filter.hidden=graph.entries.length<6;
      for (const n of graph.entries) {
        const row=document.createElement("label"),check=document.createElement("input");
        row.className="check";check.type="checkbox";check.value=String(n.id);check.checked=n.id===parent;
        row.append(check,"#"+n.id+"  "+n.name);row.title=row.textContent;choices.append(row);
      }
      sync();dialog.showModal();
      choices.scrollTop=0;
      choices.querySelector("input:checked")?.scrollIntoView({block:"nearest"});
      name.focus();
    },
    receive(msg) {
      if (!dialog.open) return;
      if (msg.type==="picked") {
        if (msg.request!==request) return;
        warning.textContent=msg.error;
        if (msg.file) {
          file.value=msg.file.slice(folder.length+1);
          if (!name.value) name.value=msg.file.split("/").pop().replace(/\.[^.]+$/,"");
        }
      } else if (msg.focus) dialog.close();
      else if (msg.version!==version || msg.locked) {
        submit.disabled=true;
        warning.textContent="The campaign changed. Reopen this form to use the current prerequisites.";
      } else if (msg.error) {
        warning.textContent=msg.error;submit.disabled=false;
      }
    }
  };
}
