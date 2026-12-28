import {OrthographicCamera,Vector3,type Object3D,type Scene,type WebGLRenderer} from "three";
import type {Vector} from "./entity-model";
import type {TaxiLayout,TaxiNode,TaxiPath,TaxiKey} from "./taxiways";

export type Handle={node:string;key:TaxiKey} | {path:string;index:number};
export interface Bend {index:number;replace:number;control:Vector;count:number}
// A quadratic Bézier can round an existing corner (control = old waypoint)
// or bend a straight leg. Endpoints stay owned by their original sections.
export function curvePoints(points:Vector[],bend:Bend):Vector[] {
  const a=points[bend.index],b=points[bend.index+1+bend.replace];
  return Array.from({length:bend.count},(_,i)=>{
    const t=(i+1)/(bend.count+1),s=1-t;
    return a.map((v,k)=>Number((s*s*v+2*t*s*bend.control[k]+t*t*b[k]).toFixed(6))) as Vector;
  });
}
export function primary(node:TaxiNode,arrival=false):TaxiKey {
  if (!/^elevator/i.test(node.name)) return "Position";
  if (arrival && node.positions.RecoveryPosition) return "RecoveryPosition";
  return node.positions.RidePosition ? "RidePosition" : "SpawnPosition";
}

export function taxiChart(canvas:HTMLCanvasElement,redraw:()=>void) {
  const ctx=canvas.getContext("2d"),camera=new OrthographicCamera();
  let cx=0,cz=0,scale=1;
  const w=()=>canvas.clientWidth,h=()=>canvas.clientHeight;
  const x=(p:Vector)=>w()/2+(p[0]-cx)*scale,y=(p:Vector)=>h()/2-(p[2]-cz)*scale;
  const world=(u:number,v:number,height=0):Vector=>[cx+(u-w()/2)/scale,height,cz-(v-h()/2)/scale];
  let hits:{handle:Handle;p:Vector}[]=[],lines:{path:string;index:number;a:Vector;b:Vector}[]=[];
  function fit(points:Vector[]) {
    if (!points.length) return;
    const xs=points.map(p=>p[0]),zs=points.map(p=>p[2]);
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.max(...zs),bottom=Math.min(...zs);
    cx=(left+right)/2;cz=(top+bottom)/2;
    scale=Math.max(.01,Math.min(Math.max(60,w()-112)/Math.max(.1,right-left),Math.max(60,h()-144)/Math.max(.1,top-bottom)));
  }
  function zoom(u:number,v:number,factor:number) {
    const a=world(u,v);
    scale=Math.min(50000,Math.max(.01,scale*factor));
    const b=world(u,v);
    cx+=a[0]-b[0];cz+=a[2]-b[2];
  }
  // The viewer mirrors INI X. Looking down local Y with +Z up restores
  // screen-right +X. The renderer also covers the area under the inspector.
  function render(renderer:WebGLRenderer,scene:Scene,root:Object3D) {
    if (!root || !w() || !h()) return;
    root.updateWorldMatrix(true,false);
    const width=renderer.domElement.clientWidth,height=renderer.domElement.clientHeight;
    const size=new Vector3().setFromMatrixScale(root.matrixWorld);
    camera.left=-w()/2/scale*size.x;
    camera.right=(width-w()/2)/scale*size.x;
    camera.top=h()/2/scale*size.z;
    camera.bottom=(h()/2-height)/scale*size.z;
    const target=root.localToWorld(new Vector3(-cx,0,cz));
    camera.up.set(0,0,1).transformDirection(root.matrixWorld);
    const distance=Math.max(1000,100*size.y);
    camera.position.set(0,1,0).transformDirection(root.matrixWorld).multiplyScalar(distance).add(target);
    camera.far=distance*2;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
  }
  function hit(u:number,v:number) {
    let distance=10,handle:Handle;
    for (const item of hits) {
      const d=Math.hypot(x(item.p)-u,y(item.p)-v);
      if (d<=distance) {distance=d;handle=item.handle;}
    }
    return handle;
  }
  function segment(u:number,v:number) {
    let distance=8,best:{path:string;index:number;p:Vector};
    for (const {path,index,a,b} of lines) {
      const dx=x(b)-x(a),dy=y(b)-y(a);
      const t=Math.max(0,Math.min(1,((u-x(a))*dx+(v-y(a))*dy)/(dx*dx+dy*dy||1)));
      const d=Math.hypot(x(a)+t*dx-u,y(a)+t*dy-v);
      if (d<=distance) {
        distance=d;
        best={path,index,p:world(x(a)+t*dx,y(a)+t*dy,a[1]+(b[1]-a[1])*t)};
      }
    }
    return best;
  }
  function paint(layout:TaxiLayout,path:TaxiPath,selected:Handle,route:(p:TaxiPath)=>Vector[],pending:Vector[],bend?:Bend) {
    const ratio=devicePixelRatio||1;
    if (canvas.width!==Math.round(w()*ratio)) canvas.width=Math.round(w()*ratio);
    if (canvas.height!==Math.round(h()*ratio)) canvas.height=Math.round(h()*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,w(),h());
    ctx.fillStyle="rgba(6,16,25,.42)";ctx.fillRect(0,0,w(),h());
    ctx.font="12px "+getComputedStyle(document.body).fontFamily;
    ctx.lineCap="round";ctx.lineJoin="round";
    hits=[];lines=[];
    const dark="#0c1b26",bright="#62e5ff",gold="#ffcd63";
    function stroke(a:Vector,b:Vector,color:string,width:number) {
      ctx.beginPath();ctx.moveTo(x(a),y(a));ctx.lineTo(x(b),y(b));
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
    }
    function trace(points:Vector[],current:boolean,name?:string) {
      for (let i=1;i<points.length;i++) {
        const a=points[i-1],b=points[i];
        if (name) lines.push({path:name,index:i-1,a,b});
        if (current) stroke(a,b,dark,5);
        stroke(a,b,current?bright:"#b8d4e38c",current?2.5:1.5);
        if (!current || Math.hypot(x(a)-x(b),y(a)-y(b))<38) continue;
        ctx.save();ctx.translate((x(a)+x(b))/2,(y(a)+y(b))/2);ctx.rotate(Math.atan2(y(b)-y(a),x(b)-x(a)));
        ctx.beginPath();ctx.moveTo(-5,-5);ctx.lineTo(2,0);ctx.lineTo(-5,5);
        ctx.strokeStyle=bright;ctx.lineWidth=2;ctx.stroke();ctx.restore();
      }
    }
    for (const p of layout.paths) if (p!==path) trace(route(p),false,p.name);
    if (path) trace(route(path),!bend,path.name);
    const labels:{x:number;y:number;right:number}[]=[];
    function dot(p:Vector,handle:Handle,label:string,color:string,on:boolean) {
      if (x(p)<-10 || y(p)<-10 || x(p)>w()+10 || y(p)>h()+10) return;
      if (handle) hits.push({handle,p});
      ctx.beginPath();ctx.arc(x(p),y(p),on?7:5,0,2*Math.PI);
      ctx.fillStyle=on?gold:color;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle=dark;ctx.stroke();
      if (!label) return;
      const width=ctx.measureText(label).width;
      const left=x(p)+width+14>w()?x(p)-width-9:x(p)+9;
      const baseline=[y(p)-10,y(p)+20].find(v=>v>12 && v<h()-3 &&
        !labels.some(l=>l.x<left+width+5 && l.right>left-5 && Math.abs(v-l.y)<17));
      if (baseline===undefined) return;
      labels.push({x:left,y:baseline,right:left+width});
      ctx.lineWidth=4;ctx.strokeText(label,left,baseline);
      ctx.fillStyle=on?gold:"#fff";ctx.fillText(label,left,baseline);
    }
    const focused=selected && "node" in selected ? selected : undefined;
    for (const node of layout.nodes) {
      const active=focused?.node===node.name;
      const key=primary(node,path?.to===node.name),p=node.positions[key];
      const related=active || path?.from===node.name || path?.to===node.name;
      if (related) for (const [other,v] of Object.entries(node.positions)) {
        if (other===key) continue;
        ctx.setLineDash([4,4]);stroke(p,v,"#e4b772",1.5);ctx.setLineDash([]);
        dot(v,{node:node.name,key:other as TaxiKey},other,"#e4b772",active && other===focused.key);
      }
      dot(p,{node:node.name,key},related || !path ? node.name : "","#91e6b7",active && key===focused.key);
    }
    path?.waypoints.forEach((p,index)=>dot(p,{path:path.name,index},bend?"":String(index+1),bright,
      selected && "path" in selected && selected.index===index));
    if (bend) {
      const points=route(path),a=points[bend.index],b=points[bend.index+1+bend.replace];
      const curve=curvePoints(points,bend);
      ctx.setLineDash([5,5]);
      stroke(a,bend.control,gold,1.5);stroke(bend.control,b,gold,1.5);
      ctx.setLineDash([]);
      trace([a,...curve,b],true);
      for (const p of curve) dot(p,undefined,"",bright,false);
      dot(bend.control,undefined,"Drag bend",gold,true);
    }
    trace(pending,true);
    for (const p of pending) dot(p,undefined,"",gold,false);
    redraw();
  }
  return {world,fit,zoom,render,hit,segment,paint,pan(dx:number,dy:number) {cx-=dx/scale;cz+=dy/scale;}};
}
