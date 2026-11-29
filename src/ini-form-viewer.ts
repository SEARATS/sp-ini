import {valueCompletions} from "./ini-form-completion";
import type {ColliderList} from "./ini-form-colliders";
import {collectionEditor} from "./ini-collection-view";
import type {FormAction,FormSection,FormSuggestion,FormProperty} from "./ini-form";

declare function acquireVsCodeApi():{postMessage(message:unknown):void;getState():{line:number;filter:string}|undefined;setState(state:{line:number;filter:string}):void};
const vscode=acquireVsCodeApi(),saved=vscode.getState();
const get=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const dialog=document.querySelector("dialog"),form=document.querySelector("form");
const search=get<HTMLInputElement>("search"),name=get<HTMLInputElement>("name"),value=get<HTMLInputElement>("value");
const apply=get<HTMLButtonElement>("apply"),cancel=get<HTMLButtonElement>("cancel");
const addSection=get<HTMLButtonElement>("add-section");
let sections:FormSection[]=[],selected=saved?.line,version=0,locked=true,editVersion=0,action:FormAction,pending=false;
search.value=saved?.filter ?? "";
let request=0,items:FormSuggestion[]=[];
const suggestions=get("suggestions");
const completion=valueCompletions(msg=>vscode.postMessage(msg));
completion.attach(value,()=>{
  if (!action || !name.value) return;
  if (action.kind==="addProperty") return {sectionLine:action.line,key:name.value};
  if (action.kind==="editProperty") return {sectionLine:sections.find(s=>s.properties.some(p=>p.line===action.line))?.line ?? -1,key:name.value};
  if (action.kind==="addCollider" || action.kind==="defineCollider") return {sectionLine:action.line,key:"Mesh",choices:action.list==="Collider" ? ["Box","Sphere"] : undefined};
});
name.addEventListener("keydown",e=>{
  if (e.key==="Tab" && !e.shiftKey && !suggestions.hidden && name.value && suggestions.querySelector("button")) {
    e.preventDefault();suggestions.querySelector("button").click();
  }
});
function filterSuggestions() {
  const query=name.value.trim().toLowerCase();
  const matches=items.filter(item=>item.name.toLowerCase().includes(query));
  suggestions.replaceChildren(...matches.slice(0,100).map(item=>{
    const button=document.createElement("button");
    button.type="button";button.textContent=item.name;
    button.onclick=()=>{
      name.value=item.name;
      suggestions.hidden=true;
      if (action.kind==="addProperty") {
        value.placeholder=item.example ? "Example: "+item.example : "";
        value.focus();
      } else apply.focus();
    };
    return button;
  }));
  suggestions.hidden=!matches.length;
}
name.oninput=()=>{value.placeholder="";filterSuggestions();};

function begin(next:FormAction,title:string,warning="") {
  if (locked || pending) return;
  if (inFlight || queue.length) {afterWrite=()=>begin(next,title,warning);return;}
  action=next;editVersion=version;
  get("group-field").hidden=next.kind!=="addProperty" || next.line<0;
  get<HTMLInputElement>("group-name").value="";
  const names=sections.find(s=>s.line===next.line)?.properties.flatMap(p=>p.groups ?? []) ?? [];
  get("group-names").replaceChildren(...[...new Set(names)].map(n=>new Option(n,n)));
  get("dialog-title").textContent=title;
  get("confirm").textContent=warning;
  get("confirm").hidden=!warning;
  get("error").hidden=true;
  name.disabled=!("name" in next);value.disabled=!("value" in next);
  get("name-field").hidden=name.disabled;get("value-field").hidden=value.disabled;
  name.value="name" in next ? next.name : "";
  value.value="value" in next ? next.value : "";
  name.readOnly=next.kind==="defineCollider";
  value.placeholder=next.kind==="addCollider" || next.kind==="defineCollider" ? (next.list==="Collider" ? "Box or Sphere" : "Mesh name") : "";items=[];suggestions.hidden=true;
  request++;
  if (next.kind==="addCollider") {items=sections.filter(s=>s.properties.some(p=>/^collider$/i.test(p.name))).map(s=>({name:s.name}));filterSuggestions();}
  if ((next.kind==="addSection" || next.kind==="addProperty") && !next.name) {
    suggestions.hidden=false;suggestions.textContent="Loading suggestions…";
    vscode.postMessage({type:"suggest",request,line:next.kind==="addProperty" ? next.line : undefined});
  }
  apply.textContent=warning ? "Remove" : "Apply";
  dialog.showModal();
  if (warning) cancel.focus();
  else {
    const input=next.kind==="editProperty" || next.kind==="addProperty" && next.name ? value : name;
    input.focus();input.select();
  }
}

function headerMenu(node:HTMLElement,s:FormSection) {
  if (!locked && (s.level===2 || s.level===3))
    node.dataset.vscodeContext=JSON.stringify({spIniFormHeading:s.name,spIniFormLine:s.line});
}
const collapsed=new Set<number>();
function sectionList() {
  const nav=document.querySelector("nav"),filter=search.value.toLowerCase();
  nav.replaceChildren();
  const tree:{level:number;node:HTMLDetailsElement;matches:boolean}[]=[];
  for (const s of sections) {
    if (s.embeddedIn!==undefined) continue;
    if (s.category) {
      while (tree.length && tree.at(-1).level>=s.level) tree.pop();
      const categoryMatches=!!tree.at(-1)?.matches || s.name.toLowerCase().includes(filter);
      const details=document.createElement("details"),summary=document.createElement("summary");
      details.dataset.category=String(s.line);details.open=!!filter || !collapsed.has(s.line);
      summary.textContent=s.name;
      headerMenu(summary,s);
      summary.onclick=()=>jump(s.line);
      details.ontoggle=()=>{if (!filter && details.isConnected) {if (details.open) collapsed.delete(s.line);else collapsed.add(s.line);}};
      details.append(summary);(tree.at(-1)?.node ?? nav).append(details);tree.push({level:s.level,node:details,matches:categoryMatches});
      if (categoryMatches) details.dataset.match="true";
      continue;
    }
    const matching=filter && s.colliderLists?.flatMap(list=>list.rows).filter(row=>row.name.toLowerCase().includes(filter));
    if (filter && !tree.at(-1)?.matches && !s.name.toLowerCase().includes(filter) && !matching?.length) continue;
    const button=document.createElement("button");
    button.textContent=s.name;
    button.title=s.line<0 ? s.name : s.name+" · line "+(s.line+1);
    button.setAttribute("aria-current",String(s.line===selected));
    button.dataset.line=String(s.line);
    button.onclick=()=>jump(s.line);
    (tree.at(-1)?.node ?? nav).append(button);
    if (matching) for (const row of matching) {
      const link=document.createElement("button");link.textContent=row.name;
      link.onclick=()=>{
        jump(s.line);
        const item=blocks.get(s.line)?.querySelector<HTMLDetailsElement>('details[data-entry="'+row.line+'"]');
        if (item) {item.open=true;item.scrollIntoView({block:"nearest"});}
      };
      (tree.at(-1)?.node ?? nav).append(link);
    }
  }
  if (filter) for (const group of [...nav.querySelectorAll("details:not([data-match])")].reverse()) if (group.childElementCount===1) group.remove();
  if (!nav.childElementCount) nav.textContent="No matching sections.";
  vscode.setState({line:selected,filter:search.value});
}

const main=document.querySelector("main"),container=get("sections"),notice=get("notice");
const syncCollections=new Map<number,()=>void>();
const blocks=new Map<number,HTMLElement>(),fields=new Map<number,HTMLInputElement|HTMLSelectElement>();
let model=new Map<number,FormProperty>(),layout="",afterWrite:(()=>void)|undefined;
interface Change {line:number;name:string;value:string;original:string;sectionLine:number}
const queue:Change[]=[];
let inFlight:Change|undefined;

function flush() {
  if (inFlight) return;
  inFlight=queue.shift();
  if (inFlight) {
    const {line,name,value,original,sectionLine}=inFlight;
    vscode.postMessage({type:"apply",inline:true,version,original,sectionLine,action:{kind:"editProperty",line,name,value}});
  } else if (afterWrite) {
    const next=afterWrite;afterWrite=undefined;next();
  }
}

function commit(field:HTMLInputElement|HTMLSelectElement,sectionLine:number,line:number) {
  const original=field.dataset.original;
  if (locked || field.value===original) return;
  queue.push({line,name:model.get(line).name,original,value:field.value,sectionLine});
  field.dataset.original=field.value;
  flush();
}

function button(label:string,run:()=>void,aria=label) {
  const b=document.createElement("button");
  b.type="button";b.textContent=label;b.setAttribute("aria-label",aria);b.title=aria;if (label==="×") b.className="remove";b.disabled=locked;b.onclick=run;
  return b;
}
function selectSection(line:number) {
  if (selected===line) return;
  document.querySelector('nav [aria-current="true"]')?.setAttribute("aria-current","false");
  selected=line;
  document.querySelector('nav [data-line="'+line+'"]')?.setAttribute("aria-current","true");
  vscode.setState({line,filter:search.value});
}
function jump(line:number) {
  const block=blocks.get(line);
  if (!block) return;
  mount(block);
  main.scrollTop+=block.getBoundingClientRect().top-main.getBoundingClientRect().top-12;
  selectSection(line);
}
let scrolling=false;
main.onscroll=()=>{
  if (scrolling) return;
  scrolling=true;
  requestAnimationFrame(()=>{
    scrolling=false;
    const top=main.getBoundingClientRect().top+18;
    let line=sections[0]?.line;
    for (const [id,node] of blocks) {
      if (node.getBoundingClientRect().top>top) break;
      line=id;
    }
    if (line!==undefined) selectSection(line);
  });
};

function valueField(cell:HTMLElement,sectionLine:number,p:FormProperty,plain=false) {
  const wrap=document.createElement("div");wrap.className="field";cell.append(wrap);
  const field=p.options.length ? document.createElement("select") : document.createElement("input");
  if (field instanceof HTMLSelectElement) {
    for (const option of new Set([...(p.options.includes(p.value) ? [] : [p.value]),...p.options])) field.add(new Option(option,option));
  } else if (p.numeric) field.inputMode="decimal";
  field.value=field.dataset.original=p.value;
  field.disabled=locked;field.setAttribute("aria-label",p.name);fields.set(p.line,field);wrap.append(field);
  let timer:ReturnType<typeof setTimeout>;
  const submit=()=>{
    clearTimeout(timer);
    if (field.isConnected) commit(field,sectionLine,p.line);
  };
  if (field instanceof HTMLInputElement) field.oninput=()=>{
    clearTimeout(timer);
    timer=setTimeout(submit,450);
  };
  field.onchange=submit;
  field.onkeydown=e=>{
    if (e.key==="Enter") {e.preventDefault();submit();}
    if (e.key==="Escape") {clearTimeout(timer);field.value=field.dataset.original;}
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==="s") {
      e.preventDefault();commit(field,sectionLine,p.line);
      afterWrite=()=>vscode.postMessage({type:"save"});flush();
    }
  };
  if (field instanceof HTMLInputElement && !p.numeric && !locked)
    completion.attach(field,()=>({sectionLine,key:p.name}));
  if (!plain && field instanceof HTMLInputElement && (p.collection || !p.numeric && !p.options.length)) {
    syncCollections.set(p.line,collectionEditor(field,p,p.collection ?? {separator:p.value.includes("|") ? "|" : ",",columns:1,variable:true},!!p.collection,(input,column,choices)=>completion.attach(input,()=>({sectionLine,key:p.name,column,choices}))));
    if (p.collection) return;
  }
  if (p.unit) {
    const unit=document.createElement("small");unit.className="unit";unit.textContent=p.unit;wrap.append(unit);
  }
  if (p.numeric && !locked) for (const direction of [-1,1]) {
    const step=button(direction<0 ? "−" : "+",()=>{
      const raw=field.value.trim();
      if (!raw || !Number.isFinite(Number(raw))) {field.focus();return;}
      const [mantissa,exp]=raw.toLowerCase().split("e");
      const places=Math.min(12,Math.max(0,(mantissa.split(".")[1]?.length ?? 0)-Number(exp ?? 0)));
      field.value=(Number(raw)+direction*10**-places).toFixed(places);
      commit(field,sectionLine,p.line);
    },(direction<0 ? "Decrease " : "Increase ")+p.name);
    step.className="step";wrap.append(step);
  }
}

const warnings=new Map<number,{message:string;level:string;fix:FormAction}[]>();
function showWarnings(block:HTMLElement) {
  block.querySelector(".warnings")?.remove();
  const header=block.querySelector("header"),items=warnings.get(Number(block.dataset.line));
  if (!header || !items?.length) return;
  const list=document.createElement("ul");list.className="warnings";
  for (const {level,message,fix} of items) {
    const item=document.createElement("li");item.className=level;item.textContent=level[0].toUpperCase()+level.slice(1)+" · "+message;
    if (!locked) {
      const title=fix.kind==="addSection" ? "Add section" : "Add property";
      const open=()=>begin({...fix},title);
      item.append(" ",button(title,open));
      item.oncontextmenu=e=>{e.preventDefault();open();};
    }
    list.append(item);
  }
  header.after(list);
}

function mount(block:HTMLElement) {
  if (block.childElementCount) return;
  const s=sections.find(s=>s.line===Number(block.dataset.line));
  if (!s) return;
  block.style.minHeight="";
  const header=document.createElement("header"),heading=document.createElement("h2"),actions=document.createElement("div");
  actions.className="actions";heading.textContent=s.name;header.append(heading,actions);block.append(header);
  if (s.category) {
    headerMenu(heading,s);
    block.classList.add("category");
    actions.append(button("Rename category",()=>begin({kind:"renameCategory",line:s.line,name:s.name},"Rename category")));
    if (s.level<3) actions.append(button("+ Subcategory",()=>begin({kind:"addSubcategory",line:s.line,name:""},"Add subcategory to "+s.name)));
    actions.append(button("+ Add section",()=>begin({kind:"addSection",line:s.line,name:""},"Add section to "+s.name)));
    return;
  }
  if (s.line>=0) actions.append(button("Start category here",()=>begin({kind:"addCategory",line:s.line,name:""},"Start category at "+s.name)));
  if (s.line>=0) actions.append(button("Rename section",()=>begin({kind:"renameSection",line:s.line,name:s.name},"Rename section")),
    button("×",()=>begin({kind:"removeSection",line:s.line},"Remove section","Remove ["+s.name+"] and its properties?"),"Remove section "+s.name));
  const airGroup=/^airgroup$/i.test(s.name);
  const add=button(airGroup ? "+ Add aircraft" : "+ Add property",()=>begin({kind:"addProperty",line:s.line,name:"",value:airGroup ? "Default,1" : ""},airGroup ? "Add aircraft" : "Add property"));
  add.className="primary";actions.append(add);showWarnings(block);
  const grouped=new Set(s.colliderLists?.flatMap(list=>[list.countLine,...list.rows.map(r=>r.line)]));
  const properties=s.properties.filter(p=>!grouped.has(p.line));
  if (properties.length) propertyTable(block,s,properties);
  else if (!s.colliderLists?.length) block.append("No properties in this section.");
  for (const list of s.colliderLists ?? []) colliderList(block,s,list);
}

const expanded=new Set<string>(),summaries=new Map<number,HTMLElement>();
function colliderList(block:HTMLElement,s:FormSection,list:ColliderList) {
  const mesh=list.kind==="MeshCollider",label=mesh ? "Mesh colliders" : "Shape colliders";
  const header=document.createElement("header"),title=document.createElement("h3");title.textContent=label+" ("+list.rows.length+")";header.append(title);
  const base={line:s.line,list:list.kind};
  if (!locked) header.append(button("+ Add collider",()=>begin({...base,kind:"addCollider",name:"",value:mesh ? "" : "Box"},"Add "+(mesh ? "mesh" : "shape")+" collider")));
  block.append(header);
  for (const [index,row] of list.rows.entries()) {
    const details=document.createElement("details"),summary=document.createElement("summary"),info=document.createElement("small");
    const id=list.kind+"/"+row.name.toLowerCase(),def=sections.find(x=>x.line===row.definition);
    const collider=def?.properties.find(p=>/^collider$/i.test(p.name));
    info.textContent=collider?.value ?? (def ? (mesh ? "Mesh unspecified" : "Box") : "Missing definition");
    if (collider) summaries.set(collider.line,info);
    details.dataset.entry=String(row.line);details.className="collider-row";details.open=expanded.has(id);
    details.ontoggle=()=>{if (details.isConnected) {if (details.open) expanded.add(id);else expanded.delete(id);}};
    summary.append(row.name," ",info);details.append(summary);block.append(details);
    const actions=document.createElement("div");actions.className="actions";details.append(actions);
    if (!locked) {
      for (const direction of [-1,1]) {
        const b=button(direction<0 ? "↑" : "↓",()=>{
          const move=()=>{if (pending) return;pending=true;vscode.postMessage({type:"apply",version,action:{...base,kind:"moveCollider",index,direction}});};
          if (inFlight || queue.length) afterWrite=move;else move();
        },"Move "+row.name+(direction<0 ? " up" : " down"));
        b.disabled=!list.rows[index+direction];actions.append(b);
      }
      actions.append(button("Change reference",()=>begin({kind:"editProperty",line:row.line,name:model.get(row.line).name,value:row.name},"Change collider reference")),
        button("×",()=>begin({...base,kind:"unlinkCollider",index},"Remove collider","Remove "+row.name+" from this list? Its definition will be kept."),"Remove "+row.name+" from "+label));
    }
    if (row.embedded && def) {
      if (!locked) actions.append(button("+ Add property",()=>begin({kind:"addProperty",line:def.line,name:"",value:""},"Add property to "+def.name)));
      propertyTable(details,def,def.properties,list.kind);
    } else if (def) {
      const open=button("Open shared definition",()=>jump(def.line));open.disabled=false;actions.append(open);
    } else if (!locked) actions.append(button("Create definition",()=>begin({...base,kind:"defineCollider",name:row.name,value:mesh ? "" : "Box"},"Define "+row.name)));
  }
}
function propertyTable(block:HTMLElement,s:FormSection,properties:FormProperty[],kind?:ColliderList["kind"]) {
  const table=document.createElement("table"),columns=document.createElement("colgroup");
  table.setAttribute("aria-label",s.name+" properties");
  columns.append(document.createElement("col"),document.createElement("col"),document.createElement("col"));table.append(columns);
  const tbody=table.createTBody();block.append(table);
  for (const p of properties) {
    for (const group of p.groups ?? []) {
      const title=tbody.insertRow().insertCell();title.colSpan=3;title.className="property-group";title.textContent=group;
    }
    const row=tbody.insertRow(),label=row.insertCell();
    if (locked) label.textContent=p.name;
    else {
      const rename=button(p.name,()=>begin({kind:"editProperty",...model.get(p.line)},"Edit property"),"Rename "+p.name);
      rename.className="key";label.append(rename);
    }
    const target=kind && /^collider$/i.test(p.name);
    valueField(row.insertCell(),s.line,target && kind==="Collider" ? {...p,options:["Box","Sphere"]} : p,!!target);
    const controls=row.insertCell();
    if (!locked) controls.append(button("×",()=>begin({kind:"removeProperty",line:p.line},"Remove property","Remove "+p.name+" from "+s.name+"?"),"Remove "+p.name));
  }
}

const observer=new IntersectionObserver(entries=>{
  for (const entry of entries) if (entry.isIntersecting) {mount(entry.target as HTMLElement);observer.unobserve(entry.target);}
},{root:main,rootMargin:"500px"});

function render() {
  document.body.dataset.vscodeContext=JSON.stringify({spIniFormVersion:version});
  model=new Map(sections.flatMap(s=>s.properties.map(p=>[p.line,p] as const)));
  const shape=JSON.stringify([locked,sections.map(s=>[s.line,s.name,s.category,s.level,s.colliderLists,s.embeddedIn,s.properties.map(p=>[p.line,p.name,p.numeric,p.options,p.unit,p.groups,p.collection])])]);
  addSection.disabled=get<HTMLButtonElement>("add-category").disabled=locked;get("access").hidden=!locked;
  if (shape===layout) {
    for (const block of blocks.values()) showWarnings(block);
    for (const [line,field] of fields) {
      if (queue.some(edit=>edit.line===line) || inFlight?.line===line) continue;
      const current=model.get(line).value;
      if (field.value!==field.dataset.original && document.activeElement===field) continue;
      if (field instanceof HTMLSelectElement && ![...field.options].some(option=>option.value===current)) field.add(new Option(current,current));
      field.value=field.dataset.original=current;
      syncCollections.get(line)?.();
      if (summaries.has(line)) summaries.get(line).textContent=current;
    }
    return;
  }
  const anchor=blocks.get(selected)?.getBoundingClientRect().top;
  const active=document.activeElement;
  const focused=[...fields].find(([,field])=>field===active);
  const caret=active instanceof HTMLInputElement ? active.selectionStart : null;
  layout=shape;observer.disconnect();blocks.clear();fields.clear();summaries.clear();syncCollections.clear();container.replaceChildren();
  for (const s of sections) {
    if (s.embeddedIn!==undefined) continue;
    const block=document.createElement("section");block.className="section";block.dataset.line=String(s.line);
    block.style.minHeight=(66+s.properties.length*40)+"px";blocks.set(s.line,block);container.append(block);observer.observe(block);
  }
  if (!blocks.has(selected)) selected=sections[0]?.line;
  sectionList();jump(selected);
  if (anchor!==undefined) main.scrollTop+=blocks.get(selected).getBoundingClientRect().top-anchor;
  if (focused) {
    const [line,old]=focused,entry=model.get(line);
    if (entry?.name!==old.getAttribute("aria-label")) return;
    const section=sections.find(s=>s.properties.includes(entry));
    mount(blocks.get(section.embeddedIn ?? section.line));
    const field=fields.get(line);
    if (!field) return;
    if (old.value!==old.dataset.original) field.value=old.value;
    field.focus({preventScroll:true});
    if (field instanceof HTMLInputElement && caret!==null) field.setSelectionRange(caret,caret);
  }
}
get("add-category").onclick=()=>begin({kind:"addCategory",line:-1,name:""},"Add category");
addSection.onclick=()=>begin({kind:"addSection",line:-1,name:""},"Add section");
search.oninput=sectionList;
cancel.onclick=()=>dialog.close();
dialog.oncancel=e=>{if (pending) e.preventDefault();};
form.onsubmit=e=>{
  e.preventDefault();
  if (pending || locked) return;
  if ("name" in action) action.name=name.value;
  if ("value" in action) action.value=value.value;
  if (action.kind==="addProperty") action.group=get<HTMLInputElement>("group-name").value;
  pending=apply.disabled=cancel.disabled=true;
  vscode.postMessage({type:"apply",action,version:editVersion});
};
window.addEventListener("message",({data})=>{
  if (data.promoteLine!==undefined) {
    if (!locked && !pending && data.version===version) {
      pending=true;
      vscode.postMessage({type:"apply",version,action:{kind:"promoteCategory",line:data.promoteLine,name:data.name}});
    }
    return;
  }
  if (data.completion!==undefined) {completion.receive(data.completion,data.labels);return;}
  if (data.request!==undefined) {
    if (data.request===request && dialog.open) {
      items=data.items;filterSuggestions();
      if (data.unavailable) {suggestions.hidden=false;suggestions.textContent="Suggestions unavailable. Enter a name above.";}
    }
    return;
  }
  if (data.inline) {
    inFlight=undefined;
    if (data.error) {
      queue.length=0;afterWrite=undefined;
      notice.textContent=data.error;notice.hidden=false;
    } else notice.hidden=true;
  }
  if (!data.inline && (data.error || data.applied)) pending=apply.disabled=cancel.disabled=false;
  if (data.error && !data.inline) {
    const message=dialog.open ? get("error") : notice;message.textContent=data.error;message.hidden=false;
    return;
  }
  if (!data.sections || data.version<version) {if (data.inline) flush();return;}
  const previous=sections.find(s=>s.line===selected);
  version=data.version;sections=data.sections;locked=data.locked;
  warnings.clear();
  for (const item of data.warnings) {
    const list=warnings.get(item.line) ?? [];list.push(item);warnings.set(item.line,list);
  }
  if (data.applied && !data.inline) {
    dialog.close();
    if (data.selected!==undefined) {selected=data.selected;search.value="";}
  } else if (dialog.open && !pending && version!==editVersion) {
    get("error").textContent="The document changed. Cancel and reopen this field before applying.";
    get("error").hidden=false;apply.disabled=true;
  }
  if (data.selected===undefined && previous && !sections.some(s=>s.line===selected && s.name===previous.name))
    selected=sections.find(s=>s.name===previous.name)?.line ?? selected;
  render();
  if (data.selected!==undefined) jump(data.selected);
  if (data.inline) flush();
});
dialog.onclose=()=>{apply.disabled=false;};
vscode.postMessage({type:"ready"});
