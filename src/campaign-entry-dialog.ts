import {conditionList} from "./variable-condition-view";
import {listCatalog} from "./campaign-lists";
import type {OobChoice} from "./campaign-oob";
import type {UnitInfo} from "./scenario-details";
import {configFields} from "./campaign-config-view";
import {missionGroups,type ConfigGroup} from "./campaign-config";
import {storyPicker} from "./story-picker";
import {campaignLanguages,campaignOptions} from "./campaign-fields";
import {campaignTextMode} from "./campaign-text-mode";
import {entryDraft,readEntry,type CampaignGraph,type MissionNode,type NewEntry,type UpdateEntry} from "./campaign-graph";

export function entryDialog(post:(message:unknown)=>void) {
  const dialog=document.createElement("dialog");
  dialog.setAttribute("aria-labelledby","new-title");
  // All values from the campaign are assigned as text or input values.
  dialog.innerHTML=`
  <form>
    <div class="bar"><h2 id="new-title">New campaign entry</h2><span id="number"></span>
      <button type="button" aria-label="Cancel" title="Cancel" class="codicon codicon-close cancel"></button></div>
    <div class="story-body"><fieldset class="fields entry-fields">
      <label>Type<select id="type"><option value="Mission">Mission</option>
        <option value="FreeEvent">Story page</option><option value="NewspaperEvent">Newspaper</option></select></label>
      <small id="translation"></small>
      <label>Name<input id="name" required autofocus autocomplete="off"></label>
      <label>Description<textarea id="description" rows="3"></textarea></label>
      <label>Mission intro<textarea id="intro" rows="5"></textarea><small id="intro-key"></small></label>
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
      <label hidden>Artwork folder<input id="localized-assets" spellcheck="false" placeholder="Use page folder">
        <small>Artwork can use a different folder from the page.</small></label>
      <label>Minimum result<select id="result"></select></label>
      <label>Mission note (shown to players)<textarea id="special" rows="2" placeholder="MissionSpecialNote_en"></textarea></label>
      <label>Headline<input id="headline"></label>
      <label>Article<input id="article"></label>
      <fieldset id="prerequisites"><legend>Prerequisites</legend>
        <input type="search" aria-label="Filter prerequisites" placeholder="Filter by name or number">
        <div class="choices"></div>
        <small id="rules"></small>
      </fieldset>
      <details id="unlock-tests"><summary>Unlock conditions</summary>
        <small>Each nonempty group must pass. <span id="unlock-source"></span></small>
        <div id="unlock-groups"></div>
        <small class="warning" id="unlock-warning"></small>
      </details>
      <label class="check"><input type="checkbox" id="initial">Initially unlocked</label>
      <label>Author notes<textarea id="note" rows="3" placeholder="Planning notes, reminders, open questions…"></textarea>
        <small>Saved as comments in campaign.ini. Hidden in game.</small></label>
    </fieldset>
    <div class="campaign-config mission-options" hidden>
      <div class="bar"><h2>Mission settings</h2><input type="search" aria-label="Filter mission settings" placeholder="Filter settings"></div>
      <fieldset class="fields"></fieldset>
    </div>
    <div id="story-preview" hidden>
      <h2>Template preview</h2>
      <div id="sample"></div>
      <small>Vanilla layout<span id="credit"></span></small>
      <small id="art-credit"></small>
    </div></div>
    <footer><div role="alert" class="warning"></div><button type="button" class="secondary cancel">Cancel</button><button class="primary" type="submit">Create entry</button></footer>
  </form>`;
  document.body.append(dialog);
  const get=<T extends HTMLElement>(selector:string)=>dialog.querySelector<T>(selector);
  const input=(key:string)=>get<HTMLInputElement>("#"+key);
  const form=get<HTMLFormElement>("form"),type=get<HTMLSelectElement>("#type"),name=input("name");
  const assets=input("localized-assets"),file=input("file"),headline=input("headline"),article=input("article"),initial=input("initial");
  const result=get<HTMLSelectElement>("#result"),choices=get(".choices"),filter=get<HTMLInputElement>("[type=search]");
  const submit=get<HTMLButtonElement>("[type=submit]"),warning=get("[role=alert]");
  const intro=get<HTMLTextAreaElement>("#intro");
  const note=get<HTMLTextAreaElement>("#note"),special=get<HTMLTextAreaElement>("#special"),description=get<HTMLTextAreaElement>("#description");
  const picker=storyPicker(dialog);
  const details=get<HTMLFieldSetElement>(".entry-fields"),options=get(".mission-options");
  const rules=get<HTMLFieldSetElement>(".mission-options .fields");
  const settings=configFields(dialog,rules,get<HTMLInputElement>(".mission-options input[type=search]"));
  let groups:ConfigGroup[]=[],units:UnitInfo[]=[],roster:OobChoice[]=[];
  function catalog(data:{units?:UnitInfo[];roster?:OobChoice[];groups?:ConfigGroup[]}) {
    if(data.units)units=data.units;
    if(data.roster)roster=data.roster;
    if(data.groups)groups=data.groups;
    if(dialog.open&&type.value==="Mission")settings.setCatalog(listCatalog(groups,units,roster));
  }
  let unlockAll:string,unlockAny:string;
  let current:MissionNode,original:UpdateEntry["changes"],next:number;
  let version:number,folder:string,request=0,manuallySet=false,language:string;
  const parents=()=>Array.from(choices.querySelectorAll<HTMLInputElement>("input:checked"),c=>Number(c.value));
  function sync() {
    request++;
    const news=type.value==="NewspaperEvent",mission=type.value==="Mission";
    dialog.classList.toggle("mission-editor",mission);
    options.hidden=rules.disabled=!mission;
    type.parentElement.hidden=mission&&!!current;
    picker.reset(!current && type.value==="FreeEvent",folder,next);
    get("#path").hidden=news;
    assets.parentElement.hidden=!current || type.value!=="FreeEvent";
    file.required=!news && (!current || !!current.local.file);
    headline.required=news && (!current || !!current.local.headline);
    headline.parentElement.hidden=article.parentElement.hidden=!news;
    intro.parentElement.hidden=special.parentElement.hidden=result.parentElement.hidden=!mission;
    get("#file-label").textContent=mission ? "Mission INI" : "Story page";
    get("#folder").textContent=folder+"/";
    file.placeholder=mission ? "missions/Patrol.ini" : "art/Orders.xml";
    if (current && !current.local.file && current.file) file.placeholder=current.file;
    if (!current && news && !headline.value) headline.value=name.value;
    warning.textContent="";
  }
  get("#template").addEventListener("change",()=>{request++;warning.textContent="";});
  type.onchange=()=>{source=undefined;file.value="";sync();};
  function reflectUnlock() {
    const gated=!!(unlockAll||unlockAny||current?.jsonAll||current?.jsonAny);
    if(!manuallySet)initial.checked=!parents().length&&!gated;
    get("#unlock-warning").textContent=gated&&initial.checked?"Initially unlocked bypasses these conditions.":"";
  }
  initial.onchange=()=>{manuallySet=true;reflectUnlock();};
  choices.onchange=reflectUnlock;
  filter.oninput=()=>{
    const query=filter.value.trim().toLowerCase();
    for (const row of choices.querySelectorAll("label")) row.hidden=!row.textContent.toLowerCase().includes(query);
  };
  get("#browse").onclick=()=>post({type:"browse",entryType:type.value,request:++request});
  dialog.querySelectorAll<HTMLButtonElement>(".cancel").forEach(b=>b.onclick=()=>dialog.close());
  function values() {
    const path=file.value.trim().replaceAll("\\","/");
    return {name:name.value,unlockAll,unlockAny,assets:assets.value,parents:parents(),unlocked:initial.checked,description:description.value.replaceAll("\n","\\n"),
      file:!path || /^campaigns\//i.test(path) ? path : folder+"/"+path,
      headline:headline.value,body:article.value,result:result.value,intro:intro.value.replaceAll("\n","\\n"),note:note.value,specialNote:special.value.replaceAll("\n","\\n")};
  }
  const mode=campaignTextMode(dialog,get(".story-body"),warning);
  let entries:MissionNode[],source:string;
  function update():UpdateEntry {
    const changes=Object.fromEntries(Object.entries(values()).filter(([k,v])=>
      Array.isArray(v)?v.join()!==original.parents.join():v!==original[k]));
    return {kind:"update",language,id:current?.id??next,changes,
      settings:type.value==="Mission"&&settings.dirty?settings.values():undefined};
  }
  function write() {
    const action=update();
    let base=source??current?.source;
    if(!base) {
      const v=values(),mission=type.value==="Mission";
      base=["[Mission"+next+"]","Type="+type.value,"Name_"+language+"=",
        mission?"MissionFile=":type.value==="FreeEvent"?"FilePath_"+language+"=":"NewspaperArticle1Headline_"+language+"=",
        "IsComplete=False"].join("\n");
      action.changes={...v,name:v.name||undefined,file:v.file||undefined,headline:v.headline||undefined};
    }
    return entryDraft(base,action,entries);
  }
  function read(text:string) {
    const base=current?.source??"[Mission"+next+"]\nType="+type.value;
    const {entry,group}=readEntry(text,base,entries,language);
    manuallySet=true;
    populate(entry,group);
    source=text;
    original=values();
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if(submit.disabled||submit.hidden)return;
    try {
      if(mode.active)read(mode.raw.value);
      const action:NewEntry|UpdateEntry=current?update():{kind:"append",language,type:type.value as NewEntry["type"],...values()};
      if(source!==undefined) {
        action.source=mode.active?source:write();
        action.settings=undefined;
      } else if(!current&&type.value==="Mission"&&settings.dirty)action.settings=settings.values();
      if(action.kind==="update"&&!Object.keys(action.changes).length&&!action.settings&&(!action.source||action.source===current.source))
        return dialog.close();
      submit.disabled=true;
      post({type:"edit",version,action,template:picker.choice()});
    }catch(e){warning.textContent=e.message;}
  };
  function populate(entry?:MissionNode,group?:ConfigGroup,parent?:number) {
    const locked=submit.hidden;
    filter.value="";
    const local=entry?.local;
    name.value=local?.name??"";
    description.value=local?.description.replaceAll("\\n","\n")??"";
    description.placeholder=entry?.description.replaceAll("\\n","\n")??"";
    assets.value=local?.assets??"";
    file.value=local?.file??"";
    if(file.value.startsWith(folder+"/"))file.value=file.value.slice(folder.length+1);
    headline.value=local?.headline??"";article.value=local?.body??"";
    headline.placeholder=entry?.headline??"";article.placeholder=entry?.body??"";
    initial.checked=entry?.unlocked??!parent;
    note.value=entry?.note??"";
    special.value=local?.specialNote.replaceAll("\\n","\n")??"";
    special.placeholder=entry?.specialNote.replaceAll("\\n","\n")||"MissionSpecialNote_"+language;
    intro.value=local?.intro.replaceAll("\\n","\n")??"";
    intro.placeholder=entry?.intro.replaceAll("\\n","\n")||"Introduction shown before the mission";
    get("#intro-key").textContent="MissionIntro_"+language+(entry?.intro&&!local.intro?" · Showing "+(campaignLanguages[entry.introLanguage]||entry.introLanguage)+" fallback":"");
    const minimum=entry ? entry.result || "Incomplete" : "CostlyVictory";
    result.replaceChildren();
    for (const item of new Set([...campaignOptions.campaignResult,minimum]))
      result.add(new Option(item==="Incomplete" ? "No minimum" : item,item));
    result.value=minimum;
    choices.replaceChildren();
    const candidates=entries.filter(n=>n.id!==current?.id);
    const conditions=get("#rules");
    unlockAll=entry?.unlockAll??"";unlockAny=entry?.unlockAny??"";
    get<HTMLDetailsElement>("#unlock-tests").open=!!(unlockAll||unlockAny||entry?.jsonAll||entry?.jsonAny);
    get("#unlock-source").textContent=entry?.unlockSource?"Read variables from entry #"+entry.unlockSource+".":"";
    const tests=get("#unlock-groups");
    tests.replaceChildren();
    function groupTests(key:string,title:string,value:string,json:string,save:(value:string)=>void) {
      const list=conditionList(key,title,json||value,locked||!!json,v=>{save(v);reflectUnlock();});
      if(json) {
        const note=document.createElement("small");
        note.textContent="Defined by UnlockConditionsJSON. Edit this group in the source.";
        list.root.append(note);
      }
      tests.append(list.root);
    }
    groupTests("UnlockByVariableAND","Match all",unlockAll,entry?.jsonAll,value=>unlockAll=value);
    groupTests("UnlockByVariableOR","Match any",unlockAny,entry?.jsonAny,value=>unlockAny=value);
    conditions.hidden=!entry?.jsonPrerequisites;
    conditions.textContent=conditions.hidden?"":"Additional JSON prerequisites apply. Edit them in the source.";
    get("#prerequisites").hidden=!candidates.length && conditions.hidden;
    filter.hidden=candidates.length<6;
    for (const n of candidates) {
      const row=document.createElement("label"),check=document.createElement("input");
      row.className="check";check.type="checkbox";check.value=String(n.id);check.checked=entry ? entry.parents.includes(n.id) : n.id===parent;
      row.append(check,"#"+n.id+"  "+n.name);row.title=row.textContent;choices.append(row);
    }
    reflectUnlock();
    if(!entry||entry.type==="Mission") {
      if(!units.length&&!dialog.open)post({type:"oobCatalog"});
      settings.setCatalog(listCatalog(groups,units,roster));
      settings.load(group??{
        title:"Mission settings",section:"Mission"+next,keys:Object.values(missionGroups).flat(),values:{}
      },locked);
    }
  }
  return {
    stationery:picker.stationery,catalog,
    get open(){return dialog.open;},
    show(graph:CampaignGraph,base:string,revision:number,parent?:number,entry?:MissionNode,group?:ConfigGroup,locked=false) {
      current=entry;language=graph.language;entries=graph.entries;next=entries.length+1;source=undefined;
      form.reset();folder=base;version=revision;manuallySet=!!entry;submit.disabled=false;
      details.disabled=submit.hidden=locked;
      get("#new-title").textContent=entry?.type==="Mission"?(locked?"View mission":"Edit mission")+" · "+entry.name:
        entry?(locked?"View campaign entry":"Edit campaign entry"):"New campaign entry";
      get("#translation").textContent=(locked?"Viewing ":"Editing ")+campaignLanguages[language]+" fields (_"+language+")."+(entry?.type==="FreeEvent"
        ? " Preview: "+entry.locale+" · Artwork: "+(entry.assets || "page folder") : "");
      submit.textContent=entry ? "Apply changes" : "Create entry";
      get("#number").textContent="[Mission"+(entry?.id ?? graph.entries.length+1)+"]";
      type.disabled=!!entry;
      type.value=entry?.type ?? "Mission";
      name.required=!entry || !!entry.local.name;
      name.placeholder=entry && !entry.local.name ? entry.name : "";
      populate(entry,group,parent);
      sync();original=values();
      mode.open("Mission"+(entry?.id??next),locked,write,read);
      dialog.showModal();dialog.scrollTop=0;
      details.scrollTop=rules.scrollTop=get(".story-body").scrollTop=0;
      const checked=choices.querySelector<HTMLInputElement>("input:checked");
      choices.scrollTop=checked?checked.getBoundingClientRect().top-choices.getBoundingClientRect().top-choices.clientHeight/2:0;
      if(mode.active)mode.raw.focus();else if(!locked)name.focus();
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
        submit.disabled=true;mode.lock();
        warning.textContent="The campaign changed. Reopen this form to use the current prerequisites.";
      } else if (msg.error) {
        warning.textContent=msg.error;submit.disabled=false;
      }
    }
  };
}
