// One suggestion menu per form, including inputs inside the modal dialog.
export interface ValueContext {sectionLine:number;key:string;choices?:string[];column?:number}
export function valueCompletions(send:(message:unknown)=>void) {
  let sequence=0,active:HTMLInputElement,labels:string[]=[],index=0,timer:ReturnType<typeof setTimeout>;
  let start=0,end=0;
  const menu=document.createElement("div");menu.className="value-menu";menu.id="value-completions";menu.setAttribute("role","listbox");
  function close() {
    clearTimeout(timer);sequence++;menu.remove();labels=[];
    active?.removeAttribute("aria-activedescendant");active?.setAttribute("aria-expanded","false");active=undefined;
  }
  function accept() {
    const field=active;
    field.setRangeText(labels[index],start,end,"end");close();
    field.dispatchEvent(new Event("input"));field.dispatchEvent(new Event("change"));close();
  }
  function highlight() {
    for (const [i,el] of [...menu.children].entries()) el.setAttribute("aria-selected",String(index===i));
    active.setAttribute("aria-activedescendant",menu.children[index].id);
    menu.children[index].scrollIntoView({block:"nearest"});
  }
  function receive(id:number,options:string[]) {
    if (id!==sequence || !active?.isConnected || document.activeElement!==active) return;
    labels=options.filter(s=>s!==active.value.slice(start,end));index=0;
    if (!labels.length) return;
    menu.replaceChildren(...labels.map((s,i)=>{
      const el=document.createElement("div");el.textContent=s;el.id="value-option-"+i;el.setAttribute("role","option");
      el.onmousedown=e=>{e.preventDefault();index=i;accept();};return el;
    }));
    (active.closest("dialog") ?? document.body).append(menu);
    const r=active.getBoundingClientRect();menu.style.left=r.left+"px";menu.style.width=r.width+"px";
    if (innerHeight-r.bottom<150 && r.top>150) {menu.style.top="auto";menu.style.bottom=(innerHeight-r.top)+"px";}
    else {menu.style.top=r.bottom+"px";menu.style.bottom="auto";}
    active.setAttribute("aria-expanded","true");highlight();
  }
  function attach(field:HTMLInputElement,context:()=>ValueContext|undefined) {
    field.setAttribute("role","combobox");field.setAttribute("aria-autocomplete","list");field.setAttribute("aria-expanded","false");field.setAttribute("aria-controls",menu.id);
    function query(immediate:boolean) {
      close();const ctx=context();if (!ctx || field.disabled) return;
      const caret=field.selectionStart ?? field.value.length;
      start=Math.max(field.value.lastIndexOf(",",caret-1),field.value.lastIndexOf("|",caret-1))+1;
      const suffix=field.value.slice(caret).search(/[,|]/);end=suffix<0 ? field.value.length : caret+suffix;
      while (start<caret && /\s/.test(field.value[start])) start++;
      const prefix=field.value.slice(start,caret);active=field;
      if (!immediate && !prefix) return;
      const id=sequence;
      const run=()=>ctx.choices ? receive(id,ctx.choices.filter(s=>s.toLowerCase().startsWith(prefix.toLowerCase()))) :
        send({type:"values",request:id,sectionLine:ctx.sectionLine,key:ctx.key,column:ctx.column,prefix});
      if (immediate || ctx.choices) run();else timer=setTimeout(run,90);
    }
    field.addEventListener("input",()=>query(false));
    field.addEventListener("click",()=>{if (active===field) close();});
    field.addEventListener("blur",()=>{if (active===field) close();});
    field.addEventListener("keydown",e=>{
      if (e.isComposing) return;
      if (e.ctrlKey && e.code==="Space") {e.preventDefault();query(true);return;}
      if (active!==field || !labels.length || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key==="Tab" || e.key==="Enter") accept();
      else if (e.key==="Escape") close();
      else if (["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) {close();return;}
      else if (e.key==="ArrowDown" || e.key==="ArrowUp") {index=(index+labels.length+(e.key==="ArrowDown"?1:-1))%labels.length;highlight();}
      else return;
      e.preventDefault();e.stopImmediatePropagation();
    },true);
  }
  document.addEventListener("scroll",e=>{if (menu.isConnected && !menu.contains(e.target as Node)) close();},true);
  window.addEventListener("resize",close);
  return {attach,receive};
}
