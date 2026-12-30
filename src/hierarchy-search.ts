import type {EntityScene} from "./entity-model";

type Metadata={mesh?:string;material?:string;system?:string;source?:string;section?:string};

export function hierarchyMetadata(scene?:EntityScene) {
  const index=new Map<string,Metadata>();
  if(!scene)return index;
  for(const entry of [...scene.parts,...(scene.objects??[])]){
    let source=entry.source?.uri?.split("/").pop();
    if(source)try{source=decodeURIComponent(source);}catch{/* Keep an unescaped local name. */}
    const name={source,section:entry.source?.header};
    index.set(entry.id,"group" in entry?{...name,system:entry.system}:{...name,mesh:entry.meshName,material:entry.materialName});
  }
  return index;
}

// Preserve path searches (including spaces). Only known prefixes restrict the search.
export function hierarchyMatch(path:string,data:Metadata,query:string){
  const filter=/^(mesh|material|system|source|section):\s*(.*)$/i.exec(query);
  const term=(filter?filter[2]:query).toLowerCase();
  if(!filter&&path.toLowerCase().includes(term))return "";
  if(!data)return;
  for(const name of Object.keys(data) as (keyof Metadata)[]){
    if(filter&&name!==filter[1].toLowerCase())continue;
    const value=data[name];
    if(value&&value.toLowerCase().includes(term))return name+" · "+value;
  }
}

export function hierarchySearch(search:HTMLInputElement,outline:HTMLElement,choose:(id:string)=>void,refresh:()=>void){
  const row=document.createElement("div"),count=document.createElement("span"),label=document.createElement("label");
  row.className="tree-matches";row.hidden=true;
  count.role="status";
  const only=document.createElement("input");only.type="checkbox";
  label.append(only,"Only matches");
  label.title="Temporarily hide other parts. Clearing search restores the previous view.";
  search.placeholder="Name, mesh, material, system…";
  search.title="Find by name, mesh, material, system, source or section. Use material: to narrow the search. Enter selects the next match.";
  search.parentElement.after(row);
  const expanded=new Map<HTMLDetailsElement,boolean>();
  let ids:string[]=[],current=-1;
  const mask=new Set<string>();
  function step(delta:number){
    if(!ids.length)return;
    current=current<0?(delta<0?ids.length-1:0):(current+delta+ids.length)%ids.length;
    count.textContent=(current+1)+" / "+ids.length;
    choose(ids[current]);
  }
  function arrow(icon:string,hint:string,delta:number){
    const button=document.createElement("button");
    button.type="button";button.title=button.ariaLabel=hint;
    const glyph=document.createElement("i");glyph.className="codicon codicon-chevron-"+icon;
    button.append(glyph);
    button.onclick=()=>step(delta);
    return button;
  }
  const prev=arrow("up","Previous match (Shift+Enter)",-1),next=arrow("down","Next match (Enter)",1);
  row.append(count,prev,next,label);
  let records=hierarchyMetadata();
  function filter(){
    const query=search.value.trim();
    const items=Array.from(outline.querySelectorAll<HTMLLIElement>("li[data-search]"));
    ids=[];current=-1;mask.clear();row.hidden=!query;
    if(!query)only.checked=false;
    for(const item of items.reverse()){
      const branch=item.querySelector<HTMLDetailsElement>(":scope > details");
      const child=branch?.querySelector(":scope > ul > li:not(.filtered-out):not([hidden])");
      const id=item.dataset.entity;
      const match=hierarchyMatch(item.dataset.search,records.get(id),query);
      item.classList.toggle("filtered-out",match===undefined&&!child);
      let reason=item.querySelector<HTMLElement>(":scope > .tree-reason");
      if(match){
        if(!reason){reason=document.createElement("small");reason.className="tree-reason";item.append(reason);}
        reason.textContent=reason.title=match;
      }else reason?.remove();
      if(query&&id){
        if(match!==undefined&&!item.hidden)ids.push(id);
        else mask.add(id);
      }
      if(!branch)continue;
      if(query&&!expanded.has(branch))expanded.set(branch,branch.open);
      branch.open=query&&!!child||(expanded.get(branch)??branch.open);
    }
    ids.reverse();
    if(!query)expanded.clear();
    count.textContent=ids.length+(ids.length===1?" match":" matches");
    only.disabled=prev.disabled=next.disabled=!ids.length;
  }
  only.onchange=refresh;
  search.oninput=()=>{const affected=only.checked;filter();if(affected)refresh();};
  search.onkeydown=event=>{
    if(event.key==="Escape"&&search.value){
      event.preventDefault();event.stopPropagation();search.value="";filter();refresh();
    }else if(event.key==="Enter"&&ids.length){
      event.preventDefault();event.stopPropagation();step(event.shiftKey?-1:1);
    }
  };
  return {
    update(scene:EntityScene,rebuild=false){
      if(rebuild)expanded.clear();
      records=hierarchyMetadata(scene);
      if(search.value)filter();
    },
    get hidden(){return only.checked&&ids.length?mask:undefined;}
  };
}
