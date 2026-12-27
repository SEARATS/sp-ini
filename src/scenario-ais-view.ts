import {type Tool,action,el,input,pick,row,toggle} from "./scenario-toolkit";
import {matchHull,civilianRole,type Track} from "./scenario-hulls";
import type {Lane} from "./scenario-traffic";
import type {UnitInfo} from "./scenario-details";

const dims=(ship:{length?:number;beam?:number})=>ship.length?ship.length+(ship.beam?" × "+ship.beam:"")+" m":"size unknown";
const title=(u:UnitInfo)=>[u.title||u.name,u.classification,dims(u)].filter(Boolean).join(" · ");
const stamp=(s:string)=>s.slice(0,16).replace("T"," ");

export function aisPicker(t:Tool,parent:HTMLElement,add:(lane:Lane)=>void,refresh:()=>void){
  const box=el("details",parent);
  el("summary",box,"Import real shipping data");
  const body=el("div",box,"","tool-stack");
  const mode=pick(body,"AIS source",[["recent","NOAA · Latest archived day"],["past","NOAA · Historical date"],["local","Local AIS files…"]]);
  const date=input(body,"UTC day","","date");
  date.min="2015-01-01";date.max=new Date(Date.now()-86400000).toISOString().slice(0,10);
  const note=el("small",body);
  const controls=row(body),load=action(controls,"Find passages",()=>{
    if(mode.value==="past"&&(!date.value||!date.checkValidity())){status.textContent="Choose a past day.";return;}
    mode.disabled=date.disabled=load.disabled=true;
    cancel.hidden=false;results.hidden=true;peek=undefined;refresh();status.textContent="Reading AIS data…";
    t.cancelAis=()=>t.request({type:"ais",cancel:true});
    t.request({type:"ais",local:mode.value==="local",date:mode.value==="past"?date.value:"",point:t.point});
  },"","search");
  const cancel=action(controls,"Cancel",()=>t.cancelAis?.());
  const status=el("small",body),results=el("div",body,"","tool-stack");
  const completed=toggle(results,"Complete passages only",true);
  completed.title="Observed entering or departing, then leaving or stopping within the mission area. Gaps are never joined.";
  const query=input(results,"Filter ships or roles","","search");
  const passage=pick(results,"Passage · UTC",[]);
  const details=el("small",results);
  const hull=pick(results,"Sea Power hull",[]);
  const actions=row(results);
  let peek:Track;
  const preview=action(actions,"Preview",()=>{
    peek=tracks[+passage.value];
    t.map.fit(peek.points);refresh();
  },"","screen-full");
  const choose=action(actions,"Add to group",()=>t.guard(()=>{
    const {points,...ais}=tracks[+passage.value];
    peek=undefined;
    add({ais,source:ais.name+" · "+stamp(ais.start)+" UTC",points,enabled:true,fromStart:true,
      direction:"Forward",types:[hull.value],count:1,spread:0,seed:17});
    box.open=false;
  }),"primary","add");
  let tracks:Track[]=[];
  cancel.hidden=results.hidden=true;
  mode.onchange=()=>{
    date.parentElement.hidden=mode.value!=="past";
    note.textContent=mode.value==="local"?"CSV, CSV.gz or CSV.zst with timestamps, MMSI, position and vessel type. Include length and beam for size matching.":
      "US coastal waters · NOAA / USCG. Streams one published day (~200 MB). Only the date is sent.";
    status.textContent="";results.hidden=true;
    if(peek){peek=undefined;refresh();}
  };
  mode.onchange(new Event("change"));
  function select(){
    const ship=passage.value?tracks[+passage.value]:undefined;
    if(peek){peek=undefined;refresh();}
    preview.disabled=!ship;
    const ships=[...t.catalog.values()].filter(u=>civilianRole(u));
    hull.replaceChildren();
    hull.parentElement.hidden=!ship;
    if(!ship){details.textContent="No matching tracks. Try another filter or include partial passages.";choose.disabled=true;return;}
    const best=matchHull(ship,ships);
    details.textContent=ship.role+" · "+dims(ship)+" · to "+stamp(ship.end)+" UTC · "+(ship.complete?"complete":"partial");
    if(best&&ship.length&&Math.abs(best.length/ship.length-1)>.25)details.textContent+=" · closest class match differs by over 25% in length";
    if(!best)hull.add(new Option("No class match · choose a hull…",""));
    for(const u of ships)hull.add(new Option(title(u),u.name));
    hull.value=best?.name||"";choose.disabled=!hull.value;
  }
  function filter(){
    const search=query.value.toLowerCase();
    passage.replaceChildren();
    tracks.forEach((ship,i)=>{
      if(completed.checked&&!ship.complete||!(ship.name+" "+ship.role+" "+ship.start).toLowerCase().includes(search))return;
      passage.add(new Option(stamp(ship.start)+" · "+ship.name+" · "+ship.role,String(i)));
    });
    select();
  }
  query.oninput=completed.onchange=filter;
  hull.onchange=()=>{choose.disabled=!hull.value;};
  passage.onchange=select;
  t.ais=({data,progress,error})=>{
    if(progress){status.textContent=progress;return;}
    t.cancelAis=undefined;
    cancel.hidden=true;mode.disabled=date.disabled=load.disabled=false;
    status.textContent=error||"";
    if(!data)return;
    tracks=data.tracks;
    status.textContent=data.source+" · "+tracks.filter(s=>s.complete).length+" complete of "+tracks.length+
      " ships · best passage per vessel";
    results.hidden=!tracks.length;query.value="";filter();
  };
  box.ontoggle=()=>{if(!box.open&&peek){peek=undefined;refresh();}};
  return {box,preview:()=>box.hidden?undefined:peek,update:()=>{if(tracks.length)select();}};
}
