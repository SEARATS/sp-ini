import {curve,logicLayout,nodeHeight,nodeWidth,wire,type Point,type Lane} from "./logic-layout";
import {action,el} from "./scenario-toolkit";

export type Camera=Point & {zoom:number};
type Plan=ReturnType<typeof logicLayout>;
type Options={
  camera:Camera;
  plan:Plan;
  selected:number;
  arrange:boolean;
  editable:boolean;
  card:(id:number,b:HTMLButtonElement)=>void;
  move:(ids:number[])=>void;
  select:(id:number)=>void;
  edit:(id:number)=>void;
  connect:(from:number,to:number)=>void;
};

export function logicCanvas(graph:HTMLElement,opts:Options) {
  const {camera,plan,selected,arrange,editable}=opts;
  const {positions,edges,component}=plan;
  const area=el("div",graph,"","logic-area");
  area.style.setProperty("--node-width",nodeWidth+"px");
  area.style.setProperty("--node-height",nodeHeight+"px");
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  area.append(svg);
  const path=(cls:string)=>{
    const p=document.createElementNS("http://www.w3.org/2000/svg","path");
    p.setAttribute("class",cls);svg.append(p);return p;
  };
  const lanes:Lane[]=[];
  const wires=edges.map(({from,to,cycle})=>{
    const active=from===selected||to===selected;
    const line=path("logic-edge"+(cycle?" return":"")+(active?" active":""));
    const draw=(channels?:Lane[])=>line.setAttribute("d",wire(positions.get(from),positions.get(to),positions.values(),channels));
    draw(lanes);return {from,to,draw,line};
  });
  const place=(card:HTMLElement,p:Point)=>card.style.transform=`translate(${p.x}px,${p.y}px)`;
  const cards=new Map<number,HTMLButtonElement>();
  let current=selected;
  const extra=new Set<number>();
  function clearExtra(){
    for(const id of extra)cards.get(id).classList.remove("included");
    extra.clear();
  }
  function highlight(id:number) {
    for(const {from,to,line} of wires)line.classList.toggle("active",from===id||to===id);
  }
  function select(id:number) {
    clearExtra();
    cards.get(current)?.classList.remove("selected");
    cards.get(id).classList.add("selected");
    current=id;highlight(id);
  }
  for(const [id,p] of positions){
    const b=action(area,"",()=>opts.select(id),"logic-node"+(id===selected?" selected":""));
    cards.set(id,b);b.dataset.id=String(id);
    b.onpointerenter=()=>{if(!viewport.busy())highlight(id);};
    b.onpointerleave=()=>{if(!viewport.busy())highlight(current);};
    b.ondblclick=()=>opts.edit(id);
    place(b,p);
    opts.card(id,b);
    el("span",b,"","logic-input");
    const port=el("span",b,"","logic-output");
    if(editable){
      port.classList.add("logic-port");
      port.title="Drag to another trigger to review a connection";
    }
  }

  const viewport=logicViewport(graph,area,camera,all=>{
    const points=[...positions].filter(([i])=>all||component.get(i)===component.get(current)).map(([,p])=>p);
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
    const x=Math.min(...xs),y=Math.min(...ys);
    const width=Math.max(...xs)-x+nodeWidth,height=Math.max(...ys)-y+nodeHeight;
    return {x,y,width,height};
  },(e,card)=>{
    if(!arrange)return;
    const linking=editable&&e.button===0&&(e.target as Element).classList.contains("logic-port");
    const id=Number(card.dataset.id),p=positions.get(id);

    // Shift-click extends the selection. Snapping applies one delta to the
    // whole set, so distances between nodes survive a move at any zoom.
    const group=(id===current||extra.has(id))?[current,...extra]:[id];
    const originals=linking?[]:group.map(key=>({key,at:{...positions.get(key)}}));
    const origin={...p};

    const ghost=linking?path("logic-wire"):undefined;
    let hover:HTMLButtonElement,dragged=false;
    card.onclick=event=>{
      if(event.detail&&(linking||dragged))return;
      if(event.shiftKey&&id!==current){
        if(extra.has(id))extra.delete(id);else extra.add(id);
        card.classList.toggle("included",extra.has(id));
      }else{
        clearExtra();opts.select(id);
      }
    };
    function move(m:PointerEvent){
      const dx=m.clientX-e.clientX,dy=m.clientY-e.clientY;
      if(m.pointerId!==e.pointerId||(!dragged&&Math.hypot(dx,dy)<3))return;
      dragged=true;
      if(linking){
        hover?.classList.remove("link-target");
        hover=document.elementFromPoint(m.clientX,m.clientY)?.closest<HTMLButtonElement>(".logic-node");
        if(hover===card||!area.contains(hover))hover=undefined;
        hover?.classList.add("link-target");
        const r=graph.getBoundingClientRect(),q=positions.get(Number(hover?.dataset.id));
        const u=q?q.x:(m.clientX-r.left-camera.x)/camera.zoom;
        const v=q?q.y+nodeHeight/2:(m.clientY-r.top-camera.y)/camera.zoom;
        ghost.setAttribute("d",curve(p.x+nodeWidth,p.y+nodeHeight/2,u,v));
      }else{
        const delta=(axis:"x"|"y",pixels:number)=>{
          const v=origin[axis]+pixels/camera.zoom;
          const snapped=m.shiftKey?Math.round(v/12)*12:v;
          return Math.max(snapped-origin[axis],...originals.map(({at})=>-at[axis]));
        };
        const x=delta("x",dx),y=delta("y",dy);
        for(const {key,at} of originals){
          const pos=positions.get(key),node=cards.get(key);
          pos.x=at.x+x;pos.y=at.y+y;
          node.classList.add("moving");place(node,pos);
        }
        for(const line of wires)if(group.includes(line.from)||group.includes(line.to))line.draw();
      }
    }
    function finish(apply:boolean){
      highlight(current);ghost?.remove();hover?.classList.remove("link-target");
      if(linking){
        if(hover&&apply)opts.connect(id,Number(hover.dataset.id));
      }else{
        if(!dragged)return;
        for(const {key,at} of originals){
          cards.get(key).classList.remove("moving");
          if(!apply){positions.set(key,at);place(cards.get(key),at);}
        }
        if(apply)opts.move(group);
        lanes.length=0;
        for(const line of wires)line.draw(lanes);
      }
    }
    return {move,finish};
  },clearExtra);
  return {...viewport,select};
}

type Bounds=Point & {width:number;height:number};
type Drag={move:(e:PointerEvent)=>void;finish:(apply:boolean)=>void};
export function logicViewport(graph:HTMLElement,area:HTMLElement,camera:Camera,bounds:(all:boolean)=>Bounds,
  begin?:(e:PointerEvent,card:HTMLButtonElement)=>Drag|undefined,clear?:()=>void) {
  function paint(){
    const {x,y,zoom}=camera;
    area.style.transform=`translate(${x}px,${y}px) scale(${zoom})`;
    graph.style.backgroundPosition=x+"px "+y+"px";
    graph.style.backgroundSize=(zoom<.5?48:24)*zoom+"px "+(zoom<.5?48:24)*zoom+"px";
  }
  function fit(all=false){
    const {x,y,width,height}=bounds(all);
    const w=graph.clientWidth,h=graph.clientHeight;
    camera.zoom=Math.max(.05,Math.min(1,(w-80)/width,(h-80)/height));
    camera.x=w/2-camera.zoom*(x+width/2);
    camera.y=h/2-camera.zoom*(y+height/2);
    paint();
  }
  // Keep the same world point centred when a split editor is resized.
  let width=graph.clientWidth,height=graph.clientHeight;
  const resize=new ResizeObserver(()=>{
    if(!graph.clientWidth||!graph.clientHeight)return;
    camera.x+=(graph.clientWidth-width)/2;camera.y+=(graph.clientHeight-height)/2;
    width=graph.clientWidth;height=graph.clientHeight;paint();
  });
  resize.observe(graph);
  function zoom(factor:number,x=graph.clientWidth/2,y=graph.clientHeight/2){
    const next=Math.min(2,Math.max(.05,camera.zoom*factor));
    camera.x=x-(x-camera.x)*next/camera.zoom;
    camera.y=y-(y-camera.y)*next/camera.zoom;
    camera.zoom=next;paint();
  }
  graph.onwheel=e=>{
    e.preventDefault();
    if(cancel)return;
    const r=graph.getBoundingClientRect();
    zoom(Math.exp(-Math.max(-240,Math.min(240,e.deltaY*(e.deltaMode?20:1)))*.0016),e.clientX-r.left,e.clientY-r.top);
  };
  graph.onkeydown=e=>{
    if(cancel||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==="Home"||e.key.toLowerCase()==="f"){
      e.preventDefault();fit(e.key==="Home");
    }
  };
  // Keep focus on the viewport. A native button click following a drag would
  // otherwise open the trigger, even when its location has just changed.
  let cancel:(()=>void)|undefined;
  graph.onpointerdown=e=>{
    if(cancel||e.button!==0&&e.button!==1)return;
    const card=e.button===0&&(e.target as Element).closest<HTMLButtonElement>("button");
    const drag=card?begin?.(e,card):undefined;
    if(card&&!drag)return;
    e.preventDefault();graph.focus({preventScroll:true});
    const capture=card||graph;
    capture.setPointerCapture(e.pointerId);
    const start={...camera};
    let panned=false;
    function move(m:PointerEvent){
      if(m.pointerId!==e.pointerId)return;
      if(drag)return drag.move(m);
      const dx=m.clientX-e.clientX,dy=m.clientY-e.clientY;
      if(!panned&&Math.hypot(dx,dy)<3)return;
      panned=true;
      camera.x=start.x+dx;camera.y=start.y+dy;paint();
    }
    function finish(apply:boolean){
      graph.onpointermove=graph.onpointerup=graph.onlostpointercapture=graph.onpointercancel=null;
      cancel=undefined;
      if(capture.hasPointerCapture(e.pointerId))capture.releasePointerCapture(e.pointerId);
      if(drag)drag.finish(apply);
      else if(!apply){Object.assign(camera,start);paint();}
      else if(!panned)clear?.();
    }
    graph.onpointermove=move;
    graph.onpointerup=m=>{if(m.pointerId===e.pointerId){move(m);finish(true);}};
    graph.onlostpointercapture=graph.onpointercancel=cancel=()=>finish(false);
  };
  paint();
  return {busy:()=>!!cancel,zoom,fit,cancel:()=>{if(!cancel)return false;cancel();return true;},dispose:()=>{
    resize.disconnect();cancel?.();
    graph.onwheel=graph.onpointerdown=graph.onkeydown=null;
    graph.style.backgroundPosition=graph.style.backgroundSize="";
  }};
}
