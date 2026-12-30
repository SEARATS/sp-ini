import {reviewSites,sampleSites,type SiteRow} from "./scenario-site-review";
import type {Point} from "./scenario";
import type {ScenarioMap} from "./scenario-poi";
import type {Bounds} from "./scenario-bounds";

export function siteReview(data:ScenarioMap,visible:Set<string>,bounds:Bounds,heights:(points:Point[])=>Promise<number[]>,
    jump:(row:SiteRow,source:boolean)=>void) {
  function add<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:K,text="",cls="") {
    const el=document.createElement(tag);el.className=cls;el.textContent=text;parent.append(el);return el;
  }
  const dialog=add(document.body,"dialog","","site-review");
  dialog.ariaLabel="Review points of interest";
  const top=add(dialog,"div","","row");
  add(top,"strong","Review points of interest");
  const close=add(top,"button","","codicon codicon-close");
  close.title=close.ariaLabel="Close";close.onclick=()=>dialog.close();
  const controls=add(dialog,"div","","row");
  const scope=add(controls,"select"),kind=add(controls,"select"),search=add(controls,"input");
  kind.ariaLabel="Site type";kind.add(new Option("All types",""));
  const kinds=new Set(data.layers.flatMap(l=>l.points.flatMap(p=>p.kinds)));
  for(const k of [...kinds].sort())kind.add(new Option(k,k));
  scope.ariaLabel="Layers";
  for(const text of ["Visible layers","All loaded layers"])scope.add(new Option(text));
  search.type="search";search.ariaLabel=search.placeholder="Find a site, country or file";
  const source=data.sources.find(s=>s.id===data.terrain)?.name;
  const status=add(dialog,"div","","row");
  const progress=add(status,"small"),cancel=add(status,"button","Stop");
  progress.setAttribute("role","status");
  const filters=add(dialog,"div","","row site-filters"),list=add(dialog,"div","","site-results");
  add(dialog,"small","Terrain · "+(source||"Unavailable")+" · Hints require five samples below −5 m. No sites are moved.");
  let filter="All",controller:AbortController,rows:SiteRow[]=[];
  const types=["Problems","Hints","Unknown","All"];
  const category=(r:SiteRow)=>r.problem?"Problems":r.hint?"Hints":r.height===null?"Unknown":"All";
  const buttons=types.map(type=>{
    const b=add(filters,"button",type);
    b.onclick=()=>{filter=type;render();};return b;
  });
  function render() {
    const q=search.value.toLowerCase().trim();
    const matches=rows.filter(r=>(!kind.value||(r.point?.kinds??[r.layer.kind]).some(k=>k===kind.value))&&
      (!q||[r.name,r.point?.title,r.point?.nation,r.layer.file,r.problem,r.hint].some(s=>s?.toLowerCase().includes(q))));
    buttons.forEach((b,i)=>{
      const type=types[i];
      const count=type==="All"?matches.length:matches.filter(r=>category(r)===type).length;
      b.textContent=type+"  "+count;b.setAttribute("aria-pressed",String(type===filter));
    });
    const results=matches.filter(r=>filter==="All"||category(r)===filter);
    results.sort((a,b)=>types.indexOf(category(a))-types.indexOf(category(b))||a.name.localeCompare(b.name));
    list.replaceChildren();list.scrollTop=0;
    if(!results.length)add(list,"p","No matching sites.");
    for(const r of results) {
      const line=add(list,"div"),site=add(line,"div");
      const name=add(site,"button",r.point?.title||r.name);
      name.title=r.point?"Show "+r.name+" on map":"Open "+r.name+" in source";
      name.onclick=()=>{dialog.close();jump(r,!r.point);};
      add(site,"small",[r.name!==name.textContent?r.name:"",r.layer.file.split("/").at(-1)].filter(Boolean).join(" · "));
      const info=add(line,"div");
      add(info,"span",r.problem||r.hint||r.point.kinds.join(" · "),r.problem?"error":r.hint?"site-hint":"");
      if(!r.problem)add(info,"small",r.height===null?"Elevation unknown":r.height===undefined?"Pending":r.height.toFixed(1)+" m");
      const source=add(line,"button","","codicon codicon-go-to-file");
      source.title=source.ariaLabel="Open "+r.layer.file+" at line "+(r.line+1);
      source.onclick=()=>{dialog.close();jump(r,true);};
    }
  }
  async function run() {
    controller?.abort();
    controller=new AbortController();
    const {signal}=controller;
    const all=scope.selectedIndex===1;
    rows=reviewSites(data.layers,all?undefined:visible,all||!bounds?undefined:p=>bounds.contains(p));
    cancel.hidden=false;
    const sample=data.terrain?heights:async()=>undefined;
    await sampleSites(rows,sample,signal,(done,count)=>{
      progress.textContent=done===count?(count===1?"1 position reviewed":count+" positions reviewed"):"Sampling terrain · "+done+" / "+count;
      if(!done||done===count)render();
    });
    if(!signal.aborted)cancel.hidden=true;
  }
  cancel.onclick=()=>{
    controller.abort();cancel.hidden=true;
    progress.textContent="Stopped · "+rows.filter(r=>r.height!==undefined).length+" positions reviewed";
    for(const r of rows)if(r.height===undefined&&!r.problem)r.height=null;
    render();
  };
  dialog.onclose=()=>{controller.abort();dialog.remove();};
  search.oninput=render;kind.onchange=render;scope.onchange=run;
  dialog.showModal();void run();
  return dialog;
}
