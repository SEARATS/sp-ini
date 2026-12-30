import {stationOffset} from "./campaign-waves";
import {stationLimit,type RosterFormation,type rosterScales} from "./roster-formations";
import {destination,rad} from "./scenario-placement";
import type {Point} from "./scenario";

export type GenerationRoster={file:string;recipes:RosterFormation[];scales:ReturnType<typeof rosterScales>;error?:string};
type Read=(key:string)=>string|undefined;

export function slotReason(read:Read){
  if(!/^true$/i.test(read("DynamicGenerationSlot")))return "This unit is not a generation slot.";
  if(!/^(tf2|taskforce2)$/i.test(read("DynamicGenerationRoster")))return "This slot uses another roster.";
  if(+read("DynamicGenerationPointBudget")>0)return "The point budget takes precedence over named formations.";
  if(["MinUnits","MaxUnits"].some(name=>read("DynamicGeneration"+name)!==undefined))
    return "MinUnits or MaxUnits takes precedence even at zero. Remove the count fields to use a formation.";
}

export function generatedStations(recipe:RosterFormation,scale:number) {
  const limit=stationLimit(recipe,scale);
  const stations=recipe.stations.flatMap(s=>{
    const p=stationOffset(s.offset);
    return p&&s.index<=limit?[{...p,...s}]:[];
  });
  return stations.map(s=>{
    const x=s.x-stations[0].x,z=s.z-stations[0].z;
    return {...s,range:Math.hypot(x,z),bearing:Math.atan2(x,z)/rad};
  });
}

type Context={
  current:Read;set:(key:string,value:string)=>void;locked:boolean;
  load:()=>void;title:(id:string)=>string;
  anchor:()=>Point|undefined;heading:()=>number;paint:()=>void;fit:(points:Point[])=>void;
};
const key="DynamicGenerationFormation";
export function generatedFormation(panel:HTMLDetailsElement,t:Context) {
  function add<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:K,text=""){
    const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
  }
  const summary=add(panel,"summary","Generated formation"),body=add(panel,"div");
  summary.title="Preview enemy roster stations at this unit’s position";
  panel.className="generation-slot";
  let roster:GenerationRoster,stations:ReturnType<typeof generatedStations>=[],choice=0,level:string;
  function locations(){
    const a=t.anchor();
    return a?stations.map(s=>destination(a,s.range,s.bearing+t.heading())):[];
  }
  function render(){
    body.replaceChildren();stations=[];t.paint();
    if(!panel.open)return;
    const reason=slotReason(t.current);
    if(reason){add(body,"p",reason);return;}
    if(!roster||roster.error){add(body,"p",roster?.error||"Reading campaign roster…");return;}
    if(!roster.recipes.length){add(body,"p","No formations in "+roster.file);return;}
    const raw=t.current(key)||"",ids=raw.split("|").map(s=>s.trim());
    const header=add(body,"div");
    const pick=add(header,"select");
    pick.ariaLabel="Roster formation";pick.disabled=t.locked;
    pick.add(new Option(ids.length>1?"Replace alternatives…":"Choose a formation…",""));
    for(const f of roster.recipes)pick.add(new Option(f.id,f.id));
    const match=(id:string)=>roster.recipes.find(f=>f.id.toLowerCase()===id.toLowerCase());
    pick.value=ids.length===1?match(ids[0])?.id??"":"";
    pick.onchange=()=>{
      if(!pick.value)return;
      t.set(key,pick.value);choice=0;render();
    };
    const selected=ids.map(match).filter((f):f is RosterFormation=>!!f);
    add(body,"small",roster.file);
    if(ids.length>1||raw&&!selected.length){
      add(body,"p",raw+" · The game can also interpret unrecognized names as unit types. Edit alternatives in Properties.");
      if(selected.length>1){
        const alt=add(body,"select");alt.ariaLabel="Preview alternative";
        for(const f of selected)alt.add(new Option("Preview · "+f.id));
        alt.selectedIndex=Math.min(choice,selected.length-1);
        alt.onchange=()=>{choice=alt.selectedIndex;render();};
      }
    }
    choice=Math.min(choice,Math.max(0,selected.length-1));
    const recipe=selected[choice];
    if(!recipe)return;
    const {levels,initial,fallback}=roster.scales;
    const scale=levels.find(s=>s.id.toLowerCase()===(level??initial)?.toLowerCase());
    const row=add(body,"div");row.className="row";
    if(levels.length){
      const difficulty=add(row,"select");difficulty.ariaLabel="Preview difficulty";
      difficulty.add(new Option("Base multiplier",""));
      for(const s of levels)difficulty.add(new Option(s.label,s.id));
      difficulty.value=scale?.id??"";
      difficulty.onchange=()=>{level=difficulty.value;render();};
    }
    stations=generatedStations(recipe,+(scale?.value??fallback));
    const fit=add(row,"button","Fit stations");fit.onclick=()=>t.fit(locations());fit.disabled=!locations().length;
    add(body,"strong",stations.length+" stations · "+recipe.minimum+" required"+(recipe.nation?" · "+recipe.nation:""));
    for(const s of stations){
      const item=add(body,"div");item.className="generated-station";
      add(item,"b",String(s.index));
      const options=s.types.split("|").filter(Boolean).map(type=>t.title(type.split(",")[0].trim()));
      const label=add(item,"span",options[0]||s.tags||"Any eligible unit");
      label.title=[s.types,s.tags].filter(Boolean).join(" · ");
      if(options.length>1){
        const more=add(item,"button","+"+(options.length-1));
        more.ariaLabel="Station "+s.index+" alternatives";more.title=options.slice(1).join(", ");
        const rest=add(body,"small",more.title);rest.hidden=true;
        more.setAttribute("aria-expanded","false");
        more.onclick=()=>{rest.hidden=!rest.hidden;more.setAttribute("aria-expanded",String(!rest.hidden));};
      }
    }
    add(body,"small","Preview at the authored position and heading. Spawn zones, route headings and available units can change the result.");
  }
  panel.ontoggle=()=>{
    if(panel.open){roster=undefined;t.load();}
    render();
  };
  return {
    receive(data:GenerationRoster){roster=data;render();},
    refresh:render,
    paint(c:CanvasRenderingContext2D,project:(p:Point)=>{x:number;y:number;hidden?:boolean}){
      if(!panel.open||!panel.isConnected||!stations.length)return;
      c.save();c.font="bold 12px sans-serif";c.textAlign="center";c.textBaseline="middle";
      const points=locations().map(project);
      c.strokeStyle="#ffcb71";c.lineWidth=1.5;c.setLineDash([5,4]);
      if(points[0]&&!points[0].hidden)for(const p of points.slice(1))if(!p.hidden){
        c.beginPath();c.moveTo(points[0].x,points[0].y);c.lineTo(p.x,p.y);c.stroke();
      }
      c.setLineDash([]);
      points.forEach(({x,y,hidden},i)=>{
        if(hidden)return;
        c.beginPath();c.arc(x,y,11,0,2*Math.PI);c.fillStyle="#172630";c.fill();c.stroke();
        c.fillStyle="#ffcb71";c.fillText(String(stations[i].index),x,y);
      });
      c.restore();
    }
  };
}
