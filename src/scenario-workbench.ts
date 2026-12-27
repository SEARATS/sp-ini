import "./scenario-tools.css";
import {groupTool,stationsTool} from "./scenario-groups-view";
import {playbackTool} from "./scenario-playback-view";
import {missionChecks} from "./scenario-operations-view";
import {trafficTool,boundsTool,symbolTool} from "./scenario-drawing-view";
import {logicTool,statusTool,messagesTool} from "./scenario-logic-view";
import {equipmentTool,rangesTool} from "./scenario-equipment-view";
import {deletionPlan} from "./scenario-remove";
import {el,row,action,applyButton,type Tool} from "./scenario-toolkit";
import type {Fleet} from "./scenario-placement";
import type {Point} from "./scenario";

const views={"Playback":playbackTool,"Mission checks":missionChecks,"Place group":groupTool,"Stations":stationsTool,"Ranges":rangesTool,"Traffic":trafficTool,"Play area":boundsTool,
  "Draw symbol":symbolTool,"Trigger graph":logicTool,"Unit status":statusTool,"Messages":messagesTool,"Equipment":equipmentTool};
export type View=keyof typeof views|"Remove unit";
export const toolNames=Object.keys(views).filter(name=>name!=="Play area") as View[];

export function workbench(main:HTMLElement,canvas:HTMLCanvasElement,draw:()=>void,paintFrame:()=>void){
  const pane=el("div",main,"","scenario-tools");
  pane.hidden=true;
  const header=row(pane),title=el("strong",header),feedback=el("div",pane,"","tool-feedback");
  const body=el("div",pane,"","scroll tool-stack tool-body");
  action(header,"Close",close,"","close");
  let active:Tool,groups:Fleet[]=[],ticket=0;
  let handle=-1;
  function close(){
    if(!active)return;
    active.cancelAis?.();
    active.playback?.dispose();
    handle=-1;active=undefined;ticket++;pane.hidden=true;
    canvas.classList.remove("picking");body.replaceChildren();draw();
  }
  function receive(msg) {
    if(msg.type==="catalog"){
      if(active){active.catalog=msg.names;active.catalogLoaded?.();}
      return true;
    }
    if(msg.type==="ais"){
      if(active&&msg.ticket===ticket)active.ais?.(msg);
      return true;
    }
    if(msg.type==="shipping"){
      if(active){active.shipping=msg.shipping;active.refreshShipping?.(msg.shipping);}
      return true;
    }
    if(msg.type==="groups"){
      if(msg.error)active?.status(msg.error);
      else if(msg.groups){groups=msg.groups;active?.library?.(groups);}
      return true;
    }
    if(msg.type==="equipmentBatch"){
      if(active&&msg.ticket===ticket)active.guard(()=>{
        active.equipmentBatch?.(msg.data??{});
        if(msg.error)throw Error(msg.error);
      });
      return true;
    }
    if(msg.type==="equipment"){
      if(active&&msg.ticket===ticket)active.guard(()=>{
        if(msg.error){body.querySelector(".equipment-loading")?.remove();throw Error(msg.error);}
        active.equipment?.(msg.data);
      });
      return true;
    }
    return false;
  }
  function open(name:View,opts:Omit<Tool,"body"|"status"|"guard"|"lines"|"dots"|"groups"|"draw">,remove:()=>void,text:string,start?:number) {
    close();ticket++;pane.hidden=false;pane.classList.toggle("wide",name==="Trigger graph"||name==="Messages");
    title.textContent=name;body.replaceChildren();body.scrollTop=0;
    function status(message:string){feedback.textContent=message;}
    function guard(f:()=>void){
      status("");try{f();}catch(e){status(e.message);}
    }
    const t:Tool={...opts,status,guard,groups,body,lines:[],dots:[],draw:name==="Playback"?paintFrame:draw,
      playFrom:(time,id)=>open("Playback",{...opts,selected:id},remove,text,time),
      request:msg=>opts.request({...msg,ticket}),
      select:(id,pan)=>{close();opts.select(id,pan);},
      commit:(edits,focus)=>{if(active===t&&!t.locked){opts.commit(edits,focus);close();}}};
    active=t;
    t.guard(()=>{
      if(name==="Remove unit"){
        const plan=deletionPlan(text,t.selected);
        el("strong",body,"Remove "+t.selected+"?");
        if(plan.blocked.length) {
          el("p",body,"Resolve these references before removing the unit.","tool-warning");
          for(const loc of plan.blocked)el("small",body,loc);
        }
        el("h3",body,"Changes · "+plan.updates.length);
        for(const line of plan.updates)el("small",body,line);
        if(!plan.blocked.length)applyButton(t,"Confirm removal",()=>{close();remove();});
      }else if(name==="Playback")playbackTool(t,start);
      else views[name](t);
      canvas.classList.toggle("picking",!!t.pick);
    });
    draw();
  }
  function paint(){
    if(!active)return;
    const {map,lines,dots}=active;
    const c=canvas.getContext("2d");c.save();
    c.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
    c.lineWidth=1.8;c.setLineDash([6,4]);
    for(const l of lines){
      if(l.points.length<2)continue;
      c.beginPath();map.trace(c,l.points,l.closed);c.strokeStyle=l.color||"#66e9cf";c.stroke();
    }
    c.setLineDash([]);c.font="bold 11px sans-serif";c.textBaseline="middle";
    for(const {p,label,color,course} of dots){
      const point=map.project(p);if(point.hidden)continue;
      c.fillStyle="#102737";c.strokeStyle=color||"#69efd4";
      c.beginPath();
      if(course===undefined)c.arc(point.x,point.y,5,0,Math.PI*2);
      else {
        const angle=(map.bearing(p,course)-90)*Math.PI/180;
        c.save();c.translate(point.x,point.y);c.rotate(angle);
        c.moveTo(8,0);c.lineTo(-5,4);c.lineTo(-3,0);c.lineTo(-5,-4);c.closePath();c.restore();
      }
      c.fill();c.stroke();
      if(label){c.fillStyle=color||"#abeedd";c.fillText(label,point.x+8,point.y-7);}
    }
    c.restore();
  }
  function grab(e:PointerEvent,index:number) {
    handle=index;
    canvas.setPointerCapture(e.pointerId);
  }
  function down(e:PointerEvent,p:Point){
    if(!active||!p)return false;
    if(active.drag){
      handle=active.dots.findIndex(d=>{
        const pt=active.map.project(d.p);
        return !(title.textContent==="Traffic"&&d.label)&&!d.label?.match(/^F?\d+$/)&&!pt.hidden&&Math.hypot(e.offsetX-pt.x,e.offsetY-pt.y)<10;
      });
      if(handle<0&&(title.textContent==="Stations"||title.textContent==="Place group"))handle=active.dots.findIndex(d=>{
        const pt=active.map.project(d.p);return !pt.hidden&&Math.hypot(e.offsetX-pt.x,e.offsetY-pt.y)<10;
      });
      if(handle>=0){grab(e,handle);return true;}
    }
    if(!active.pick)return false;
    canvas.focus();active.guard(()=>active.pick(p));return true;
  }
  function moving(p:Point,snap=false){
    if(!active||handle<0)return false;
    if(p)active.guard(()=>active.drag(p,handle,snap));return true;
  }
  function release(){handle=-1;}
  canvas.addEventListener("pointerup",release);
  canvas.addEventListener("pointercancel",release);
  window.addEventListener("keydown",e=>{
    if(!active)return;
    if(e.key==="Escape"){close();e.stopImmediatePropagation();return;}
    if((e.target as HTMLElement)?.matches?.("input,textarea,select,button"))return;
    if(e.key==="Enter"&&active.finish){e.preventDefault();active.finish();}
    if(e.key==="Backspace"&&active.back){e.preventDefault();active.back();}
  },true);
  return {open,close,paint,down,grab,moving,receive,get current(){return active?title.textContent:undefined;},
    get mapWidth(){return active?Math.min(canvas.clientWidth,pane.getBoundingClientRect().left-canvas.getBoundingClientRect().left):canvas.clientWidth;},
    get playback(){return active?.playback;},get hiddenUnits(){return active?.hiddenUnits;},get active(){return !!active;}};
}
