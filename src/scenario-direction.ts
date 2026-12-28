import {heading,rad} from "./scenario-placement";

export type DialOptions={
  relative?:()=>boolean;
  directions?:string[];
  // In a spawn sector, 0..360 means a full circle while 0..0 means due north.
  upperBound?:boolean;
};

// The field owns the draft. Never round a typed or loaded bearing
// just to display the needle.
export function directionDial(parent:HTMLElement,edit:HTMLInputElement|HTMLSelectElement,options:DialOptions={}) {
  const dial=document.createElement("div"),needle=document.createElement("span");
  dial.append(needle);parent.append(dial);
  dial.className="direction-dial";
  dial.role="slider";dial.ariaLabel=edit.ariaLabel+" dial";
  const {directions}=options,stepSize=directions?360/directions.length:1;
  const locked=edit.disabled||edit instanceof HTMLInputElement&&edit.readOnly;
  const event=directions?"change":"input";
  dial.ariaValueMin="0";dial.ariaValueMax=String(directions?360-stepSize:360);
  function sync() {
    const value=directions?directions.indexOf(edit.value)*stepSize:Number(edit.value);
    const valid=!!edit.value.trim()&&Number.isFinite(value)&&(!directions||value>=0);
    const angle=valid?(value===360?360:heading(value)):0;
    const origin=options.relative?.()?"the leader’s heading":"north";
    needle.hidden=!valid;
    needle.style.transform="rotate("+angle+"deg)";
    dial.ariaValueNow=String(+angle.toFixed(6));
    dial.ariaValueText=valid?dial.ariaValueNow+"° clockwise from "+origin:"Unset";
    if(!locked)dial.title=directions?"Click, drag or use the arrow keys to choose a compass point.":
      "Click or drag clockwise from "+origin+". Shift snaps to 15°. Arrow keys adjust by 1°.";
  }
  edit.addEventListener(event,sync);sync();
  if(locked){dial.ariaDisabled="true";return sync;}
  dial.tabIndex=0;
  function set(angle:number) {
    const next=directions?directions[Math.round(heading(angle)/stepSize)%directions.length]:String(+angle.toFixed(6));
    if(edit.value===next)return;
    edit.value=next;
    edit.dispatchEvent(new Event(event,{bubbles:true}));
  }
  const increment=(shift:boolean)=>shift&&!directions?15:stepSize;
  function point(e:PointerEvent) {
    const r=dial.getBoundingClientRect();
    const x=e.clientX-r.left-r.width/2,y=r.top+r.height/2-e.clientY;
    if(Math.hypot(x,y)<4)return;
    const step=increment(e.shiftKey);
    const angle=heading(Math.round(Math.atan2(x,y)/rad/step)*step);
    set(!angle&&options.upperBound?360:angle);
  }
  dial.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary)return;
    dial.setPointerCapture(e.pointerId);point(e);
  };
  dial.onpointermove=e=>{if(dial.hasPointerCapture(e.pointerId))point(e);};
  dial.onkeydown=e=>{
    const step=increment(e.shiftKey);
    if(e.key==="Home")set(0);
    else if(e.key==="End")set(options.upperBound?360:360-stepSize);
    else if(e.key==="ArrowRight"||e.key==="ArrowUp"){
      const next=+dial.ariaValueNow+step;
      set(options.upperBound&&next===360?360:heading(next));
    }
    else if(e.key==="ArrowLeft"||e.key==="ArrowDown")set(heading(+dial.ariaValueNow-step));
    else return;
    e.preventDefault();
  };
  return sync;
}
