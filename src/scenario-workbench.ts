import "./scenario-tools.css";
import {groupTool,stationsTool} from "./scenario-groups-view";
import {attackPlanner} from "./scenario-attack-view";
import {playbackTool} from "./scenario-playback-view";
import {trafficTool,boundsTool,symbolTool} from "./scenario-drawing-view";
import {logicTool,unitStatus,activationEditor,messagesTool} from "./scenario-logic-view";
import {equipmentTool} from "./scenario-equipment-view";
import {deletionPlan} from "./scenario-remove";
import {el,row,action,applyButton,type Tool} from "./scenario-toolkit";
import type {Fleet} from "./scenario-placement";
import type {Point} from "./scenario";

const views={"Attack planner":attackPlanner,"Playback":playbackTool,"Place group":groupTool,"Stations":stationsTool,"Traffic":trafficTool,"Play area":boundsTool,
  "Draw symbol":symbolTool,"Trigger graph":logicTool,"Messages":messagesTool,"New message":(t:Tool)=>messagesTool(t,true),"Equipment & ranges":equipmentTool};
export const addModes=[
  {label:"Unit",tool:"Add unit"},{label:"Group",tool:"Place group"},
  {label:"Drawing",tool:"Draw symbol"},{label:"Traffic",tool:"Traffic"}
] as const;
export type AddMode=typeof addModes[number];
export type View=keyof typeof views|"Remove unit"|"Add unit";
const systems="Equipment & ranges";
type SystemTab=typeof systems;
type Options=Omit<Tool,"body"|"status"|"guard"|"lines"|"dots"|"groups"|"draw">;

function tabStrip(parent:HTMLElement,id:string,label:string,labels:readonly string[],choose:(i:number)=>void){
  const bar=el("div",parent,"","tool-tabs");
  bar.role="tablist";bar.ariaLabel=label;
  const buttons=labels.map((text,i)=>{
    const b=action(bar,text,()=>choose(i));
    b.role="tab";b.id=id+"-tab-"+i;
    b.onkeydown=e=>{
      const n=labels.length;
      const next={ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,Home:0,End:n-1}[e.key];
      if(next===undefined)return;
      e.preventDefault();buttons[next].click();buttons[next].focus();
    };
    return b;
  });
  function select(index:number,body:HTMLElement){
    buttons.forEach((b,i)=>{
      b.setAttribute("aria-selected",String(i===index));
      b.tabIndex=i===index?0:-1;
    });
    body.role="tabpanel";body.id=id+"-page-"+index;
    body.setAttribute("aria-labelledby",buttons[index].id);
    buttons[index].setAttribute("aria-controls",body.id);
  }
  return {bar,select};
}

export function workbench(main:HTMLElement,canvas:HTMLCanvasElement,draw:()=>void,paintFrame:()=>void,
  openAdd:(mode:AddMode)=>void,unitForm:(tool:Tool,location?:Point)=>void){
  const pane=el("div",main,"","scenario-tools");
  pane.hidden=true;
  const header=row(pane),title=el("strong",header);
  const canLeave=()=>active?.canLeave?.()??true;
  action(header,"Close",()=>{if(canLeave())close();},"","close");
  const addTabs=tabStrip(pane,"add","Add to scenario",addModes.map(m=>m.label),i=>openAdd(addModes[i]));
  let switchFormation:()=>void;
  const formationTabs=tabStrip(pane,"formation","Formation",["Stations",systems],
    i=>i?switchFormation():showTab("Stations"));
  const feedback=el("div",pane,"","tool-feedback");
  // Only the active page owns map interaction. Keep the other drafts until the sidebar closes.
  const pages=new Map<View,Tool & {ticket:number}>();
  let active:Tool,current:View,groups:Fleet[]=[],ticket=0;
  let family:"unit"|"formation"|"add"|"other";
  let inspector:ReturnType<typeof tabStrip>,properties:HTMLElement;
  let stations:Tool;
  function unitSections(form:HTMLElement,opts:Options,disabled:boolean,change:(disabled:boolean)=>void,formation:string,actions:(row:HTMLElement)=>void){
    const section=(name:string,cls:string)=>{
      const box=el("details",form,"",cls);
      const summary=el("summary",box,name);
      const info=el("small",summary);
      const feedback=el("div",box,"","tool-warning");
      feedback.role="status";
      const body=el("div",box,"","tool-stack tool-body");
      const status=(message:string)=>{feedback.textContent=message;};
      const t:Tool={...opts,groups,body,lines:[],dots:[],draw,status,
        guard:f=>{status("");try{f();}catch(e){status(e.message);}}};
      return {box,info,t};
    };
    const status=section("Status","unit-activation");
    const initial=unitStatus(status.t,status.info,disabled,change);
    const plot=section("Stations","unit-stations");
    plot.info.textContent=opts.ids.length>1?opts.ids.length+" selected":formation||"Unassigned";
    plot.box.ontoggle=()=>{
      if(!plot.box.isConnected)return;
      stations=plot.box.open?plot.t:undefined;
      if(stations&&!plot.t.body.childElementCount)plot.t.guard(()=>stationsTool(plot.t,true));
      else stations?.catalogLoaded?.();
      draw();
    };
    if(!opts.locked){
      const tools=section("Unit actions","unit-actions");
      actions(el("div",tools.t.body,"","row"));
      activationEditor(tools.t,tools.info,tools.box,initial);
    }
  }
  function chartTool(){
    if(active)return active;
    if(stations?.body.isConnected&&!properties.hidden&&stations.dots.length)return stations;
  }
  function unitTabs(parent:HTMLElement,form:HTMLElement,choose:(name:SystemTab)=>void){
    stations=undefined;
    properties=form;
    inspector=tabStrip(parent,"unit","Unit",["Properties",systems],i=>i?choose(systems):showProperties());
    form.before(inspector.bar);
    inspector.select(0,form);
    if(family==="unit"){
      parent.append(pane);
      if(current)showTab(current,false);
    }
  }
  function showProperties(){
    inspector.select(0,properties);
    properties.hidden=false;
    if(family!=="unit")return;
    active=undefined;current=undefined;pane.hidden=true;handle=-1;
    canvas.classList.remove("picking");draw();
  }
  let handle=-1;
  function showTab(name:View,redraw=true){
    const tool=pages.get(name);
    if(!tool)return false;
    current=name;active=tool;handle=-1;pane.hidden=false;
    for(const page of pages.values())page.body.hidden=page!==active;
    if(family==="add")addTabs.select(addModes.findIndex(m=>m.tool===name),tool.body);
    if(family==="formation")formationTabs.select(name==="Stations"?0:1,tool.body);
    if(family==="unit"){
      properties.hidden=true;
      inspector.select(1,tool.body);
    }
    feedback.textContent=tool.body.dataset.status||"";
    canvas.classList.toggle("picking",!!tool.pick);
    if(redraw)draw();
    return true;
  }
  function removePage(name:View){
    const page=pages.get(name);
    if(!page)return;
    page.dispose?.();page.cancelAis?.();page.playback?.dispose();page.body.remove();
    pages.delete(name);
  }
  function close(){
    if(!pages.size)return;
    if(active?.messageKey)main.querySelector("nav [data-message][aria-current]")?.removeAttribute("aria-current");
    if(family==="unit"){properties.hidden=false;inspector.select(0,properties);main.append(pane);}
    for(const name of pages.keys())removePage(name);
    family=undefined;switchFormation=undefined;
    handle=-1;active=undefined;current=undefined;pane.hidden=true;
    canvas.classList.remove("picking");draw();
  }
  function receive(msg) {
    // Replies belong to the requesting page, even after a tab switch.
    const owner=typeof msg.ticket==="number"?[...pages.values()].find(page=>page.ticket===msg.ticket):undefined;
    if(msg.type==="catalog"){
      for(const t of pages.values()){t.catalog=msg.names;t.presets=msg.presets;t.catalogLoaded?.();}
      // The inspector embeds Stations outside the standalone tool pages.
      if(stations?.body.isConnected)stations.catalogLoaded?.();
      return true;
    }
    if(msg.type==="ais"){
      owner?.ais?.(msg);
      return true;
    }
    if(msg.type==="shipping"){
      for(const t of pages.values()){t.shipping=msg.shipping;t.refreshShipping?.(msg.shipping);}
      return true;
    }
    if(msg.type==="groups"){
      const target=pages.get("Place group")??pages.get("Stations")??chartTool();
      if(msg.error)target?.status(msg.error);
      else if(msg.groups){groups=msg.groups;target?.library?.(groups);}
      return true;
    }
    if(msg.type==="equipmentBatch"){
      owner?.guard(()=>{
        owner.equipmentBatch?.(msg.data??{});
        if(msg.error)throw Error(msg.error);
      });
      return true;
    }
    return false;
  }
  function open(name:View,opts:Options,remove:()=>void,text:string,start?:number,location?:Point) {
    const next=addModes.some(m=>m.tool===name)?"add":name==="Stations"||opts.formation?"formation":
      name===systems?"unit":"other";
    const preview=name==="Playback"&&current==="Attack planner"&&start!==undefined;
    if(!preview&&(next!==family||next==="other"||name==="Stations"))close();
    family=next;
    if(next==="unit"&&showTab(name))return;
    // A chart shortcut or roster import can explicitly replace one tab.
    removePage(name);
    pane.hidden=false;pane.classList.toggle("wide",name==="Trigger graph");
    pane.classList.toggle("message-pane",name==="Messages"||name==="New message");
    if(opts.messageKey)for(const entry of main.querySelectorAll<HTMLElement>("nav [data-message]"))
      if(entry.dataset.message===opts.messageKey)entry.setAttribute("aria-current","true");
    addTabs.bar.hidden=next!=="add";formationTabs.bar.hidden=next!=="formation";
    if(next==="unit")inspector.bar.parentElement.append(pane);
    title.textContent=next==="add"?"Add to scenario":next==="formation"?"Formation":opts.messageKey??name;
    const body=el("div",pane,"","scroll tool-stack tool-body");
    function status(message:string){
      body.dataset.status=message;
      if(active===t)feedback.textContent=message;
    }
    function guard(f:()=>void){
      status("");try{f();}catch(e){status(e.message);}
    }
    const t:Tool & {ticket:number}={...opts,ticket:++ticket,status,guard,groups,body,lines:[],dots:[],draw:name==="Playback"?paintFrame:draw,
      playFrom:(time,id)=>open("Playback",{...opts,selected:id},remove,text,time),
      request:msg=>{
        if(pages.get(name)!==t)return;
        // A second member selection supersedes an in-flight equipment lookup.
        if(name===systems&&"type" in msg&&msg.type==="equipmentBatch")t.ticket=++ticket;
        opts.request({...msg,ticket:t.ticket});
      },
      select:(id,pan)=>{if(canLeave()){close();opts.select(id,pan);}},
      commit:(edits,focus)=>{if(active===t&&!t.locked){opts.commit(edits,focus);close();}}};
    pages.set(name,t);showTab(name,false);
    t.guard(()=>{
      if(name==="Stations"){
        switchFormation=()=>{
          const formation=t.formation;
          if(!formation?.ids.length){status("Select a formation or multiple units first.");return;}
          if(pages.get(systems)?.formation===formation&&showTab(systems))return;
          const {ids}=formation;
          open(systems,{...opts,formation,ids,selected:ids.includes(t.selected)?t.selected:ids[0]},remove,text);
        };
        stationsTool(t);
      }else if(name==="Add unit")unitForm(t,location);
      else if(name==="Remove unit"){
        const plan=deletionPlan(text,t.selected);
        el("strong",body,"Remove "+t.selected+"?");
        if(plan.blocked.length) {
          el("p",body,"Resolve these references before removing the unit.","tool-warning");
          for(const loc of plan.blocked)el("small",body,loc);
        }
        el("h3",body,"Changes · "+plan.updates.length);
        for(const line of plan.updates)el("small",body,line);
        if(!plan.blocked.length)applyButton(t,"Confirm removal",()=>{close();remove();});
      }else if(name==="Playback"){
        if(preview){
          const resume=()=>{
            removePage("Playback");
            title.textContent="Attack planner";
            showTab("Attack planner");
            return true;
          };
          action(body,"Back to attack planner",resume,"","arrow-left");
          t.cancelGesture=resume;
        }
        playbackTool(t,start);
      }
      else views[name](t);
      if(t.finish){
        const finish=t.finish;
        t.finish=()=>{
          finish();
          if(active===t)canvas.classList.toggle("picking",!!t.pick);
        };
      }
      canvas.classList.toggle("picking",!!t.pick);
    });
    draw();
  }
  function paint(){
    const tool=chartTool();
    if(!tool)return;
    const {map,lines,dots}=tool;
    const c=canvas.getContext("2d");c.save();
    c.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
    c.lineWidth=1.8;
    for(const l of lines){
      if(l.points.length<2)continue;
      c.setLineDash(l.inner?[2,4]:[6,4]);
      c.beginPath();map.trace(c,l.points,l.closed);c.strokeStyle=l.color||"#66e9cf";c.stroke();
    }
    c.setLineDash([]);c.font="bold 11px sans-serif";c.textBaseline="middle";
    // Cluster only on screen. Zooming in reveals each component at its
    // original station and never changes the coordinates used for placement.
    const sites:{x:number;y:number;key:string;ink:string;count:number}[]=[];
    for(const {p,label,color,course,icon} of dots){
      const point=map.project(p);if(point.hidden)continue;
      if(icon){
        const nearby=sites.find(s=>Math.hypot(s.x-point.x,s.y-point.y)<25);
        if(!nearby)sites.push({x:point.x,y:point.y,...icon,count:1});
        else {
          nearby.count++;
          if(icon.key==="sam"||nearby.key==="structure")nearby.key=icon.key;
        }
        continue;
      }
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
    for(const site of sites){
      c.save();c.translate(site.x,site.y);
      map.icons.marker(c,site.key,site.ink,21);
      if(site.count>1){
        const count=String(site.count),w=c.measureText(count).width+6;
        c.fillStyle=site.ink;c.fillRect(11-w/2,-17,w,13);
        c.fillStyle="#091724";c.textAlign="center";c.fillText(count,11,-10);
      }
      c.restore();
    }
    c.restore();
  }
  function grab(e:PointerEvent,index:number) {
    handle=index;
    canvas.setPointerCapture(e.pointerId);
  }
  function down(e:PointerEvent,p:Point,heading?:number){
    const tool=chartTool();
    if(!tool||!p)return false;
    if(tool.drag){
      handle=tool.dots.findIndex(d=>{
        const pt=tool.map.project(d.p);
        return !(current==="Traffic"&&d.label)&&!d.label?.match(/^F?\d+$/)&&!pt.hidden&&Math.hypot(e.offsetX-pt.x,e.offsetY-pt.y)<10;
      });
      if(handle<0&&(current==="Stations"||tool===stations))handle=tool.dots.findIndex(d=>{
        const pt=tool.map.project(d.p);return !pt.hidden&&Math.hypot(e.offsetX-pt.x,e.offsetY-pt.y)<10;
      });
      if(handle>=0){grab(e,handle);return true;}
    }
    if(!tool.pick)return false;
    canvas.focus();tool.guard(()=>tool.pick(p,heading));return true;
  }
  function moving(p:Point,snap=false){
    const tool=chartTool();
    if(!tool?.drag||handle<0)return false;
    if(p)tool.guard(()=>tool.drag(p,handle,snap));return true;
  }
  function release(){handle=-1;}
  canvas.addEventListener("pointerup",release);
  canvas.addEventListener("pointercancel",release);
  window.addEventListener("keydown",e=>{
    if(!active)return;
    if(e.key==="Escape"&&(e.target as HTMLElement)?.closest?.(".add-search")){
      const search=active.body.querySelector<HTMLInputElement>(".add-search input");
      if(search?.value){
        search.value="";search.dispatchEvent(new Event("input"));search.focus();
        e.preventDefault();e.stopImmediatePropagation();return;
      }
    }
    if(e.key==="Escape"){if(!active.cancelGesture?.()&&canLeave())close();e.stopImmediatePropagation();return;}
    if((e.target as HTMLElement)?.matches?.("input,textarea,select,button"))return;
    if(e.key==="Enter"&&active.finish){e.preventDefault();active.finish();}
    if(e.key==="Backspace"&&active.back){e.preventDefault();active.back();}
  },true);
  function placedUnit(tool:Tool,doc:Tool["doc"]){
    if(current!=="Add unit"||active!==tool)return false;
    // Other tools were built against the previous document and its section IDs.
    for(const name of pages.keys())if(name!==current)removePage(name);
    tool.doc=doc;
    return true;
  }
  return {open,close,placedUnit,canLeave,showTab,unitTabs,unitSections,paint,down,grab,moving,receive,get current(){return current;},
    get chooseUnit(){return active?.chooseUnit;},
    get placingUnit(){return current==="Add unit"&&!!active.pick;},
    get aimGroup(){return current==="Place group"?active.aim:undefined;},
    get messageKey(){return active?.messageKey;},
    get mapWidth(){return active?Math.min(canvas.clientWidth,pane.getBoundingClientRect().left-canvas.getBoundingClientRect().left):canvas.clientWidth;},
    get playback(){return active?.playback;},get hiddenUnits(){return active?.hiddenUnits;},get active(){return !!active;}};
}
