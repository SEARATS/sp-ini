import {Mesh,Raycaster,Vector2,type Camera,type Object3D} from "three";
import {previewLayer} from "./preview-display";

type Item={id:string;mesh:string;donor:string};
export function kitDrop(canvas:HTMLCanvasElement,camera:Camera,root:()=>Object3D,
  version:()=>number,busy:()=>boolean,post:(message:object)=>void) {
  const panel=document.querySelector<HTMLDetailsElement>("#my-kit");
  if (!panel) return;
  const list=panel.querySelector("div"),label=panel.querySelector("summary"),note=panel.querySelector("small");
  const ray=new Raycaster();
  ray.layers.set(previewLayer.mesh);
  let selected:string,drag:{x:number;y:number;pointer:number};
  function pick(id?:string) {
    selected=id;
    for (const row of list.querySelectorAll("button")) row.setAttribute("aria-pressed",String(row.dataset.id===id));
    canvas.classList.toggle("placing",!!id);
    note.textContent=id?"Click the model to place · Esc to cancel":"Drag onto the model or choose a part";
  }
  function place(id:string,e:MouseEvent) {
    const model=root();
    if (!model || busy()) { note.textContent="Finish pending edits and wait for the preview.";return; }
    const r=canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
    const surfaces:Mesh[]=[];
    model.traverseVisible(node=>{
      if (node instanceof Mesh && node.userData.partId && !node.userData.previewRole && node.material.visible!==false)
        surfaces.push(node);
    });
    const hit=ray.intersectObjects(surfaces,false)[0];
    if (!hit) {note.textContent="Choose a visible model surface.";return;}
    const p=model.worldToLocal(hit.point);
    pick();
    note.textContent="Adding to INI…";
    post({type:"insertKit",version:version(),id,point:[-p.x,p.y,p.z]});
  }
  canvas.addEventListener("pointerdown",e=>{
    if (!selected || e.button!==0) return;
    e.preventDefault();e.stopImmediatePropagation();place(selected,e);
  },true);
  window.addEventListener("keydown",e=>{
    if((selected || drag) && e.key==="Escape"){drag=undefined;pick();e.preventDefault();e.stopImmediatePropagation();}
  },true);
  panel.ontoggle=()=>{if (!panel.open) pick();};
  return (items:Item[],enabled:boolean,missing:number)=>{
    panel.hidden=!enabled;
    pick();
    label.textContent="My kit ("+items.length+")";
    list.replaceChildren();
    for(const item of items) {
      const row=document.createElement("button");
      row.dataset.id=item.id;row.textContent=item.mesh;
      row.title=item.mesh+" · "+item.donor;
      row.onpointerdown=e=>{
        if (e.button!==0 || !e.isPrimary) return;
        row.setPointerCapture(e.pointerId);
        drag={x:e.clientX,y:e.clientY,pointer:e.pointerId};
      };
      row.onpointermove=e=>{
        if (drag?.pointer===e.pointerId && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4 && selected!==item.id)
          pick(item.id);
      };
      row.onlostpointercapture=()=>{drag=undefined;};
      row.onpointerup=e=>{
        if (drag?.pointer!==e.pointerId) return;
        const moved=Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4;
        drag=undefined;
        if (!moved) pick(selected===item.id?undefined:item.id);
        else if (document.elementFromPoint(e.clientX,e.clientY)===canvas) place(item.id,e);
        else pick();
      };
      row.onclick=e=>{if (!e.detail) pick(selected===item.id?undefined:item.id);};
      list.append(row);
    }
    if(missing) note.textContent="Open Mesh Browser to refresh saved references.";
    else if(!items.length) note.textContent="Save parts in the Kitbash Mesh Browser.";
  };
}
