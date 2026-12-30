import type {Object3D} from "three";
import {recoveryExit,type EntityElevator,type Vector} from "./entity-model";
import {taxiChart,primary,curvePoints,modelPlan,type Bend,type Handle} from "./taxi-chart";
import {deckTools,pointRow} from "./deck-workspace";
import type {TaxiKey,TaxiLayout,TaxiPath} from "./taxiways";
import {taxiRoute} from "./taxi-route";
import {metresPerUnit} from "./unit-context";
import "./taxi-editor.css";

export function editTaxiways(original:TaxiLayout,elevators:EntityElevator[],focus:string,
  redraw:()=>void,apply:(layout:TaxiLayout)=>void,closed:()=>void,root?:Object3D) {
  const panel=document.createElement("div");
  panel.id="taxi";
  panel.innerHTML=`
    <canvas aria-label="Flight deck plan" tabindex="0"></canvas>
    <div class="taxi-bar">
      <button id="fit-deck">Fit all</button><button id="fit-path">Fit path</button>
      <button id="new-path">+ Path</button><button id="new-point">+ Junction</button>
      <button id="curve">Curve</button>
      <button id="undo-taxi" title="Undo (Ctrl+Z)" aria-label="Undo"><i class="codicon codicon-discard"></i></button>
      <button id="redo-taxi" title="Redo (Ctrl+Y)" aria-label="Redo"><i class="codicon codicon-redo"></i></button>
    </div>
    <div class="taxi-tip"></div>
    <div class="taxi-panel">
      <header><strong>Flight deck</strong><button id="close-taxi">Close</button></header>
      <nav role="tablist" aria-label="Flight deck tools"></nav>
      <div id="deck-content" class="taxi-body" role="tabpanel" tabindex="0"></div>
      <div role="alert"></div>
      <footer><span></span><button id="apply-taxi">Apply to INI</button></footer>
    </div>`;
  document.body.classList.add("taxi-mode");
  document.body.append(panel);
  const canvas=panel.querySelector("canvas"),chart=taxiChart(canvas,redraw);
  const body=panel.querySelector<HTMLElement>(".taxi-body"),notice=panel.querySelector<HTMLElement>("[role=alert]");
  const button=(id:string)=>panel.querySelector<HTMLButtonElement>("#"+id);
  const signal=new AbortController();
  const raised=new Map(elevators?.filter(e=>e.raisedRide).map(e=>[e.name.toLowerCase(),e.raisedRide]));
  let layout=structuredClone(original),path=layout.paths.find(p=>p.name.toLowerCase()===focus);
  let selected:Handle,tool:"path"|"junction"|"curve",start:string,via:Vector[]=[],saving=false;
  let bend:Bend,count=6;
  let trip:{from:string;to:string;legs:TaxiPath[]};
  const undo:string[]=[],redo:string[]=[];
  const snapshot=()=>JSON.stringify({layout,path:path?.name,selected});
  const node=(name:string)=>layout.nodes.find(n=>n.name===name);
  const point=(handle:Handle)=>"node" in handle ? node(handle.node).positions[handle.key] : path.waypoints[handle.index];
  const origin=(name:string)=>{
    const n=node(name),p=raised.get(name.toLowerCase())??n.positions[primary(n)];
    return /^recoverypoint/i.test(name) && recoveryExit(p,n.positions.ExitPosition) || p;
  };
  const route=(p:TaxiPath)=>[origin(p.from),...p.waypoints,node(p.to).positions[primary(node(p.to),true)]];
  const plan=modelPlan(root);
  chart.orient(plan);
  const deck=deckTools(panel,()=>layout,plan,focus,change,()=>mode(),()=>fit(true),
    name=>{choosePath(layout.paths.find(p=>p.name===name));fit();});
  function paint() {
    if (deck.active) chart.paint(layout,undefined,deck.handle,route,[],undefined,deck.overlay());
    else chart.paint(layout,path,selected,route,start?[origin(start),...via]:[],bend,undefined,trip);
  }
  function fit(all=false) {
    let points:Vector[];
    if(deck.active)points=deck.fitPoints(all);
    else if(!all&&trip)points=trip.legs.length?trip.legs.flatMap(route):
      [origin(trip.from),node(trip.to).positions[primary(node(trip.to),true)]];
    else if(!all&&path)points=route(path);
    else points=[...layout.nodes.flatMap(n=>Object.values(n.positions)),...layout.paths.flatMap(route)];
    chart.fit(points.length?points:plan);
    paint();
  }
  function record(previous:string) {
    undo.push(previous);
    if (undo.length>100) undo.shift();
    redo.length=0;
  }
  function change(fn:()=>void) {
    const before=snapshot();
    fn();
    if (before!==snapshot()) record(before);
    refresh();
  }
  function restore(from:string[],to:string[]) {
    if (!from.length) return;
    to.push(snapshot());
    const state=JSON.parse(from.pop());
    layout=state.layout;selected=state.selected;path=layout.paths.find(p=>p.name===state.path);
    deck.cancel();
    mode();
  }
  function mode(value?:typeof tool) {
    trip=undefined;start=undefined;via=[];bend=undefined;tool=value;refresh();
  }
  function close() {
    signal.abort();panel.remove();document.body.classList.remove("taxi-mode");closed();
  }
  function cancel() {
    if (deck.placing) {deck.cancel();refresh();return;}
    if (tool||trip) {mode();return;}
    if (JSON.stringify(layout)===JSON.stringify(original)) {close();return;}
    notice.textContent="Discard unapplied changes? ";
    action(notice,"Discard",close);action(notice,"Keep editing",()=>notice.replaceChildren());
  }
  button("close-taxi").onclick=cancel;
  button("fit-deck").onclick=()=>fit(true);
  button("fit-path").onclick=()=>fit();
  button("new-path").onclick=()=>mode(tool==="path"?undefined:"path");
  button("new-point").onclick=()=>mode(tool==="junction"?undefined:"junction");
  button("curve").onclick=()=>{
    mode(tool==="curve"?undefined:"curve");
    if (tool==="curve" && selected && "index" in selected) beginCurve(selected.index,1);
  };
  function beginCurve(index:number,replace:number) {
    const points=route(path),a=points[index],b=points[index+1];
    const control:Vector=replace ? [...b] : [(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
    bend={index,replace,control,count};refresh();
  }
  button("undo-taxi").onclick=()=>restore(undo,redo);
  button("redo-taxi").onclick=()=>restore(redo,undo);
  button("apply-taxi").onclick=()=>{
    saving=true;panel.inert=true;apply(layout);
  };
  function element<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:K,text="") {
    const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
  }
  function action(parent:HTMLElement,text:string,fn:()=>void) {
    const b=element(parent,"button",text);b.onclick=fn;return b;
  }
  function select(label:string,names:string[],value:string,choose:(s:string)=>void,labels?:string[]) {
    const el=element(element(body,"label",label),"select");
    for (const [i,name] of names.entries()) el.add(new Option(labels?.[i]??name,name));
    el.value=value;
    el.onchange=()=>choose(el.value);
    return el;
  }
  function number(parent:HTMLElement,label:string,value:number,set:(n:number)=>void) {
    const input=element(element(parent,"label",label),"input");
    input.type="number";input.step="any";input.value=String(value);
    input.onchange=()=>{
      if (Number.isFinite(input.valueAsNumber)) change(()=>set(input.valueAsNumber));
      else input.value=String(value);
    };
  }
  function choosePath(p:TaxiPath) {
    path=p;selected=undefined;mode();
  }
  function choose(h:Handle) {
    selected=h;refresh();
  }
  function remove() {
    if (!selected || !("index" in selected)) return;
    const i=selected.index;
    change(()=>{path.waypoints.splice(i,1);selected=undefined;});
  }
  function inspect(handle:Handle) {
    const xyz=point(handle),n="node" in handle && node(handle.node);
    if ("node" in handle) {
      const keys=Object.keys(n.positions);
      select("Point",keys,handle.key,k=>choose({node:n.name,key:k as TaxiKey}));
    }
    const row=element(body,"div");row.className="taxi-xyz";
    xyz.forEach((v,i)=>number(row,"XYZ"[i],v,num=>xyz[i]=num));
    if (n) {
      if (n.rotation!==undefined) number(body,/^elevator/i.test(n.name)?"Spawn rotation °":"Rotation °",n.rotation,v=>n.rotation=v);
      const paths=layout.paths.filter(p=>p.from===n.name || p.to===n.name);
      if (raised.has(n.name.toLowerCase())) element(body,"p","Departure uses the raised elevator position. Changes to its ride point take effect after Apply.");
      element(body,"h3","Connected paths · "+paths.length);
      for (const p of paths) action(body,p.name+" · "+p.from+" → "+p.to,()=>choosePath(p)).className="taxi-link";
    } else action(body,"Delete waypoint",remove);
  }
  function trace(from:string,to:string) {
    const legs=taxiRoute(from,to,layout.paths,p=>p,name=>/^TaxiPoint/i.test(name))??[];
    trip={from,to,legs};path=undefined;selected=undefined;
    refresh();body.scrollTop=0;fit();
  }
  function showTrip(names:string[]) {
    const {from,to,legs}=trip;
    select("From",names.filter(n=>n!==to),from,n=>trace(n,to));
    select("To",names.filter(n=>n!==from),to,n=>trace(from,n));
    const actions=element(body,"div");actions.className="taxi-flags";
    action(actions,"Reverse",()=>trace(to,from));
    action(actions,"All paths",()=>{mode();fit(true);});
    if(!legs.length) {
      element(body,"h3","No directed route");
      element(body,"p","Check the From and To stations on each path. Only taxi points can connect two legs.");
      return;
    }
    const distance=legs.reduce((total,leg)=>{
      const pts=route(leg);
      return total+pts.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p[0]-pts[i][0],p[2]-pts[i][2]),0);
    },0);
    const count=legs.reduce((total,p)=>total+p.waypoints.length,0);
    element(body,"h3",legs.length+(legs.length===1?" path":" paths")+" · "+count+(count===1?" waypoint":" waypoints")+" · "+Math.round(distance*metresPerUnit)+" m");
    const list=element(body,"div");list.className="taxi-list";
    for(const leg of legs) {
      const link=action(list,leg.name+"  ·  "+leg.from+" → "+leg.to,()=>{choosePath(leg);fit();});
      link.title="Edit "+leg.name;
    }
    element(body,"p","This trace uses the fewest paths. Check aircraft restrictions and deck clearance separately.");
  }
  function refresh() {
    const scroll=body.scrollTop;
    body.replaceChildren();notice.replaceChildren();
    const dirty=JSON.stringify(layout)!==JSON.stringify(original);
    button("fit-path").disabled=!path && !deck.active && !trip;
    button("curve").disabled=!path;
    button("curve").setAttribute("aria-pressed",String(tool==="curve"));
    button("undo-taxi").disabled=!undo.length;
    button("redo-taxi").disabled=!redo.length;
    button("apply-taxi").disabled=!dirty || !!tool || deck.placing;
    button("close-taxi").textContent=tool || deck.placing?"Cancel":"Close";
    button("new-point").setAttribute("aria-pressed",String(tool==="junction"));
    button("new-path").setAttribute("aria-pressed",String(tool==="path"));
    panel.querySelector("footer span").textContent=dirty?"Unapplied edits":"No changes";
    panel.querySelector(".taxi-tip").textContent=tool==="junction"?"Click to place a shared taxi point · Esc cancels":
      tool ? start ? "Click to add bends · Finish on another endpoint · Esc cancels" : "Select the departure endpoint · Esc cancels" :
      "Drag points to move · Double-click a line to insert · Scroll to zoom · Drag empty space to pan";
    canvas.style.cursor=tool||deck.placing?"crosshair":"grab";
    body.inert=!!tool && tool!=="curve";
    deck.render();
    if (deck.active) {body.scrollTop=scroll;paint();return;}
    if (tool==="curve") {
      panel.querySelector(".taxi-tip").textContent=bend?"Drag the gold handle to shape the bend · Esc cancels":"Click a straight leg or a waypoint to round a corner";
      element(body,"h3","Curve · "+path.name);
      if (bend) {
        const draft=bend;
        element(body,"p",bend.replace?"Replace waypoint "+(bend.index+1)+" with a smooth turn.":"Add a bend to leg "+(bend.index+1)+".");
        const slider=element(body,"input"),label=element(body,"p","Waypoints · "+count);
        slider.type="range";slider.min="1";slider.max="32";slider.value=String(count);slider.setAttribute("aria-label","Waypoints");
        slider.oninput=()=>{count=draft.count=slider.valueAsNumber;label.textContent="Waypoints · "+count;paint();};
        action(body,"Insert curve",()=>change(()=>{
          path.waypoints.splice(draft.index,draft.replace,...curvePoints(route(path),draft));
          selected={path:path.name,index:draft.index};bend=tool=undefined;
        }));
        action(body,"Pick another leg",()=>mode("curve"));
      } else element(body,"p","Click a line to bend it, or choose an existing waypoint to round the corner between its neighbours.");
      paint();return;
    }
    const names=layout.nodes.map(n=>n.name);
    if(trip) {
      button("fit-path").textContent="Fit route";
      panel.querySelector(".taxi-tip").textContent="Select a leg to edit it · Scroll to zoom · Drag to pan";
      element(body,"h3","Trace route");showTrip(names);paint();return;
    }
    const summary=element(body,"div");summary.className="taxi-flags";
    element(summary,"h3",layout.paths.length+" paths · "+layout.paths.reduce((a,b)=>a+b.waypoints.length,0)+" waypoints");
    if(!tool&&layout.paths.length&&names.length>1)action(summary,"Trace route",()=>{
      const from=path?.from??names.find(n=>/^elevator/i.test(n))??layout.paths[0].from;
      const to=path?.to??names.find(n=>/^launchpoint/i.test(n)&&n!==from);
      trace(from,to&&to!==from?to:names.find(n=>n!==from));
    });
    if (layout.paths.length) select("Path",["",...layout.paths.map(p=>p.name)],path?.name??"",
      s=>{choosePath(layout.paths.find(p=>p.name===s));if (!s) fit(true);},
      ["All paths",...layout.paths.map(p=>p.name+" · "+p.from+" → "+p.to)]);
    if (!path && layout.paths.length) {
      const list=element(body,"div");list.className="taxi-list";
      for (const p of layout.paths) action(list,p.name.replace(/^TaxiPath/i,"")+"   "+p.from+" → "+p.to,()=>choosePath(p));
    }
    if (path) {
      for (const id of ["from","to"] as const) {
        const other=id==="from"?path.to:path.from;
        select(id==="from"?"From":"To",names.filter(name=>name!==other),path[id],s=>change(()=>{path[id]=s;selected=undefined;}));
      }
      const flags=element(body,"div");flags.className="taxi-flags";
      for (const [id,title] of [["slow","Slow"],["backwards","Backwards"],["queue","Queue"]] as const) {
        const label=element(flags,"label",title),check=document.createElement("input");label.prepend(check);
        check.type="checkbox";check.checked=path[id];check.onchange=()=>change(()=>path[id]=check.checked);
      }
      if (path.queue) number(body,"Clearance",path.clearance,v=>path.clearance=v);
      element(body,"h3","Waypoints · "+path.waypoints.length);
      const list=element(body,"div");list.className="taxi-list";
      function row(text:string,h:Handle) {
        const b=action(list,text,()=>choose(h));
        b.setAttribute("aria-pressed",String(JSON.stringify(selected)===JSON.stringify(h)));
        return b;
      }
      row(path.from,{node:path.from,key:primary(node(path.from))});
      path.waypoints.forEach((p,index)=>pointRow(row("",{path:path.name,index}),index,p));
      row(path.to,{node:path.to,key:primary(node(path.to),true)});
      list.scrollTop=listScroll;
      const current=list.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (current && (current.offsetTop<list.scrollTop || current.offsetTop+current.offsetHeight>list.scrollTop+list.clientHeight))
        list.scrollTop=current.offsetTop-list.clientHeight/2;
      list.onscroll=()=>listScroll=list.scrollTop;
      const fromSelected=selected && "node" in selected && selected.node===path.from;
      action(body,(fromSelected || selected && "index" in selected) ? "+ Insert after selection" : "+ Insert before destination",()=>{
        const i=fromSelected ? 0 : selected && "index" in selected ? selected.index+1 : path.waypoints.length;
        const points=route(path);
        insert(i,points[i].map((v,j)=>(v+points[i+1][j])/2) as Vector);
      });
    }
    element(body,"h3","Endpoint or waypoint");
    select("Endpoint",["",...names],selected && "node" in selected ? selected.node : "",
      name=>choose(name?{node:name,key:primary(node(name))}:undefined),["Select a point…",...names]);
    if (selected) {
      if ("index" in selected) element(body,"strong","Waypoint "+(selected.index+1));
      inspect(selected);
    }
    body.scrollTop=scroll;paint();
  }
  let listScroll=0;
  function rounded(p:Vector) {return p.map(v=>Number(v.toFixed(6))) as Vector;}
  function insert(index:number,p:Vector) {
    change(()=>{path.waypoints.splice(index,0,rounded(p));selected={path:path.name,index};});
  }
  function place(h:Handle,x:number,y:number) {
    const end=h && "node" in h ? h.node : undefined;
    if (tool==="junction") {
      const name="TaxiPoint"+(layout.nodes.filter(n=>/^taxipoint/i.test(n.name)).length+(layout.counts.TaxiPoint??0)+1);
      const position=rounded(chart.world(x,y,path?origin(path.from)[1]:0));
      change(()=>{
        layout.nodes.push({name,positions:{Position:position}});
        selected={node:name,key:"Position"};tool=undefined;
      });
    } else if (!start) {
      if (end) {start=end;refresh();}
    } else if (!end) {
      via.push(rounded(chart.world(x,y,origin(start)[1])));paint();
    } else if (start!==end) {
      change(()=>{
        path={name:"TaxiPath"+(layout.paths.length+1),from:start,to:end,waypoints:via,slow:false,backwards:false,queue:false,clearance:0};
        layout.paths.push(path);selected=undefined;start=tool=undefined;via=[];
      });
    }
  }
  let drag:{x:number;y:number;handle?:Handle;before:string;id:number;bend?:Bend;turn?:boolean};
  canvas.onpointerdown=e=>{
    if (drag || e.button>1) return;
    const x=e.clientX,y=e.clientY,h=chart.hit(x,y);
    if (deck.active) {
      if (e.button===0 && deck.placing) {deck.place(chart.world(x,y));return;}
      const turn=e.button===0 && chart.onHeading(x,y);
      if (e.button===0 && h && !turn) deck.pick(h);
      canvas.setPointerCapture(e.pointerId);
      drag={x,y,handle:e.button===0?h:undefined,turn,before:snapshot(),id:e.pointerId};
      return;
    }
    if (tool==="curve" && e.button===0) {
      if (!bend) {
        if (h && "index" in h) beginCurve(h.index,1);
        else {
          const edge=chart.segment(x,y);
          if (!edge) return;
          path=layout.paths.find(p=>p.name===edge.path);selected=undefined;
          beginCurve(edge.index,0);
        }
        return;
      }
      canvas.setPointerCapture(e.pointerId);
      drag={x,y,bend,before:snapshot(),id:e.pointerId};
      return;
    }
    if (tool && e.button===0) {place(h,x,y);return;}
    if (h && e.button===0) choose(h);
    else if (e.button===0) {
      const segment=chart.segment(x,y);
      if (segment && segment.path!==path?.name) choosePath(layout.paths.find(p=>p.name===segment.path));
    }
    canvas.setPointerCapture(e.pointerId);
    drag={x,y,handle:e.button===0?h:undefined,before:snapshot(),id:e.pointerId};
  };
  canvas.onpointermove=e=>{
    const x=e.clientX,y=e.clientY;
    if (!drag) {
      canvas.style.cursor=deck.placing?"crosshair":chart.onHeading(x,y)?"alias":chart.hit(x,y)?"move":tool?"crosshair":chart.segment(x,y)?"pointer":"grab";
      return;
    }
    if (drag.id!==e.pointerId || !e.buttons) return;
    const dx=x-drag.x,dy=y-drag.y;
    if (deck.active && (drag.handle || drag.turn)) {
      deck.move(chart.world(drag.x,drag.y),chart.world(x,y),drag.turn);
    } else if (drag.handle || drag.bend) {
      const p=drag.bend?.control??point(drag.handle),a=chart.world(drag.x,drag.y),b=chart.world(x,y);
      p[0]=Number((p[0]+b[0]-a[0]).toFixed(6));
      p[2]=Number((p[2]+b[2]-a[2]).toFixed(6));
    } else chart.pan(dx,dy);
    drag.x=x;drag.y=y;paint();
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if (!drag || e.pointerId!==drag.id) return;
    if (drag.before!==snapshot()) record(drag.before);
    drag=undefined;refresh();
  };
  canvas.ondblclick=e=>{
    if (tool || chart.hit(e.clientX,e.clientY)) return;
    const edge=chart.segment(e.clientX,e.clientY);
    if (deck.active) {if (edge && !deck.placing) deck.place(edge.p,edge.index+1);return;}
    if (edge && edge.path===path?.name) insert(edge.index,edge.p);
  };
  canvas.onwheel=e=>{
    e.preventDefault();
    chart.zoom(e.clientX,e.clientY,Math.exp(Math.max(-1,Math.min(1,-e.deltaY*.0015))));paint();
  };
  window.addEventListener("keydown",e=>{
    if (e.target instanceof Element && e.target.closest("#taxi nav") && ["Home","End","ArrowLeft","ArrowRight"].includes(e.key)) return;
    e.stopImmediatePropagation();
    if (saving || drag || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key==="Escape") cancel();
    else if ((e.ctrlKey||e.metaKey) && ["z","y"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.shiftKey || e.key.toLowerCase()==="y") restore(redo,undo);
      else restore(undo,redo);
    } else if (e.key==="Delete" && !tool && !deck.active) remove();
    else if (e.key.toLowerCase()==="f" && !e.ctrlKey && !e.metaKey) fit();
  },{capture:true,signal:signal.signal});
  window.addEventListener("resize",paint,{signal:signal.signal});
  const focused=layout.nodes.find(n=>n.name.toLowerCase()===focus);
  if (focused) selected={node:focused.name,key:primary(focused)};
  refresh();fit(true);canvas.focus();
  return {render:chart.render,result(error?:string) {
    if (!error) {close();return;}
    panel.inert=false;saving=false;notice.textContent=error;
  }};
}
