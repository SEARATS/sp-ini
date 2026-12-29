import {contextMenu} from "./scenario-menu";
import {editGate,simplifyLogic,triggerExpression,type Clause,type Gate} from "./trigger-logic";
import {action,el} from "./scenario-toolkit";
import {curve} from "./logic-layout";

let popup:ReturnType<typeof contextMenu>;
export type GateActions={
  names:string[];
  change:(value:string)=>void;
  newTrigger:()=>void;
};

export function gateTools(graph:HTMLElement,terms:Clause[],actions:GateActions) {
  const {change,names,newTrigger}=actions;
  const menu=popup??=contextMenu();
  const bar=el("div",graph,"","gate-bar");
  const simpler=terms&&simplifyLogic(terms);
  if(simpler){
    const reduce=action(bar,"Simplify logic",()=>change(simpler),"","fold");
    reduce.title="Preview "+simpler;
  }
  const gate=action(bar,"Gate",()=>{},"","add");
  gate.title=gate.ariaLabel="Add logic gate";
  gate.disabled=!terms&&!names.length;
  const trigger=action(bar,"Trigger",newTrigger,"","add");
  trigger.title=trigger.ariaLabel="Add trigger";
  const choose=(e:MouseEvent,title:string,run:(name:string)=>void)=>
    menu.show(e,title,names.map(name=>({title:name,run:()=>run(name)})));
  function add(e:MouseEvent,kind:string) {
    const join=(base:Clause[])=>{
      if(kind==="NOT")return change(triggerExpression([{operator:"IF NOT",target:base}]));
      choose(e,kind+" · Choose input",name=>change(triggerExpression([...base,{operator:kind,target:name}])));
    };
    if(terms)join(terms);
    else choose(e,kind+" · First input",name=>join([{operator:"IF",target:name}]));
  }
  const open=(e:MouseEvent)=>menu.show(e,"Add to trigger",[
    ...["AND","OR","NOT"].map(kind=>({title:"Add "+kind+" gate",disabled:gate.disabled,run:()=>add(e,kind)})),
    {title:"Add trigger",run:newTrigger}
  ]);
  gate.onclick=open;
  graph.oncontextmenu=open;
}

// A port gesture is local to the diagram. Nothing reaches the INI until Apply.
export function gatePorts(area:HTMLElement,terms:Clause[],actions:GateActions) {
  const menu=popup??=contextMenu();
  type Source=string|Gate;
  const sources=new Map<HTMLButtonElement,Source>();
  const targets=new Map<HTMLButtonElement,{gate:Gate;extend:(source:Source)=>void}>();
  function valid(out:Source,input:Gate) {
    if(typeof out==="string")return true;
    const stack=[out];
    while(stack.length){
      const g=stack.pop();
      if(g===input)return false;
      stack.push(...g.inputs);
    }
    return true;
  }
  const dragLine=el("div",area,"","gate-lead");
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  const path=document.createElementNS(svg.namespaceURI,"path");
  svg.append(path);dragLine.append(svg);
  let cancel:()=>void;
  const nearby=(e:PointerEvent)=>{
    for(const b of targets.keys()){
      const rect=b.getBoundingClientRect();
      b.classList.toggle("near",Math.hypot(e.clientX-rect.x-20,e.clientY-rect.y+26)<65);
    }
  };
  const graph=area.parentElement;
  graph.addEventListener("pointermove",nearby);
  function port(x:number,y:number,cls:string,title:string){
    const b=action(area,"",()=>{},"gate-port "+cls);
    b.title=b.ariaLabel=title;
    b.style.left=x+"px";b.style.top=y+"px";
    return b;
  }
  function wire(b:HTMLButtonElement){
    b.onpointerdown=e=>{
      if(e.button!==0||cancel)return;
      e.stopPropagation();b.setPointerCapture(e.pointerId);
      const source=sources.has(b);
      const rect=area.getBoundingClientRect(),box=b.getBoundingClientRect();
      const scale=box.width/b.offsetWidth;
      const x=(box.x+box.width/2-rect.x)/scale,y=(box.y+box.height/2-rect.y)/scale;
      let peer:HTMLButtonElement;
      area.classList.add("wiring");
      function move(m:PointerEvent){
        peer?.classList.remove("drop");
        const hit=document.elementFromPoint(m.clientX,m.clientY)?.closest<HTMLButtonElement>(".gate-port");
        const out=sources.get(source?b:hit),input=targets.get(source?hit:b);
        peer=out&&input&&valid(out,input.gate)?hit:undefined;
        peer?.classList.add("drop");
        const u=(m.clientX-rect.x)/scale,v=(m.clientY-rect.y)/scale;
        path.setAttribute("d",source?curve(x,y,u,v):curve(u,v,x,y));
      }
      b.onpointermove=move;
      b.onlostpointercapture=b.onpointercancel=cancel=()=>{
        b.onpointermove=b.onpointerup=b.onlostpointercapture=b.onpointercancel=null;
        area.classList.remove("wiring");peer?.classList.remove("drop");
        path.removeAttribute("d");cancel=undefined;
        if(b.hasPointerCapture(e.pointerId))b.releasePointerCapture(e.pointerId);
      };
      b.onpointerup=m=>{
        move(m);cancel();
        if(peer)targets.get(source?peer:b).extend(sources.get(source?b:peer));
      };
    };
  }
  function source(name:Source,x:number,y:number){
    const input=typeof name==="string";
    const b=port(x,y,input?"gate-source":"gate-output",input?"Drag "+name+" to a gate input":"Drag to reuse this "+name.kind+" expression");
    sources.set(b,name);wire(b);
  }
  function receiver(g:Gate,b:HTMLButtonElement,x:number,y:number){
    const modify=(edit:Parameters<typeof editGate>[2])=>actions.change(editGate(terms,g.slot,edit));
    const next=g.kind==="AND"?"OR":"AND";
    const invert=(input:0|1)=>modify({kind:"invert",input});
    b.oncontextmenu=e=>menu.show(e,g.kind+" gate",g.kind==="NOT"?
      [{title:"Remove NOT",run:()=>invert(1)}]:[
        {title:"Change to "+next,run:()=>modify({kind:"switch"})},
        {title:"Invert upper input",run:()=>invert(0)},
        {title:"Invert lower input",run:()=>invert(1)}
      ]);
    source(g,x+(g.kind==="AND"?62:68)+12,y);
    if(g.kind==="NOT")return;
    const spare=port(x+5,y+26,"gate-spare","Add input to "+g.kind+" · Right-click to invert");
    const extend=(source:Source)=>modify({kind:"extend",source,negate:spare.classList.contains("inverted")});
    targets.set(spare,{gate:g,extend});wire(spare);
    spare.oncontextmenu=e=>{
      e.preventDefault();e.stopPropagation();
      spare.ariaPressed=String(spare.classList.toggle("inverted"));
    };
    spare.onclick=e=>menu.show(e,"Add input to "+g.kind,actions.names.map(name=>({title:name,run:()=>extend(name)})));
    b.onfocus=()=>spare.classList.add("near");
    b.onblur=()=>spare.classList.remove("near");
  }
  return {source,receiver,dispose:()=>graph.removeEventListener("pointermove",nearby),cancel:()=>{if(!cancel)return false;cancel();return true;}};
}
