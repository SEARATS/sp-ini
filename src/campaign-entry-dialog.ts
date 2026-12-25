import {storyPicker} from "./story-picker";
import {campaignOptions} from "./campaign-fields";
import type {CampaignGraph,MissionNode,NewEntry,UpdateEntry} from "./campaign-graph";

export function entryDialog(post:(message:unknown)=>void) {
  const dialog=document.createElement("dialog");
  dialog.setAttribute("aria-labelledby","new-title");
  // All values from the campaign are assigned as text or input values.
  dialog.innerHTML=`
  <form>
    <div class="bar"><h2 id="new-title">New campaign entry</h2><span id="number"></span>
      <button type="button" aria-label="Cancel" title="Cancel" class="codicon codicon-close cancel"></button></div>
    <div class="story-body"><div class="fields">
      <label>Type<select id="type"><option value="Mission">Mission</option>
        <option value="FreeEvent">Story page</option><option value="NewspaperEvent">Newspaper</option></select></label>
      <small id="translation"></small>
      <label>Name<input id="name" required autofocus autocomplete="off"></label>
      <label>Description<textarea id="description" rows="3"></textarea></label>
      <label hidden>Template<select id="template"><option value="">Link an existing or planned page</option></select></label>
      <label hidden id="reference-field">Vanilla reference<select id="reference"></select></label>
      <label hidden>Image name (optional)<input id="image" placeholder="e.g. harbour" autocomplete="off" spellcheck="false">
        <small>Use a file in the page folder, without its extension. A local image replaces the stock artwork.</small></label>
      <div id="path">
        <label for="file" id="file-label"></label>
        <div class="row"><input id="file" required autocomplete="off" spellcheck="false">
          <button id="browse" type="button" class="secondary"><i class="codicon codicon-folder-opened"></i>Browse…</button></div>
        <small>Relative to <span id="folder"></span> or enter a full campaigns/ path.</small>
      </div>
      <label hidden>English artwork folder<input id="english-assets" spellcheck="false" placeholder="Use page folder">
        <small>AssetsPath_en stays separate from the page path.</small></label>
      <label>Minimum result<select id="result"></select></label>
      <label>Mission note (shown to players)<textarea id="special" rows="2" placeholder="MissionSpecialNote_en"></textarea></label>
      <label>Headline<input id="headline"></label>
      <label>Article<input id="article"></label>
      <fieldset><legend>Prerequisites</legend>
        <input type="search" aria-label="Filter prerequisites" placeholder="Filter by name or number">
        <div class="choices"></div>
        <small id="rules"></small>
      </fieldset>
      <label class="check"><input type="checkbox" id="initial">Initially unlocked</label>
      <label>Author notes<textarea id="note" rows="3" placeholder="Planning notes, reminders, open questions…"></textarea>
        <small>Saved as comments in campaign.ini. Hidden in game.</small></label>
      <div role="alert" class="warning"></div>
    </div>
    <div id="story-preview" hidden>
      <h2>Template preview</h2>
      <div id="sample"></div>
      <small>Vanilla layout<span id="credit"></span></small>
      <small id="art-credit"></small>
    </div></div>
    <footer><button type="button" class="secondary cancel">Cancel</button><button class="primary" type="submit">Create entry</button></footer>
  </form>`;
  document.body.append(dialog);
  const get=<T extends HTMLElement>(selector:string)=>dialog.querySelector<T>(selector);
  const input=(key:string)=>get<HTMLInputElement>("#"+key);
  const form=get<HTMLFormElement>("form"),type=get<HTMLSelectElement>("#type"),name=input("name");
  const assets=input("english-assets"),file=input("file"),headline=input("headline"),article=input("article"),initial=input("initial");
  const result=get<HTMLSelectElement>("#result"),choices=get(".choices"),filter=get<HTMLInputElement>("[type=search]");
  const submit=get<HTMLButtonElement>("[type=submit]"),warning=get("[role=alert]");
  const note=get<HTMLTextAreaElement>("#note"),special=get<HTMLTextAreaElement>("#special"),description=get<HTMLTextAreaElement>("#description");
  const picker=storyPicker(dialog);
  let current:MissionNode,original:UpdateEntry["changes"],next:number;
  let version:number,folder:string,request=0,manuallySet=false;
  const parents=()=>Array.from(choices.querySelectorAll<HTMLInputElement>("input:checked"),c=>Number(c.value));
  function sync() {
    request++;
    const news=type.value==="NewspaperEvent",mission=type.value==="Mission";
    picker.reset(!current && type.value==="FreeEvent",folder,next);
    get("#path").hidden=news;
    assets.parentElement.hidden=!current || type.value!=="FreeEvent";
    file.required=!news && (!current || !!current.englishFile);
    headline.required=news && (!current || !!current.headline);
    headline.parentElement.hidden=article.parentElement.hidden=!news;
    special.parentElement.hidden=result.parentElement.hidden=!mission;
    get("#file-label").textContent=mission ? "Mission INI" : "Story page";
    get("#folder").textContent=folder+"/";
    file.placeholder=mission ? "missions/Patrol.ini" : "art/Orders.xml";
    if (current && !current.englishFile && current.file) file.placeholder=current.file;
    if (!current && news && !headline.value) headline.value=name.value;
    warning.textContent="";
  }
  get("#template").addEventListener("change",()=>{request++;warning.textContent="";});
  type.onchange=()=>{file.value="";sync();};
  initial.onchange=()=>{manuallySet=true;};
  choices.onchange=()=>{if (!manuallySet) initial.checked=!parents().length;};
  filter.oninput=()=>{
    const query=filter.value.trim().toLowerCase();
    for (const row of choices.querySelectorAll("label")) row.hidden=!row.textContent.toLowerCase().includes(query);
  };
  get("#browse").onclick=()=>post({type:"browse",entryType:type.value,request:++request});
  dialog.querySelectorAll<HTMLButtonElement>(".cancel").forEach(b=>b.onclick=()=>dialog.close());
  function values() {
    const path=file.value.trim().replaceAll("\\","/");
    return {name:name.value,englishAssets:assets.value,parents:parents(),unlocked:initial.checked,description:description.value.replaceAll("\n","\\n"),
      file:!path || /^campaigns\//i.test(path) ? path : folder+"/"+path,
      headline:headline.value,body:article.value,result:result.value,note:note.value,specialNote:special.value.replaceAll("\n","\\n")};
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if (submit.disabled) return;
    const fields=values();
    let action:NewEntry|UpdateEntry;
    if (current) {
      const changes=Object.fromEntries(Object.entries(fields).filter(([k,v])=>
        Array.isArray(v) ? v.join()!==original.parents.join() : v!==original[k]));
      if (!Object.keys(changes).length) return dialog.close();
      action={kind:"update",id:current.id,changes};
    } else action={kind:"append",type:type.value as NewEntry["type"],...fields};
    submit.disabled=true;
    post({type:"edit",version,action,template:picker.choice()});
  };
  return {
    stationery:picker.stationery,
    get open(){return dialog.open;},
    show(graph:CampaignGraph,base:string,revision:number,parent?:number,entry?:MissionNode) {
      current=entry;next=graph.entries.length+1;
      form.reset();folder=base;version=revision;manuallySet=!!entry;submit.disabled=false;
      get("#new-title").textContent=entry ? "Edit campaign entry" : "New campaign entry";
      get("#translation").textContent="Editing English fields (_en)."+(entry?.type==="FreeEvent"
        ? " Preview: "+entry.locale+" · Artwork: "+(entry.assets || "page folder") : "");
      submit.textContent=entry ? "Apply changes" : "Create entry";
      get("#number").textContent="[Mission"+(entry?.id ?? graph.entries.length+1)+"]";
      type.disabled=!!entry;
      type.value=entry?.type ?? "Mission";
      name.required=!entry || !!entry.englishName;
      name.placeholder=entry && !entry.englishName ? entry.name : "";
      name.value=entry?.englishName ?? "";
      description.value=entry?.description?.replaceAll("\\n","\n") ?? "";
      assets.value=entry?.englishAssets ?? "";
      file.value=entry?.englishFile ?? "";
      if (file.value.startsWith(folder+"/")) file.value=file.value.slice(folder.length+1);
      headline.value=entry?.headline ?? "";article.value=entry?.body ?? "";
      initial.checked=entry?.unlocked ?? !parent;
      note.value=entry?.note ?? "";special.value=entry?.specialNote.replaceAll("\\n","\n") ?? "";
      const minimum=entry ? entry.result || "Incomplete" : "CostlyVictory";
      result.replaceChildren();
      for (const item of new Set([...campaignOptions.campaignResult,minimum]))
        result.add(new Option(item==="Incomplete" ? "No minimum" : item,item));
      result.value=minimum;
      choices.replaceChildren();
      const options=graph.entries.filter(n=>n.id!==entry?.id);
      const rules=get("#rules");
      rules.hidden=!entry?.conditions.length;
      rules.textContent=rules.hidden ? "" : "Additional conditions in the INI still apply. Edit them in the source.";
      get("fieldset").hidden=!options.length && rules.hidden;
      filter.hidden=options.length<6;
      for (const n of options) {
        const row=document.createElement("label"),check=document.createElement("input");
        row.className="check";check.type="checkbox";check.value=String(n.id);check.checked=entry ? entry.parents.includes(n.id) : n.id===parent;
        row.append(check,"#"+n.id+"  "+n.name);row.title=row.textContent;choices.append(row);
      }
      sync();original=values();dialog.showModal();dialog.scrollTop=0;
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
          if (!current && !name.value) name.value=msg.file.split("/").pop().replace(/\.[^.]+$/,"");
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
