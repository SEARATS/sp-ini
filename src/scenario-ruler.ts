import {geo,type Point} from "./scenario";
import type {Chart} from "./scenario-map";
import {circle,destination,measure} from "./scenario-placement";
import {el} from "./scenario-toolkit";

const bearing=(n:number)=>(Math.round(n*10)/10%360).toFixed(1).padStart(5,"0")+"°T";
type ScreenPoint=ReturnType<Chart["project"]>;
type Box={left:number;top:number;width:number;height:number};

// Offset perpendicular to the projected segment. Try the opposite side when
// the first position would cover the other measurement or leave the chart.
function place(label:HTMLElement,anchor:ScreenPoint,a:ScreenPoint,b:ScreenPoint,
    right:number,bottom:number,other?:Box):Box {
  const width=label.offsetWidth,height=label.offsetHeight;
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
  const nx=len?dy/len:0,ny=len?-dx/len:-1;
  const gap=(Math.abs(nx)*width+Math.abs(ny)*height)/2+9;
  function candidate(sign:number) {
    const x=anchor.x+sign*nx*gap-width/2,y=anchor.y+sign*ny*gap-height/2;
    const left=Math.max(4,Math.min(x,right-width-4)),top=Math.max(4,Math.min(y,bottom-height-4));
    const overlap=other&&left<other.left+other.width+3&&left+width+3>other.left&&
      top<other.top+other.height+3&&top+height+3>other.top;
    return {left,top,width,height,cost:Math.hypot(x-left,y-top)+(overlap?500:0)};
  }
  const first=candidate(1),second=candidate(-1);
  const box=first.cost<=second.cost?first:second;
  label.style.transform="translate("+Math.round(box.left)+"px,"+Math.round(box.top)+"px)";
  return box;
}

// The chart owns both measurements. No unit selection, mission edit or
// workbench change is needed to measure while another tool is open.
export function chartRuler(map:Chart,canvas:HTMLCanvasElement,redraw:()=>void) {
  const bar=el("div",canvas.parentElement,"","map-ruler");
  bar.role="group";bar.ariaLabel="Map measurements";
  function tool(name:string,icon:string,color:string) {
    const button=el("button",bar);
    button.ariaLabel=name;button.title=name+" · Click two points or drag";
    button.setAttribute("aria-pressed","false");
    el("span",button,"","codicon codicon-"+icon);
    const label=el("div",canvas.parentElement,"","ruler-label");
    label.style.color=color;label.hidden=true;
    const text=el("span",label),x=el("button",label);
    el("span",x,"","codicon codicon-close");
    x.ariaLabel=x.title="Close "+name.toLowerCase();
    const item={button,label,text,color,a:undefined as Point,b:undefined as Point};
    button.onclick=()=>enabled.includes(item)?close(item):start(item);
    x.onclick=()=>close(item);
    return item;
  }
  const line=tool("Line","symbol-ruler","#78f4d5"),ring=tool("Circle","circle-large-outline","#ffd282");
  type Item=typeof line;
  const enabled:Item[]=[];
  let drag:{item:Item;id:number;end:"a"|"b";first:boolean;x:number;y:number;previous:Point};
  let preview:Point;
  const pending=()=>enabled.findLast(item=>!item.b);
  function state() {
    preview=undefined;
    canvas.classList.toggle("measuring",!!pending());
    canvas.classList.remove("ruler-handle");
    redraw();
  }
  function start(item:Item,from?:Point) {
    if(enabled.includes(item))close(item);
    enabled.push(item);item.a=from;item.b=undefined;
    item.button.setAttribute("aria-pressed","true");
    canvas.focus({preventScroll:true});state();
  }
  function close(item:Item) {
    if(drag?.item===item)drag=undefined;
    enabled.splice(enabled.indexOf(item),1);
    item.button.setAttribute("aria-pressed","false");
    item.label.hidden=true;state();
  }
  window.addEventListener("keydown",e=>{
    if(!enabled.length||e.key!=="Escape")return;
    e.preventDefault();e.stopImmediatePropagation();close(pending()??enabled.at(-1));
  },true);

  function hit(x:number,y:number) {
    let best=13,found:{item:Item;end:"a"|"b"};
    for(const item of enabled)for(const end of ["a","b"] as const) {
      if(!item[end])continue;
      const pt=map.project(item[end]),d=Math.hypot(x-pt.x,y-pt.y);
      if(!pt.hidden&&d<=best){best=d;found={item,end};}
    }
    return found;
  }
  function down(e:PointerEvent,p:Point) {
    if(!enabled.length||e.button!==0)return false;
    const next=pending(),point=next?{item:next,end:"b" as const}:hit(e.offsetX,e.offsetY);
    if(!point)return false;
    if(!p||drag)return true;
    const {item,end}=point,first=!item.a;
    drag={id:e.pointerId,item,end,first,x:e.offsetX,y:e.offsetY,previous:item[end]};
    if(first)item.a=p;
    else if(next)item.b=p;
    canvas.setPointerCapture(e.pointerId);
    state();return true;
  }
  function move(e:PointerEvent,p:Point) {
    if(!enabled.length)return false;
    const x=e.offsetX,y=e.offsetY;
    if(drag) {
      const {item,end,first}=drag;
      if(p&&drag.id===e.pointerId&&(!first||item.b||Math.hypot(x-drag.x,y-drag.y)>4)) {
        item[end]=p;redraw();
      }
      return true;
    }
    const next=pending(),handle=!next&&hit(x,y);
    canvas.classList.toggle("ruler-handle",!!handle);
    if(next?.a){preview=p;redraw();}
    return !!next||!!handle;
  }
  function release(e:PointerEvent) {
    if(!drag||e.pointerId!==drag.id)return false;
    if(e.type==="pointercancel") {
      const {item,end,first,previous}=drag;
      if(first)item.a=item.b=undefined;
      else item[end]=previous;
    }
    drag=undefined;state();return true;
  }
  function paint(right:number) {
    if(!enabled.length)return;
    const c=canvas.getContext("2d");
    c.save();c.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
    let other:Box;
    for(const item of enabled) {
      const {a,label,text,color}=item;
      if(!a){label.hidden=true;continue;}
      const b=item.b??(item===pending()?preview:undefined);
      const q=b&&measure(a,b);
      const start=map.project(a),end=b?map.project(b):start;
      c.setLineDash([]);
      if(q) {
        if(item===ring) {
          c.beginPath();map.trace(c,circle(a,q.range));
          c.strokeStyle=color;c.lineWidth=1.5;c.stroke();c.setLineDash([5,4]);
        }
        c.beginPath();map.trace(c,[a,b]);
        c.lineWidth=3.5;c.strokeStyle="#06182799";c.stroke();
        c.lineWidth=1.6;c.strokeStyle=color;c.stroke();
      }
      c.setLineDash([]);
      for(const p of b?[start,end]:[start]) {
        if(p.hidden)continue;
        c.beginPath();c.arc(p.x,p.y,4.5,0,2*Math.PI);
        c.fillStyle="#102737";c.fill();c.strokeStyle=color;c.lineWidth=2;c.stroke();
      }
      // Geographic midpoint follows the great circle, even across the date line.
      const mid=q?map.project(destination(a,q.range/2,q.bearing)):start;
      const anchor=[mid,start,end].find(p=>!p.hidden&&p.x>=0&&p.y>=0&&p.x<=right&&p.y<=map.height);
      label.hidden=!anchor;
      if(!anchor)continue;
      const value=!q?"Pick end":item===ring?"R "+q.range.toFixed(2)+" NM":q.range.toFixed(2)+" NM · "+bearing(q.bearing);
      if(text.textContent!==value)text.textContent=value;
      text.title=q?(q.range*1.852).toFixed(2)+" km · "+bearing(q.bearing)+" · Reverse "+bearing(measure(b,a).bearing)+"\n"+geo(a)+" → "+geo(b):geo(a);
      other=place(label,anchor,start,end,right,map.height,other);
    }
    c.restore();
  }
  return {bar,down,move,release,paint,get active(){return !!enabled.length;},
    line:(from:Point)=>start(line,from),clear:()=>{while(enabled.length)close(enabled.at(-1));}};
}
