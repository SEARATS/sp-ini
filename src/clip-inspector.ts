import type {EntityPart} from "./entity-model";
import type {clipTimeline} from "./preview-clips";

type Timeline=ReturnType<typeof clipTimeline>;
const number=(n:number)=>String(+n.toFixed(4));
const vector=(v:number[])=>v.map(number).join(", ");

export function clipInspector(root:HTMLElement,jump:(time:number)=>void,frame:(id:string)=>void,open:(id:string)=>void) {
  const rows=root.querySelector<HTMLElement>("#clip-rows");
  const pose=root.querySelector<HTMLElement>("#clip-pose");
  const previous=root.querySelector<HTMLButtonElement>("#clip-prev");
  const next=root.querySelector<HTMLButtonElement>("#clip-next");
  const heading=root.querySelector("#clip-keys summary");
  let times:number[]=[],duration=0,index=0,after=0,selected:HTMLButtonElement;

  function clear() {
    times=[];rows.replaceChildren();pose.replaceChildren();selected=undefined;
  }
  previous.onclick=()=>jump(times[index-1]);
  next.onclick=()=>jump(times[after]);
  function seek(time:number) {
    // Scrubbing may move in either direction. Keep frame updates independent of
    // the number of meshes and avoid rebuilding the rows during playback.
    while(index>0 && times[index-1]>=time-1e-7)index--;
    while(index<times.length && times[index]<time-1e-7)index++;
    const exact=Math.abs(times[index]-time)<1e-7;
    after=index+Number(exact);
    previous.disabled=!index;
    next.disabled=after>=times.length;
    rows.style.setProperty("--playhead",(100*time/duration)+"%");
    if(selected && Math.abs(Number(selected.dataset.time)-time)>1e-7){
      selected.removeAttribute("aria-current");selected=undefined;pose.replaceChildren();
    }
  }
  function load(timeline:Timeline,sync:boolean,parts:EntityPart[]) {
    clear();index=0;duration=timeline.duration;
    const names=new Map(parts.map(p=>[p.id,p.name]));
    const tracks=timeline.keyframes(sync);
    const stops=new Set<number>();
    heading.textContent="Keyframes · "+tracks.length+(tracks.length===1?" track":" tracks");
    for(const track of tracks){
      const row=document.createElement("div"),name=document.createElement("button"),lane=document.createElement("div");
      const label=names.get(track.part)??track.part;
      name.textContent=label;
      name.title=track.label+" · "+label+"\nFrame part · Ctrl/Cmd+click to open its INI";
      name.onclick=e=>e.ctrlKey||e.metaKey?open(track.part):frame(track.part);
      lane.className="key-lane";
      for(const {step,time} of track.keys){
        stops.add(time);
        const marker=document.createElement("button");
        const when=number(time)+" s"+(sync && Math.abs(time-step.time)>1e-7?" ("+number(step.time)+" s in clip)":"");
        const values="Position "+vector(step.position)+"\nRotation "+vector(step.rotation)+"°";
        marker.title=label+" · "+when+"\n"+values;
        marker.setAttribute("aria-label",marker.title);
        marker.dataset.time=String(time);
        marker.style.left=(100*time/duration)+"%";
        marker.onclick=()=>{
          jump(time);
          selected?.removeAttribute("aria-current");
          marker.setAttribute("aria-current","true");selected=marker;
          pose.textContent=marker.title;
        };
        lane.append(marker);
      }
      row.append(name,lane);rows.append(row);
    }
    times=[...stops].sort((a,b)=>a-b);
  }
  return {load,seek,clear};
}
