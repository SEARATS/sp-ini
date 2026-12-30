import "./manual-viewer.css";
import "./direction-dial.css";
import {directionDial} from "./scenario-direction";
import {conditionRow,setVariableNames} from "./variable-condition-view";
import {parse} from "./ini";
import {deliveryState,formations,projectWave,waveConfig} from "./campaign-waves";

declare function acquireVsCodeApi():{postMessage(message:unknown):void};
const api=acquireVsCodeApi();
const main=document.querySelector("main"),select=document.querySelector("select"),search=document.querySelector("input");
const button=(id:string)=>document.getElementById(id) as HTMLButtonElement;
const pages=new Map<string,DocumentFragment>();
const headings="h1,h2,h3";
const topics:{name:string;title:string;target:string;body:string}[]=[];
const home="manual.md";
select.add(new Option("All chapters",""));
select.options[0].disabled=true;
for(const t of document.querySelectorAll<HTMLTemplateElement>("template[data-page]")){
  const file=t.dataset.page,content=t.content,title=content.querySelector("h1").textContent;
  pages.set(file,content);
  select.add(new Option(file===home?"Contents":title,file));
  // The reader's toolbar replaces the navigation links above each chapter.
  if(file.startsWith("manual/"))content.querySelector("h1 + p")?.remove();
  if(file===home)content.querySelector("p:has(a[href='manual/first-mod.md']) + p")?.remove();
  for(const h of content.querySelectorAll(headings)){
    const name=h.textContent;
    h.id=name.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu,"").replaceAll(" ","-");
    let body="";
    for(let next=h.nextElementSibling;next&&!next.matches(headings);next=next.nextElementSibling){
      if(file==="manual/reference.md" && next.matches("table")){
        for(const row of next.querySelectorAll<HTMLTableRowElement>("tbody tr")){
          const cells=Array.from(row.cells,c=>c.textContent.trim());
          const key=row.querySelector("code")?.textContent||cells.slice(0,2).join("-");
          row.id=h.id+"-"+key.toLowerCase().replace(/[^a-z0-9_-]+/g,"-");
          topics.push({name:cells[0],title:name,target:file+"#"+row.id,body:cells.slice(1).join(" · ")});
        }
      }else body+=" "+next.textContent;
    }
    topics.push({name,title,target:file+"#"+h.id,body:body.trim().replace(/\s+/g," ")});
  }
}

function actions(after:Element,items:string[][]) {
  const row=document.createElement("div");
  row.className="actions";
  for(const [tool,icon,label] of items){
    if(tool.endsWith("LocalMod")&&document.body.dataset.local!=="true")continue;
    const b=document.createElement("button"),glyph=document.createElement("i");
    glyph.className="codicon codicon-"+icon;
    b.append(glyph,label);
    b.onclick=()=>api.postMessage({tool});
    row.append(b);
  }
  after.after(row);
}

function reinforcementExample() {
  // Read the manual's own example so the live totals and copyable INI stay in sync.
  const intro=main.querySelector("#try-a-small-delivery")?.nextElementSibling;
  const blocks=main.querySelectorAll("#try-a-small-delivery ~ pre code");
  if(!intro||blocks.length<2)return;
  const mission=waveConfig(parse(blocks[0].textContent)).missions[0];
  const presets=formations(parse(blocks[1].textContent));
  if(!mission||!presets.length)return;
  const demo=document.createElement("aside");demo.className="rule wave-example";
  demo.innerHTML='<strong>Try the delivery without changing your files</strong>'+
    '<div><select aria-label="Economy"><option value="waves">Waves</option><option value="points">Points</option></select>'+
    '<select aria-label="Difficulty"><option>Easy</option><option selected>Moderate</option><option>Difficult</option></select></div>'+
    '<div><label><input type="checkbox" checked> #12 complete</label><label><input type="checkbox"> #14 opened</label></div>'+
    '<output></output><code></code><small>Assumes #14 is unlocked and has never received this delivery.</small>';
  const [economy,difficulty]=demo.querySelectorAll("select"),[milestone,opened]=demo.querySelectorAll("input");
  function refresh(){
    const points=economy.value==="points",ids=points?mission.points:mission.waves;
    const {ships,aircraft}=projectWave(presets,ids,difficulty.value);
    const state=deliveryState(mission,{milestone:milestone.checked,opened:opened.checked,complete:false,unlocked:true,granted:false});
    demo.querySelector("output").textContent=state+" · "+ships+(ships===1?" ship":" ships")+" · "+aircraft+" aircraft";
    demo.querySelector("code").textContent=(points?"CampaignForcePresetsPoints":"CampaignForcePresets")+"="+ids.join("|");
  }
  demo.onchange=refresh;refresh();intro.after(demo);
}

function examples(file:string){
  const title=main.querySelector("h1");
  if(file===home){
    actions(title,[["openLocalMod","folder-opened","Open local mod…"],["newScenario","new-file","New scenario…"],["settings","settings-gear","Settings"]]);
    const list=document.createElement("nav");
    for(const row of main.querySelectorAll<HTMLTableRowElement>("table:first-of-type tbody tr")){
      const link=row.querySelector("a"),description=document.createElement("span");
      description.textContent=row.cells[0].textContent;
      link.append(description);list.append(link);
    }
    main.querySelector("table").replaceWith(list);
  }
  if(file==="manual/first-mod.md")actions(title,[["createLocalMod","new-folder","Create local mod…"],["settings","settings-gear","Settings"]]);
  if(file==="manual/editing.md"){
    actions(title,[["problems","error","Problems"],["missingRules","checklist","Missing Entry Rules"],["codeMods","extensions","Supported Code Mods"]]);
    actions(main.querySelector("#control-what-the-editor-sees"),[["adjustImports","references","Adjust Imports"]]);
  }
  if(file==="manual/units.md")actions(main.querySelector("#fit-an-assembly"),[["openMeshBrowser","library","Open Kitbash Mesh Browser"]]);
  if(file==="manual/reference.md")actions(title,[["settings","settings-gear","Sea Power INI settings"]]);
  if(file==="manual/reinforcements.md")reinforcementExample();
  if(file==="manual/campaigns.md"||file==="manual/logic.md"){
    const campaign=file==="manual/campaigns.md",key=campaign?"UnlockByVariableAND":"SpawnByVariableAND";
    const demo=document.createElement("aside");
    demo.className="rule";
    demo.innerHTML='<strong>Try a '+(campaign?"mission unlock":"spawn condition")+'</strong><div></div><code></code><small>Change the comparison to see the INI update. This example only changes the manual.</small>';
    setVariableNames(["Port_Open","Harbor_Closed","Ships_Lost"]);
    const update=(value:string)=>demo.querySelector("code").textContent=key+"="+value;
    const initial="Port_Open,IsTrue";
    conditionRow(demo.querySelector("div"),initial,0,false,update);
    update(initial);
    main.querySelector(campaign?"#follow-a-variable":"#choose-the-right-target").after(demo);
  }
  if(file==="manual/scenarios.md"){
    actions(title,[["newScenario","new-file","New scenario…"],["openPois","location","Open Points of Interest…"]]);
    const demo=document.createElement("aside");
    demo.innerHTML='<div><strong>Try the heading dial</strong><p>Drag the needle or use the arrow keys. Hold Shift for 15° steps. This example leaves your scenario unchanged.</p></div><label>Heading °<input aria-label="Heading" type="number" value="45" min="0" max="360"></label>';
    const field=demo.querySelector("input");
    directionDial(field.parentElement,field);
    main.querySelector("#add-a-unit").nextElementSibling.after(demo);
  }
}

type Location={target:string;scroll:number};
const previous:Location[]=[],next:Location[]=[];
let current:Location;
const sections=document.querySelector<HTMLElement>(".sections");
const links=sections.querySelector("div"),jump=sections.querySelector("select");
let outline:HTMLElement[]=[];
function followSection(){
  if(!outline.length)return;
  const {top,bottom}=main.getBoundingClientRect();
  const match=main.querySelector("tr.found")?.getBoundingClientRect();
  const position=match && match.top>=top && match.top<bottom ? match.top : top+25;
  const active=outline.slice().reverse().find(h=>h.getBoundingClientRect().top<=position)??outline[0];
  if(links.querySelector("[aria-current=true]")?.getAttribute("aria-controls")===active.id)return;
  jump.value=active.id;
  for(const link of links.children)link.setAttribute("aria-current",String(link.getAttribute("aria-controls")===active.id));
}
function outlineFor(file?:string){
  outline=file&&file!==home?[...main.querySelectorAll<HTMLElement>(headings)]:[];
  sections.hidden=outline.length<2;
  links.replaceChildren();jump.replaceChildren();
  if(sections.hidden)return;
  const go=(id:string)=>visit(file+"#"+id);
  for(const h of outline){
    const text=h.matches("h1")?"Overview":h.textContent;
    const link=document.createElement("button");
    link.textContent=text;link.setAttribute("aria-controls",h.id);link.classList.toggle("subsection",h.matches("h3"));
    link.onclick=()=>go(h.id);
    links.append(link);
    jump.add(new Option(text,h.id));
  }
  jump.onchange=()=>go(jump.value);
  jump.selectedIndex=-1;
}
main.addEventListener("scroll",followSection);
function copyButtons(){
  for(const block of main.querySelectorAll<HTMLElement>("pre > code.language-ini,aside.rule > code")){
    const copy=document.createElement("button");
    copy.className="copy-example";copy.setAttribute("aria-live","polite");copy.textContent="Copy INI";
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(block.textContent);copy.textContent="Copied";}
      catch{
        const range=document.createRange();range.selectNodeContents(block);
        const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
        copy.textContent="Press Ctrl+C";
      }
      setTimeout(()=>copy.textContent="Copy INI",1800);
    };
    (block.parentElement.matches("pre")?block.parentElement:block).after(copy);
  }
}

function showResults(query:string){
  const terms=query.toLowerCase().trim().split(/\s+/);
  const matches=topics.filter(t=>{
    const text=(t.name+" "+t.body).toLowerCase();
    return terms.every(term=>text.includes(term));
  }).sort((a,b)=>Number(b.name.toLowerCase().includes(terms[0]))-Number(a.name.toLowerCase().includes(terms[0])));
  const summary=document.createElement("p");
  summary.setAttribute("role","status");
  summary.textContent=matches.length?matches.length+(matches.length===1?" matching section":" matching sections"):"No matches. Try a command name, INI key or a shorter phrase.";
  main.append(summary);
  for(const t of matches){
    const result=document.createElement("button"),name=document.createElement("strong"),snippet=document.createElement("span");
    result.className="result";
    name.textContent=t.title===t.name?t.name:t.title+"  ›  "+t.name;
    const body=t.body.toLowerCase();
    const word=terms.filter(term=>body.includes(term)).sort((a,b)=>b.length-a.length)[0];
    const start=Math.max(0,word?body.indexOf(word)-48:0);
    const excerpt=t.body.slice(start,start+155);
    if(start)snippet.append("…");
    for(const part of excerpt.split(/(\s+)/)){
      if(terms.some(term=>part.toLowerCase().includes(term))){
        const mark=document.createElement("mark");mark.textContent=part;snippet.append(mark);
      }else snippet.append(part);
    }
    if(t.body.length>start+155)snippet.append("…");
    result.append(name,snippet);result.onclick=()=>visit(t.target);
    main.append(result);
  }
}
function render(location:Location){
  const sameChapter=current && !current.target.startsWith("?") && current.target.split("#")[0]===location.target.split("#")[0];
  current=location;
  button("back").disabled=!previous.length;
  button("forward").disabled=!next.length;
  if(!sameChapter)main.replaceChildren();
  else main.querySelector("tr.found")?.classList.remove("found");
  const {target,scroll}=location;
  if(target.startsWith("?")){
    outlineFor();select.value="";
    search.value=target.slice(1);
    showResults(search.value);
  }else{
    const [file,hash]=target.split("#");
    select.value=file;
    search.value="";
    if(!sameChapter){
      main.append(pages.get(file).cloneNode(true));
      examples(file);
      copyButtons();outlineFor(file);
      for(const table of main.querySelectorAll("table")){
        const wrap=document.createElement("div");wrap.className="table";
        table.replaceWith(wrap);wrap.append(table);
      }
    }
    main.focus({preventScroll:true});
    api.postMessage({topic:target});
    const anchor=hash&&document.getElementById(hash);
    if(anchor){
      const row=anchor.matches("tr");
      if(row)anchor.classList.add("found");
      if(scroll===undefined)anchor.scrollIntoView({block:row?"center":"start"});
    }else if(scroll===undefined)main.scrollTop=0;
  }
  if(scroll!==undefined||!target.includes("#"))main.scrollTop=scroll??0;
  followSection();
}
function here(){return {...current,scroll:main.scrollTop};}
function visit(target:string){
  if(current&&current.target!==target){
    if(!target.startsWith("?")||!current.target.startsWith("?"))previous.push(here());
    next.length=0;
  }
  render({target,scroll:undefined});
}
function move(from:Location[],to:Location[]){
  if(!from.length)return;
  to.push(here());render(from.pop());
}
button("back").onclick=()=>move(previous,next);
button("forward").onclick=()=>move(next,previous);
button("home").onclick=()=>visit(home);
select.onchange=()=>visit(select.value);
search.oninput=()=>{
  if(search.value.trim())visit("?"+search.value);
  else if(current.target.startsWith("?")){move(previous,next);search.focus();}
};
search.onkeydown=e=>{
  if(e.key==="Enter")main.querySelector<HTMLButtonElement>(".result")?.click();
};
main.onclick=e=>{
  const link=(e.target as Element).closest("a");
  if(!link)return;
  const href=link.getAttribute("href");
  if(href.startsWith("https://"))return;
  e.preventDefault();
  const url=new URL(href,"https://manual.invalid/"+current.target);
  const file=url.pathname.slice(1);
  if(pages.has(file))visit(file+url.hash);
  else if(file==="README.md")visit(url.hash?"manual/campaigns.md":home);
};
window.addEventListener("message",({data})=>{
  if(typeof data?.topic==="string"&&pages.has(data.topic.split("#")[0]))visit(data.topic);
});
const saved=decodeURIComponent(document.body.dataset.topic);
visit(pages.has(saved.split("#")[0])?saved:home);
