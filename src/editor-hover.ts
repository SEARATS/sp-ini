import "./editor-hover.css";
import type {Detail} from "./scenario-details";

export function detailView(detail:Detail,preview?:HTMLElement) {
  const card=document.createElement("div");
  card.className="sp-detail";
  function line(cls:string,text:string) {
    if(!text)return;
    const el=document.createElement("div");el.className=cls;el.textContent=text;card.append(el);
  }
  line("sp-title",detail.title);
  line("sp-sub",detail.subtitle);
  if(preview)card.append(preview);
  line("sp-description",detail.description);
  const fields=document.createElement("dl");
  for(const [key,value] of detail.rows) {
    if(!value)continue;
    const dt=document.createElement("dt"),dd=document.createElement("dd");
    dt.textContent=key;dd.textContent=value;
    fields.append(dt,dd);
  }
  if(fields.childElementCount)card.append(fields);
  line("sp-foot",detail.note);
  return card;
}

// One floating widget per webview. Canvas marks use their own identity so
// moving within a marker doesn't restart the timer or rebuild the contents.
export function editorHover(onHide?:()=>void) {
  const tip=document.createElement("div");
  tip.className="sp-hover";tip.id="sp-hover";tip.role="tooltip";tip.hidden=true;
  document.body.append(tip);
  let owner:HTMLElement,identity:unknown,timer:number,render:()=>HTMLElement,point:{x:number;y:number};
  function hide() {
    clearTimeout(timer);
    if(owner?.getAttribute("aria-describedby")===tip.id)owner.removeAttribute("aria-describedby");
    if(!tip.hidden)onHide?.();
    tip.hidden=true;owner=undefined;identity=undefined;render=undefined;
    tip.replaceChildren();
  }
  function display() {
    if(!owner?.isConnected||!render)return hide();
    tip.replaceChildren(render());tip.hidden=false;
    owner.setAttribute("aria-describedby",tip.id);
    const rect=owner.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight;
    const right=point?.x??rect.right,left=point?.x??rect.left,top=point?.y??rect.top;
    const gap=point?18:9;
    const x=right+gap+w<=innerWidth-6?right+gap:left-gap-w;
    const y=x<6 && top>h+gap?top-h-gap:x<6?(point?.y??rect.bottom)+gap:top-6;
    tip.style.left=Math.max(6,Math.min(innerWidth-w-6,x))+"px";
    tip.style.top=Math.max(6,Math.min(innerHeight-h-6,y))+"px";
  }
  function show(target:HTMLElement,key:unknown,build:()=>HTMLElement,xy?:{x:number;y:number}) {
    point=xy;
    if(owner===target && identity===key)return;
    hide();owner=target;identity=key;render=build;
    timer=window.setTimeout(display,260);
  }
  function bind(target:HTMLElement,build:()=>HTMLElement) {
    target.removeAttribute("title");
    target.addEventListener("pointerenter",e=>{if(!e.buttons && e.pointerType!=="touch")show(target,target,build);});
    target.addEventListener("pointerleave",()=>{if(owner===target)hide();});
    target.addEventListener("focus",()=>{if(target.matches(":focus-visible"))show(target,target,build);});
    target.addEventListener("blur",()=>{if(owner===target)hide();});
  }
  window.addEventListener("blur",hide);
  window.addEventListener("resize",hide);
  document.addEventListener("scroll",()=>{
    // Bringing a focused or hovered card into view can scroll its parent
    // just after pointerenter. Keep the delay running for that same card.
    if(!owner)return;
    if(!point&&owner.matches(":hover,:focus-visible")) {
      if(!tip.hidden)display();
    } else hide();
  },true);
  document.addEventListener("pointerdown",hide,true);
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&owner) {
      if(!tip.hidden)e.stopPropagation();
      hide();
    }
  },true);
  return {bind,hide,show,refresh:()=>{if(!tip.hidden)display();}};
}
