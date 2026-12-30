import {stationOffset,type Formation} from "./campaign-waves";
import type {UnitInfo} from "./scenario-details";

// Show the authored station numbers across all difficulties. Unspecified
// positions must stay unset until the author explicitly places a marker.
export function stationOffsets(panel:HTMLDetailsElement,p:Formation,units:Map<string,UnitInfo>) {
  panel.replaceChildren();
  panel.hidden=!p.ships.length;
  if(panel.hidden)return;
  function add<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:K,text="") {
    const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
  }
  const title=add(panel,"summary"),body=add(panel,"div"),chart=add(body,"canvas"),list=add(body,"div");
  chart.width=chart.height=600;
  const ctx=chart.getContext("2d");
  const header=add(list,"div");
  for(const label of ["Station","X (NM)","Z (NM)"])add(header,"small",label);
  const rows=p.ships.map((ship,i)=>{
    const row=add(list,"div"),info=units.get(ship.unit.toLowerCase());
    const name=info?.variants?.[ship.variant.toLowerCase()]||info?.title||ship.unit||"Vessel";
    const sub=info?.kinds.includes("submarine"),flagship=+p.flagship===i+1;
    const select=add(row,"button",(i+1)+"  "+name);
    select.type="button";select.title=name+(flagship?" · Flagship":sub?" · Submarine":"");
    if(flagship)select.className="flagship";
    const parts=ship.offset.split(",");
    const inputs=["X","Z"].map((axis,j)=>{
      const input=add(row,"input");
      input.type="number";input.step="any";input.placeholder="—";input.value=parts[j]??"";
      input.ariaLabel="Station "+(i+1)+" "+axis+" offset (NM)";
      input.disabled=sub&&!ship.offset;
      input.oninput=()=>{
        const [x,z]=inputs.map(n=>n.value);
        ship.offset=x||z?(x||"0")+","+(z||"0"):"";fit();
      };
      return input;
    });
    const clear=add(row,"button");
    clear.type="button";clear.className="codicon codicon-close";
    clear.title=clear.ariaLabel="Clear station "+(i+1)+" offset";
    clear.onclick=()=>{ship.offset="";for(const n of inputs)n.value="";fit();};
    select.onclick=()=>{active=i;paint();};
    row.addEventListener("focusin",()=>{active=i;paint();});
    return {row,ship,inputs,select,clear,movable:!sub&&!flagship};
  });
  let active=rows.findIndex(r=>r.movable),drag=-1,span=0;
  function fit() {
    const far=Math.max(0,...rows.map(({ship})=>{
      const point=stationOffset(ship.offset);
      return point?Math.max(Math.abs(point.x),Math.abs(point.z)):0;
    }));
    span=far?Math.max(.1,far)*1.22:5;paint();
  }
  function marks() {
    return rows.map(({ship})=>{
      const point=stationOffset(ship.offset);
      if(point)return {x:150+point.x/span*130,y:150-point.z/span*130};
    });
  }
  function paint() {
    const points=marks();
    title.textContent="Station offsets · "+points.filter(Boolean).length+" of "+rows.length+" set";
    ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,300,300);
    ctx.font="11px sans-serif";ctx.textAlign="center";ctx.fillStyle="#b7d0de";
    const order=10**Math.floor(Math.log10(span/3));
    const step=order*[1,2,5,10].find(n=>n*order>=span/5);
    for(let i=-Math.floor(span/step);i<=Math.floor(span/step);i++){
      const pos=150+i*step/span*130;
      ctx.strokeStyle=i?"#304d60":"#7699ac";
      ctx.beginPath();ctx.moveTo(pos,20);ctx.lineTo(pos,280);ctx.moveTo(20,pos);ctx.lineTo(280,pos);ctx.stroke();
      ctx.fillText(String(+(i*step).toFixed(4)),pos,294);
      if(i)ctx.fillText(String(+(-i*step).toFixed(4)),14,pos+4);
    }
    ctx.fillText("+Z",150,13);ctx.fillText("+X",289,154);
    ctx.font="bold 11px sans-serif";
    rows.forEach(({row,ship,clear,select},i)=>{
      select.setAttribute("aria-pressed",String(active===i));
      row.classList.toggle("selected",active===i);
      clear.disabled=!ship.offset;
      const point=points[i];if(!point)return;
      const {x,y}=point;
      ctx.beginPath();ctx.arc(x,y,8.5,0,Math.PI*2);
      ctx.fillStyle=+p.flagship===i+1?"#ffcb69":"#77dfef";ctx.fill();
      if(i===active){ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.stroke();ctx.lineWidth=1;}
      ctx.fillStyle="#102333";ctx.fillText(String(i+1),x,y+4);
    });
  }
  const xy=(e:PointerEvent)=>({x:e.offsetX*300/chart.clientWidth,y:e.offsetY*300/chart.clientHeight});
  function place(e:PointerEvent) {
    const {x,y}=xy(e),{inputs,ship}=rows[drag];
    const offset=(d:number)=>String(+(d/130*span).toFixed(3));
    inputs[0].value=offset(x-150);inputs[1].value=offset(150-y);
    ship.offset=inputs[0].value+","+inputs[1].value;paint();
  }
  chart.onpointerdown=e=>{
    if(e.button!==0||drag!==-1)return;
    const {x,y}=xy(e);
    const hit=marks().findLastIndex(pt=>pt&&Math.hypot(pt.x-x,pt.y-y)<12);
    if(hit>=0)active=hit;
    if(active<0)return;
    const row=rows[active].row;
    if(row.offsetTop<list.scrollTop+header.offsetHeight)list.scrollTop=row.offsetTop-header.offsetHeight;
    else if(row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=row.offsetTop+row.offsetHeight-list.clientHeight;
    paint();
    if(!rows[active].movable)return;
    drag=active;chart.setPointerCapture(e.pointerId);
    if(hit<0)place(e);
  };
  chart.onpointermove=e=>{if(drag>=0)place(e);};
  chart.onlostpointercapture=()=>{drag=-1;fit();};
  add(panel,"small","Drag a station or select a ship and click the grid. Gold marks the assigned flagship. Blank offsets stay automatic.");
  fit();
}
