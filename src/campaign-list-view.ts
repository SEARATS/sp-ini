import type {ListCatalog,ListKind} from "./campaign-lists";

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

export function listField(key:string,title:string,kind:ListKind,initial:string|undefined,locked:boolean,
    record:(value:string|null)=>void,catalog:()=>ListCatalog) {
  const allowed=kind==="allowed",reward=kind==="reward",typed=allowed||reward;
  const separator=kind==="comma"||kind==="vessels"?",":"|";
  const root=element("div","","config-list wide"),head=element("div","","list-head"),count=element("span","","var-count");
  const raw=element("textarea"),rows=element("div","","list-rows"),all=element("input");
  const label=element("span",title);
  label.title=key;root.dataset.key=key;root.setAttribute("role","group");root.ariaLabel=title;
  raw.name=key;raw.value=initial??"";raw.rows=4;raw.spellcheck=false;raw.readOnly=locked;raw.hidden=true;
  raw.ariaLabel=title+" raw value";
  const split=()=>raw.value?raw.value.split(separator):[];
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
    all.checked=false;
    items.push("");render();
    rows.lastElementChild?.querySelector<HTMLElement>("select,input")?.focus();
  }
  const plus=button("Add",add),mode=button("Raw",()=>{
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
  head.append(mode,plus);root.append(head,raw,rows);
  raw.oninput=()=>{all.checked=false;items=split();changed();};
  function text(i:number) {
    const input=element("input");
    input.value=items[i];input.ariaLabel=title+" "+(i+1);input.disabled=locked;
    input.oninput=()=>update(i,input.value);
    return input;
  }
  function unitRow(row:HTMLElement,i:number) {
    const [id,...tokens]=items[i].split(",").map(t=>t.trim());
    const u=catalog().byId.get(id.toLowerCase());
    // Nonstandard records remain editable without dropping unknown tokens.
    if(items[i]&&(!id||reward&&(tokens.length<1||tokens.length>2||tokens.length===2&&!/^[1-9]\d*$/.test(tokens[1])))) {
      row.append(text(i));return;
    }
    const model=select("Unit "+(i+1));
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
    if(!id)fill();
    model.onblur=()=>{if(model.value===id)model.replaceChildren(model.options[0]);};
    model.onchange=()=>{
      const next=catalog().byId.get(model.value.toLowerCase());
      if(!next)return;
      const first=next.references.values().next().value?.ref||"Default";
      const parts=[next.id];
      if(reward) {
        parts.push(first);
        if(next.air)parts.push(u?.air&&tokens[1]||"1");
      }
      update(i,parts.join(","));
      render();
    };
    row.append(model);
    if(!id)return;
    const air=reward?tokens.length===2:u?.air??tokens.some(t=>/^squadron/i.test(t));
    const refs=select((air?"Squadron ":"Variant ")+(i+1));
    const reference=(id:string)=>u?.references.get(id.toLowerCase())?.label||id;
    const selected=new Set(tokens.map(v=>v.toLowerCase()));
    if(allowed) {
      const tags=element("div","","list-tags");
      for(const [index,ref] of tokens.entries()) {
        const tag=element("span",reference(ref));
        if(!locked)tag.append(button("Remove "+ref,()=>{
          tokens.splice(index,1);update(i,[id,...tokens].join(","));render();
        },"close"));
        tags.append(tag);
      }
      const noun=air?"squadrons":"variants";
      refs.add(new Option(tokens.length?"Add "+(air?"squadron":"variant")+"…":"All "+noun,""));
      if(tokens.length)refs.add(new Option("All "+noun,"*"));
      refs.onchange=()=>{
        if(!refs.value)return;
        update(i,refs.value==="*"?id:[id,...tokens,refs.value].join(","));
        render();
      };
      if(tokens.length)row.append(tags);
    } else {
      const current=tokens[0]||"Default";
      refs.add(new Option(reference(current),current));
      refs.onchange=()=>{tokens[0]=refs.value;update(i,[id,...tokens].join(","));};
    }
    if(!allowed&&tokens[0]&&tokens[0].toLowerCase()!=="default")refs.add(new Option("Default","Default"));
    const linked=element("optgroup"),other=element("optgroup");
    linked.label="Player roster";other.label="Other references";
    for(const [key,{ref,label}] of u?.references??[]) {
      if(allowed?selected.has(key):key===(tokens[0]||"Default").toLowerCase()||key==="default")continue;
      (u.roster.has(key)?linked:other).append(new Option(label,ref));
    }
    for(const group of [linked,other])if(group.childElementCount)refs.append(group);
    refs.disabled=locked||refs.options.length===1;
    row.append(refs);
    if(reward&&air) {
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
    plus.hidden=locked||!raw.hidden;
    raw.placeholder=unrestricted()?"Entire roster (unset)":"";
    const top=rows.scrollTop;
    rows.replaceChildren();rows.hidden=!raw.hidden;
    if(!raw.hidden)return;
    if(unrestricted()||!items.length) {
      rows.append(element("small",unrestricted()?"No restriction":allowed?"No units allowed":"No entries"));
      return;
    }
    for(let i=0;i<items.length;i++) {
      const row=element("div","","list-row"+(typed?" unit-row":""));
      if(typed)unitRow(row,i);
      else if(kind==="vessels") {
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
    if(!pending)render();
  }
  rows.addEventListener("focusout",e=>{
    if(pending&&!rows.contains(e.relatedTarget as Node))queueMicrotask(refresh);
  });
  return {root,refresh};
}
