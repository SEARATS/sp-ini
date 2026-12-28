import type {OobChoice} from "./campaign-oob";
import type {UnitInfo} from "./scenario-details";
import {kinds} from "./scenario";
import {el} from "./scenario-toolkit";
import {drawCardPreview} from "./preview-blur";
import type {Chart} from "./scenario-map";
import type {UnitPreviews} from "./scenario-unit-viewer";

export type UnitEntry={kind:string;id:string;title:string;info?:UnitInfo;roster?:OobChoice;reference?:string};
const normalize=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
export const defaultAppearance=(kind:string)=>kind==="Aircraft"||kind==="Helicopter"?"Squadron1":"Variant1";

// Only fetch profiles for rows near the viewport. Keep small rasterized copies,
// never a scene or a full-size PNG per catalog entry.
function thumbnails(list:HTMLElement,previews:UnitPreviews,map:Chart){
  const cache=new Map<string,Promise<HTMLCanvasElement|undefined>>();
  const rows=new WeakMap<Element,UnitEntry>(),waiting=new Set<HTMLCanvasElement>();
  let active=0;
  function fallback(target:HTMLCanvasElement,entry:UnitEntry){
    target.width=192;target.height=100;
    const ctx=target.getContext("2d");
    const icon={Aircraft:"friendly_air",Helicopter:"helo",Submarine:"friendly_sub",LandUnit:"structure"}[entry.kind]||"friendly_surface";
    ctx.save();ctx.translate(96,50);map.icons.draw(ctx,icon,"#c2d5e3",60);ctx.restore();
    if(entry.info?.blur){
      try{
        const hint=document.createElement("canvas");
        drawCardPreview(hint,entry.info.blur);
        ctx.clearRect(0,0,192,100);ctx.drawImage(hint,0,0,192,100);
      }catch{ /* Keep the symbol for incompatible cached previews. */ }
    }
  }
  function paint(target:HTMLCanvasElement,entry:UnitEntry,appearance=entry.roster?.reference||entry.reference||defaultAppearance(entry.kind)){
    const id=entry.info?.name||entry.id,key=id+"|"+appearance;
    if(!cache.has(key)){
      if(cache.size>=64)cache.delete(cache.keys().next().value);
      cache.set(key,previews.thumbnail(id,appearance).then(async payload=>{
        if(!payload)return;
        const image=new Image();
        image.src="data:image/png;base64,"+payload;
        try{await image.decode();}catch{return;}
        const tile=document.createElement("canvas");
        tile.width=192;tile.height=100;
        const scale=Math.min(tile.width/image.width,tile.height/image.height);
        const w=image.width*scale,h=image.height*scale;
        tile.getContext("2d").drawImage(image,(tile.width-w)/2,(tile.height-h)/2,w,h);
        return tile;
      }));
    }
    target.dataset.profile=key;
    return cache.get(key).then(tile=>{
      if(tile&&target.dataset.profile===key){
        const ctx=target.getContext("2d");
        ctx.clearRect(0,0,192,100);ctx.drawImage(tile,0,0);
      }
    });
  }
  function drain(){
    while(active<3&&waiting.size){
      const target=waiting.values().next().value;
      waiting.delete(target);
      if(!target.isConnected)continue;
      observer.unobserve(target);active++;
      void paint(target,rows.get(target)).finally(()=>{active--;drain();});
    }
  }
  const observer=new IntersectionObserver(changes=>{
    for(const change of changes){
      const target=change.target as HTMLCanvasElement;
      if(change.isIntersecting){
        fallback(target,rows.get(target));
        waiting.add(target);
      }else waiting.delete(target);
    }
    drain();
  },{root:list,rootMargin:"80px"});
  return {cursor(target:HTMLCanvasElement,entry:UnitEntry,appearance:string){
    fallback(target,entry);
    return paint(target,entry,appearance);
  },watch(target:HTMLCanvasElement,entry:UnitEntry){
    target.ariaHidden="true";rows.set(target,entry);observer.observe(target);
  },clear(){observer.disconnect();waiting.clear();},invalidate(){cache.clear();}};
}

export function unitList(parent:HTMLElement,search:HTMLInputElement,kind:HTMLSelectElement,
    select:(entry?:UnitEntry)=>void,previews:UnitPreviews,map:Chart) {
  const list=el("div",parent,"","unit-catalog scroll");
  const pictures=thumbnails(list,previews,map);
  list.role="group";list.ariaLabel="Unit type";
  let entries:UnitEntry[]=[],selected:HTMLButtonElement;
  const count=el("small",parent,"","unit-count");
  count.ariaLive="polite";
  function populate(catalog:Map<string,UnitInfo>,roster?:OobChoice[]){
    if(roster){
      entries=roster.map(r=>{
        const info=catalog.get(r.unit.toLowerCase());
        const title=info?.variants?.[r.reference.toLowerCase()]||info?.title||r.unit;
        return {kind:r.kind,id:r.unit,title,info,roster:r};
      });
    }else{
      entries=Array.from(catalog.values()).flatMap(info=>kinds.filter(k=>info.kinds?.includes(k.toLowerCase()))
        .map(kind=>({kind,id:info.name,title:info.title||info.name,info})));
      entries.sort((a,b)=>a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
    }
  }
  function filter(keep?:UnitEntry){
    pictures.clear();
    const q=normalize(search.value.trim());
    const exact:UnitEntry[]=[],partial:UnitEntry[]=[];
    for(const e of entries){
      if(!q){if(e.kind===kind.value)exact.push(e);continue;}
      const terms=[e.title,e.id,e.info?.classification,e.kind,e.roster?.section,e.roster?.reference].filter(Boolean).map(normalize);
      if(terms.includes(q))exact.push(e);
      else if(terms.join(" ").includes(q)){
        partial.push(e);
      }else if(!e.roster&&q.length>=2){
        // A specific hull or squadron can be selected directly from its name.
        for(const [key,title] of Object.entries(e.info?.variants??{})){
          const value=normalize(title);
          if(value.includes(q))(value===q?exact:partial).push({...e,title,reference:key[0].toUpperCase()+key.slice(1)});
        }
      }
    }
    list.replaceChildren();selected=undefined;
    list.hidden=count.hidden=!q&&!kinds.includes(kind.value);
    if(list.hidden)return;
    const matches=exact.concat(partial);
    const noun=q?(matches.length===1?"match":"matches"):(matches.length===1?"unit":"units");
    count.textContent=matches.length+" "+noun;
    if(!matches.length)el("small",list,q?"No matching units":"No units of this type","empty");
    for(const entry of matches){
      const {title,id,info,roster}=entry;
      const b=el("button",list);
      b.type="button";b.value=id;b.ariaPressed="false";b.tabIndex=b.previousElementSibling?-1:0;
      const detail=roster?[id,roster.reference,roster.section].join(" · "):id;
      b.title=title+"\n"+detail;
      pictures.watch(el("canvas",b),entry);
      el("span",b,title);
      el("small",b,info?.classification||entry.kind);
      if(detail!==title)el("small",b,detail,"unit-id");
      if(keep&&keep.id===id&&keep.kind===entry.kind&&keep.roster===roster&&keep.reference===entry.reference){
        selected=b;b.ariaPressed="true";
      }
      b.onclick=()=>{
        if(selected===b)return;
        if(selected)selected.ariaPressed="false";
        selected=b;b.ariaPressed="true";
        kind.value=entry.kind;select(entry);
        b.scrollIntoView({block:"nearest"});
      };
    }
    if(!keep)list.scrollTop=0;
  }
  search.oninput=()=>{filter();if(kinds.includes(kind.value))select();};
  search.onkeydown=e=>{
    const first=list.querySelector("button");
    if(list.hidden||!first)return;
    if(e.key==="Enter")first.click();
    else if(e.key==="ArrowDown")first.focus();
    else return;
    e.preventDefault();
  };
  list.addEventListener("focusin",e=>{
    const old=list.querySelector<HTMLButtonElement>('[tabindex="0"]');
    if(old)old.tabIndex=-1;
    (e.target as HTMLElement).tabIndex=0;
  });
  list.onkeydown=e=>{
    const current=e.target as HTMLElement;
    const next=e.key==="ArrowDown"?current.nextElementSibling:e.key==="ArrowUp"?current.previousElementSibling??search:
      e.key==="Home"?list.firstElementChild:e.key==="End"?list.lastElementChild:undefined;
    if(next instanceof HTMLElement){e.preventDefault();next.focus();}
  };
  return {populate,filter,count,pictures};
}
