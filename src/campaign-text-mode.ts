import {textSwitch} from "./section-mode";

// All campaign dialogs in this webview follow the author's last choice.
let preferred=false;
export function campaignTextMode(dialog:HTMLDialogElement,content:HTMLElement,warning:HTMLElement) {
  const form=dialog.querySelector("form"),bar=form.querySelector(".bar");
  const {label,toggle}=textSwitch(),raw=document.createElement("textarea");
  bar.lastElementChild.before(label);
  raw.className="section-source";raw.hidden=true;raw.spellcheck=false;
  content.after(raw);
  function show(enabled:boolean) {
    toggle.checked=content.hidden=form.noValidate=enabled;
    raw.hidden=!enabled;
    dialog.classList.toggle("text-mode",enabled);
  }
  function open(section:string,locked:boolean,write:()=>string,read:(text:string)=>void) {
    raw.ariaLabel=section+" INI";
    raw.readOnly=locked;
    toggle.disabled=false;
    show(false);
    function change(enabled:boolean) {
      try {
        if(enabled) {
          const invalid=content.querySelector<HTMLInputElement>("input[type=number]:invalid,.flight input:invalid,#unlock-tests input:invalid,select:invalid");
          if(invalid){toggle.checked=false;invalid.reportValidity();return;}
          raw.value=write();
          raw.setSelectionRange(0,0);raw.scrollTop=0;
        } else if(!raw.readOnly)read(raw.value);
        warning.textContent="";
        show(enabled);
        preferred=enabled;
        if(dialog.open)(enabled?raw:toggle).focus();
      } catch(e) {
        toggle.checked=!raw.hidden;
        warning.textContent=e.message;
      }
    }
    toggle.onchange=()=>change(toggle.checked);
    if(preferred)change(true);
  }
  raw.onkeydown=e=>{
    if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)&&!raw.readOnly){e.preventDefault();form.requestSubmit();}
  };
  function lock() {toggle.disabled=raw.readOnly=true;}
  return {open,raw,lock,get active(){return !raw.hidden;}};
}
