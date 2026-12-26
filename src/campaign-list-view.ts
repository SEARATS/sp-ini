import {referenceName,type ListCatalog,type ListKind,type UnitOption} from "./campaign-lists";

function element<K extends keyof HTMLElementTagNameMap>(tag:K,text="",cls="") {
  const item=document.createElement(tag);item.className=cls;item.textContent=text;return item;
}
function button(label:string,run:()=>void,icon?:string) {
  const b=element("button",icon?"":label,icon?"codicon codicon-"+icon:"");
  b.type="button";b.title=b.ariaLabel=label;b.onclick=run;return b;
}
function select(label:string) {
  const s=element("select");s.ariaLabel=label;return s;
}

// The popover lives above the scrollable list. Build it on demand from the latest index.
function variantPicker(tags:HTMLElement,noun:string,unit:()=>UnitOption,selected:string[],pick:(ref?:string)=>void) {
  const trigger=button("Add "+noun,()=>{},"add"),menu=element("div","","variant-menu");
  trigger.classList.add("variant-add");
  trigger.popoverTargetElement=menu;
  menu.popover="auto";menu.setAttribute("role","group");menu.ariaLabel=trigger.ariaLabel;
  menu.addEventListener("beforetoggle",event=>{
    if((event as ToggleEvent).newState!=="open")return;
    const info=unit(),used=new Set(selected.map(ref=>ref.toLowerCase()));
    const choices=[...info?.references??[]].filter(([key])=>!used.has(key));
    trigger.scrollIntoView({block:"nearest",inline:"nearest"});
    const box=trigger.getBoundingClientRect(),below=innerHeight-box.bottom,above=box.top>below&&below<260;
    menu.style.left=Math.max(6,Math.min(innerWidth-306,box.right-300))+"px";
    menu.style.top=above?"auto":box.bottom+4+"px";
    menu.style.bottom=above?innerHeight-box.top+4+"px":"auto";
    menu.style.maxHeight=Math.min(300,(above?box.top:below)-10)+"px";
    const search=element("input"),body=element("div","","variant-choices");
    search.type="search";search.placeholder=search.ariaLabel="Find "+noun+" by name or number";
    search.hidden=choices.length<7;search.autofocus=!search.hidden;
    function option(label:string,ref?:string) {
      const item=button(label,()=>{menu.hidePopover();pick(ref);});
      item.title=ref||label;
      if(ref)item.dataset.ref=ref;
      return item;
    }
    function filter() {
      const q=search.value.trim().toLowerCase();
      body.replaceChildren();
      if(!q&&selected.length)body.append(option("All "+noun+"s"));
      for(const linked of [true,false]) {
        const matches=choices.filter(([key,v])=>info.roster.has(key)===linked&&
          [key,v.label,referenceName(v.ref)].some(s=>s.toLowerCase().includes(q)));
        if(matches.length)body.append(element("small",linked?"Player roster":"Other references"));
        for(const [,{label,ref}] of matches)body.append(option(label,ref));
      }
      if(!body.childElementCount)body.append(element("small",q?"No matches":"No more "+noun+"s. Use Raw to enter a custom ID."));
    }
    menu.onkeydown=e=>{
      if(e.key==="Enter"&&e.target===search){e.preventDefault();body.querySelector<HTMLButtonElement>("button[data-ref]")?.click();}
      if(e.key==="ArrowDown"||e.key==="ArrowUp") {
        e.preventDefault();
        const options=[...body.querySelectorAll("button")];
        const index=options.indexOf(document.activeElement as HTMLButtonElement);
        options[index+(e.key==="ArrowDown"?1:-1)]?.focus();
      }
    };
    search.oninput=filter;menu.replaceChildren(search,body);filter();
    if(search.hidden)body.querySelector<HTMLButtonElement>("button[data-ref]")?.setAttribute("autofocus","");
  });
  tags.append(trigger,menu);
}

// The campaign evaluator accepts these seven checks. A bare variable means IsTrue.
const checks={
  IsTrue:"Is true",IsFalse:"Is false",BoolEqual:"Boolean equals",NumberEqual:"Number equals",
  NumberGreaterThan:"Greater than",NumberLessThan:"Less than",StringEqual:"Text equals"
};
function conditionRow(row:HTMLElement,item:string,i:number,locked:boolean,update:(value:string)=>void) {
  const parts=item.split(",").map(p=>p.trim()),[key,op="IsTrue",value=""]=parts;
  const check=Object.keys(checks).find(k=>k.toLowerCase()===op.toLowerCase());
  if(!check||parts.length>3||parts.length===3&&check.startsWith("Is"))return false;
  if(item&&(!key||!check.startsWith("Is")&&parts.length<3))return false;
  const name=element("input"),compare=select("Comparison "+(i+1)),arg=element("input");
  for(const input of [name,arg]) {
    input.setAttribute("list","campaign-variable-names");input.spellcheck=false;
    input.pattern="[^,\\|]*";input.title="Use Raw to edit the full condition.";
    input.disabled=locked;
  }
  name.value=key;name.required=true;name.placeholder="Campaign variable";
  name.ariaLabel="Variable "+(i+1);name.pattern="[^,\\|]*[^\\s,\\|][^,\\|]*";
  const variable=select(name.ariaLabel);
  variable.disabled=locked;variable.required=true;
  variable.add(new Option(key||"Select variable…",key));
  // Lookup on opening so a dialog opened before indexing still gets the complete list.
  function fill() {
    const names=document.querySelectorAll<HTMLOptionElement>("#campaign-variable-names option");
    const current=name.value;
    variable.replaceChildren(new Option(current||"Select variable…",current));
    variable.options[0].disabled=!current;
    for(const option of names)if(option.value!==current)variable.add(new Option(option.value,option.value));
    variable.add(new Option("Enter a name…",""));
  }
  variable.onfocus=variable.onpointerdown=fill;
  variable.onchange=()=>{
    if(variable.value){name.value=variable.value;save();}
    else {variable.replaceWith(name);name.focus();name.select();}
  };
  for(const [id,label] of Object.entries(checks))compare.add(new Option(label,id));
  compare.value=check;compare.disabled=locked;
  arg.value=value;arg.ariaLabel="Comparison value "+(i+1);
  function reflect() {
    const type=compare.value;
    compare.title=type;
    arg.hidden=type.startsWith("Is");arg.disabled=locked||arg.hidden;
    arg.required=!arg.hidden&&type!=="StringEqual";
    arg.placeholder=type==="BoolEqual"?"True, False or variable":type==="StringEqual"?"Text or variable":"Number or variable";
  }
  function save() {
    const tokens=[name.value,compare.value];
    if(!arg.hidden)tokens.push(arg.value);
    update(tokens.join(","));
  }
  name.oninput=arg.oninput=save;
  compare.onchange=()=>{reflect();save();};
  reflect();
  row.classList.add("condition-row");
  row.append(variable,compare,arg);
  return true;
}

export function listField(key:string,title:string,kind:ListKind,initial:string|undefined,locked:boolean,
    record:(value:string|null)=>void,catalog?:()=>ListCatalog) {
  const allowed=kind==="allowed",reward=kind==="reward",typed=allowed||reward;
  const separator=kind==="comma"||kind==="vessels"?",":"|";
  const root=element("div","","config-list wide"),head=element("div","","list-head"),count=element("span","","var-count");
  const raw=element("textarea"),rows=element("div","","list-rows"),all=element("input");
  const label=element("span",title);
  label.title=key;root.dataset.key=key;root.setAttribute("role","group");root.ariaLabel=title;
  raw.name=key;raw.value=initial??"";raw.rows=4;raw.spellcheck=false;raw.readOnly=locked;raw.hidden=true;
  raw.ariaLabel=title+" raw value";
  const split=()=>kind==="conditions"?raw.value.split("|").filter(item=>item.trim()):raw.value?raw.value.split(separator):[];
  let items=split();
  const unrestricted=()=>allowed&&all.checked;
  function changed() {
    record(unrestricted()?null:raw.value.trim());
  }
  function sync() {
    raw.value=items.join(separator);changed();
  }
  function update(i:number,value:string) {
    items[i]=value;sync();
  }
  function remove(i:number) {
    items.splice(i,1);sync();render();
  }
  function add() {
    items.push("");render();
    rows.lastElementChild?.querySelector<HTMLElement>("select,input")?.focus();
  }
  const plus=button(kind==="conditions"?"Add condition":"Add",add),mode=button("Raw",()=>{
    raw.hidden=!raw.hidden;
    if(raw.hidden)items=split();
    render();
    if(!raw.hidden)raw.focus();
  });
  mode.title="Switch between rows and the raw INI value";
  plus.ariaLabel="Add to "+title;
  head.append(label,count);
  if(allowed) {
    const entire=element("label","","check");
    all.type="checkbox";all.checked=initial===undefined;all.disabled=locked;
    all.onchange=()=>{changed();render();};
    entire.append(all,"Entire roster");entire.title="Omit this setting to permit the entire roster. An empty list permits no units.";
    head.append(entire);
  }
  head.append(mode);
  if(!typed&&!locked)head.append(plus);
  root.append(head,raw,rows);
  // Keep the unit selector outside the scroll area and the serialized list.
  const picker=typed&&!locked?element("div","","unit-add"):undefined;
  if(picker) {
    picker.append(unitSelect());
    root.append(picker);
  }
  raw.oninput=()=>{all.checked=false;items=split();changed();};
  function text(i:number) {
    const input=element("input");
    input.value=items[i];input.ariaLabel=title+" "+(i+1);input.disabled=locked;
    input.oninput=()=>update(i,input.value);
    return input;
  }
  function unitSelect(i?:number,id="",quantity?:string) {
    const u=catalog().byId.get(id.toLowerCase());
    const model=select(i===undefined?"Add unit to "+title:"Unit "+(i+1));
    model.add(new Option(u?.title||id||"Select unit…",id));
    model.title=u?.title||id;model.disabled=locked;
    // A campaign can have dozens of rows and thousands of unit definitions.
    // Populate the full menu only for the dropdown being opened.
    let filled:ListCatalog;
    function fill() {
      const data=catalog();
      if(filled===data&&model.options.length>1)return;
      filled=data;
      model.replaceChildren(model.options[0]);
      for(const source of ["Player roster","Campaign","Catalog"]) {
        const group=element("optgroup");group.label=source;
        for(const item of data.choices)if(item.source===source&&item.id.toLowerCase()!==id.toLowerCase())group.append(new Option(item.title,item.id));
        if(group.childElementCount)model.append(group);
      }
    }
    model.onfocus=model.onpointerdown=model.onkeydown=fill;
    model.onblur=()=>{if(model.value===id)model.replaceChildren(model.options[0]);};
    model.onchange=()=>{
      const next=catalog().byId.get(model.value.toLowerCase());
      if(!next)return;
      const first=next.references.values().next().value?.ref||"Default";
      const parts=[next.id];
      if(reward) {
        parts.push(first);
        if(next.air)parts.push(u?.air&&quantity||"1");
      }
      if(i===undefined) {
        all.checked=false;
        model.selectedIndex=0;
      }
      update(i??items.length,parts.join(","));
      render();
      if(i===undefined)rows.scrollTop=rows.scrollHeight;
    };
    return model;
  }
  function unitRow(row:HTMLElement,i:number) {
    const [id,...tokens]=items[i].split(",").map(t=>t.trim());
    const u=catalog().byId.get(id.toLowerCase());
    // Nonstandard records remain editable without dropping unknown tokens.
    if(items[i]&&(!id||reward&&(tokens.length<1||tokens.length>2||tokens.length===2&&!/^[1-9]\d*$/.test(tokens[1])))) {
      row.append(text(i));return;
    }
    row.append(unitSelect(i,id,tokens[1]));
    if(!id)return;
    const air=reward?tokens.length===2:u?.air??tokens.some(t=>/^squadron/i.test(t));
    row.dataset.unit=id.toLowerCase();
    const reference=(ref:string)=>u?.references.get(ref.toLowerCase())?.label||referenceName(ref);
    if(allowed) {
      const tags=element("div","","list-tags"),noun=air?"squadron":"variant";
      for(const [index,ref] of tokens.entries()) {
        const tag=element("span",reference(ref));
        tag.title=tag.dataset.ref=ref;
        if(!locked)tag.append(button("Remove "+ref,()=>{
          tokens.splice(index,1);update(i,[id,...tokens].join(","));render();
        },"close"));
        tags.append(tag);
      }
      if(!tokens.length)tags.append(element("small","All "+noun+"s"));
      if(!locked)variantPicker(tags,noun,()=>catalog().byId.get(id.toLowerCase()),tokens,ref=>{
        update(i,ref?[id,...tokens,ref].join(","):id);
        render();
        rows.children[i]?.querySelector<HTMLButtonElement>(".variant-add")?.focus({preventScroll:true});
      });
      row.append(tags);
      return;
    }
    const refs=select((air?"Squadron ":"Variant ")+(i+1)),current=tokens[0]||"Default";
    refs.title=current;
    refs.add(new Option(reference(current),current));
    refs.onchange=()=>{refs.title=tokens[0]=refs.value;update(i,[id,...tokens].join(","));};
    if(current.toLowerCase()!=="default")refs.add(new Option("Default","Default"));
    const linked=element("optgroup"),other=element("optgroup");
    linked.label="Player roster";other.label="Other references";
    for(const [key,{ref,label}] of u?.references??[]) {
      if(key===current.toLowerCase()||key==="default")continue;
      const option=new Option(label,ref);option.title=ref;
      (u.roster.has(key)?linked:other).append(option);
    }
    for(const group of [linked,other])if(group.childElementCount)refs.append(group);
    refs.disabled=locked||refs.options.length===1;
    row.append(refs);
    if(air) {
      const amount=element("input");amount.type="number";amount.min="1";amount.step="1";amount.required=true;
      amount.value=tokens[1];amount.disabled=locked;amount.title=amount.ariaLabel="Aircraft quantity "+(i+1);
      amount.oninput=()=>{tokens[1]=amount.value;update(i,[id,...tokens].join(","));};
      const quantity=element("label","×","reward-count");
      quantity.append(amount);row.append(quantity);
    }
  }
  function render() {
    mode.textContent=raw.hidden?"Raw":"List";
    mode.setAttribute("aria-pressed",String(!raw.hidden));
    count.textContent=raw.hidden&&!unrestricted()?String(items.length):"";
    plus.hidden=!raw.hidden;
    if(picker)picker.hidden=!raw.hidden;
    raw.placeholder=unrestricted()?"Entire roster (unset)":"";
    const top=rows.scrollTop;
    rows.replaceChildren();rows.hidden=!raw.hidden||!items.length&&(kind==="conditions"||reward&&!!picker);
    if(rows.hidden)return;
    if(unrestricted()||!items.length) {
      rows.append(element("small",unrestricted()?"No restriction":allowed?"No units allowed":"No entries"));
      return;
    }
    for(let i=0;i<items.length;i++) {
      const row=element("div","","list-row"+(typed?" unit-row":""));
      if(typed)unitRow(row,i);
      else if(kind==="conditions") {
        if(!conditionRow(row,items[i],i,locked,v=>update(i,v)))row.append(text(i));
      } else if(kind==="vessels") {
        const s=select("Vessel type "+(i+1));s.disabled=locked;
        for(const v of new Set([items[i].trim(),...catalog().types]))s.add(new Option(v||"Select vessel type…",v));
        s.onchange=()=>update(i,s.value);
        row.append(s);
      } else row.append(text(i));
      if(!locked)row.append(button("Remove "+title+" row "+(i+1),()=>remove(i),"trash"));
      rows.append(row);
    }
    rows.scrollTop=top;
  }
  render();
  // Wait until the user leaves this list before replacing an active dropdown or quantity input.
  let pending=false;
  function refresh() {
    if(!raw.hidden||!typed&&kind!=="vessels")return;
    pending=rows.contains(document.activeElement);
    if(!pending)return render();
    for(const tag of rows.querySelectorAll<HTMLElement>(".list-tags>span[data-ref]")) {
      const id=tag.closest<HTMLElement>("[data-unit]").dataset.unit;
      const entry=catalog().byId.get(id)?.references.get(tag.dataset.ref.toLowerCase());
      if(entry&&tag.firstChild?.nodeType===Node.TEXT_NODE)tag.firstChild.textContent=entry.label;
    }
  }
  rows.addEventListener("focusout",e=>{
    if(pending&&!rows.contains(e.relatedTarget as Node))queueMicrotask(refresh);
  });
  return {root,label,raw,refresh};
}
