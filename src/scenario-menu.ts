import "./scenario-menu.css";

type Action={title:string;run:()=>void;shortcut?:string;disabled?:boolean};
export function contextMenu() {
  const menu=document.createElement("div");
  menu.className="scenario-menu";
  menu.setAttribute("role","menu");
  menu.hidden=true;
  document.body.append(menu);
  let focus:HTMLElement;
  function close(restore=false) {
    if(!menu.hidden&&restore&&focus?.isConnected)focus.focus({preventScroll:true});
    menu.hidden=true;
    menu.replaceChildren();
  }
  window.addEventListener("blur",()=>close());
  window.addEventListener("resize",()=>close());
  document.addEventListener("pointerdown",e=>{if(!menu.contains(e.target as Node))close();},true);
  menu.onkeydown=e=>{
    const items=Array.from(menu.querySelectorAll<HTMLButtonElement>("button:enabled"));
    const i=items.indexOf(document.activeElement as HTMLButtonElement);
    if(e.key==="Escape"||e.key==="Tab")close(true);
    else if(e.key==="ArrowDown"||e.key==="ArrowUp")items[(i+items.length+(e.key==="ArrowDown"?1:-1))%items.length]?.focus();
    else return;
    e.stopPropagation();e.preventDefault();
  };
  function show(e:MouseEvent,caption:string,actions:Action[]) {
    e.preventDefault();e.stopPropagation();close();
    focus=document.activeElement as HTMLElement;
    const head=document.createElement("div");head.textContent=caption;menu.append(head);
    for(const item of actions) {
      const button=document.createElement("button");button.textContent=item.title;
      button.disabled=!!item.disabled;button.setAttribute("role","menuitem");
      if(item.shortcut) {
        const hint=document.createElement("small");hint.textContent=item.shortcut;button.append(hint);
      }
      button.onclick=()=>{close(true);item.run();};menu.append(button);
    }
    menu.hidden=false;
    menu.style.left=Math.max(4,Math.min(e.clientX,innerWidth-menu.offsetWidth-5))+"px";
    menu.style.top=Math.max(4,Math.min(e.clientY,innerHeight-menu.offsetHeight-5))+"px";
    menu.querySelector<HTMLButtonElement>("button:enabled")?.focus({preventScroll:true});
  }
  return {show,close};
}
