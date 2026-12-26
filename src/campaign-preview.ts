import type {EventPreview} from "./campaign-events";
import {parsePage,renderPage} from "./event-render";
import type {MissionNode} from "./campaign-graph";
import {detailView} from "./editor-hover";
import {missionRows,totalUnits,type MissionPreview,type Detail} from "./scenario-details";
import {coastline,Projection} from "./scenario-geography";

let coast:ReturnType<typeof coastline>;
const colors={player:"#67c4ff",enemy:"#ff887f",other:"#79ddbd"};

function deployment(m:MissionPreview,small:boolean) {
  if(!m?.points.length&&!m?.center)return;
  coast??=coastline(require("world-atlas/land-50m.json"));
  const canvas=document.createElement("canvas");
  const w=small?184:310,h=small?66:128;
  canvas.width=w*2;canvas.height=h*2;
  canvas.setAttribute("role","img");
  canvas.setAttribute("aria-label","Deployment map with "+m.points.length+" of "+totalUnits(m)+" units placed");
  const c=canvas.getContext("2d"),view=new Projection(canvas,w,h);
  c.scale(2,2);
  view.fit(m.focus??m.points,m.center);
  coast(c,view);
  c.strokeStyle="#091724";c.lineWidth=small ? .85 : 1.15;
  for(const p of m.points) {
    const {x,y}=view.project(p);
    c.save();c.translate(x,y);c.fillStyle=colors[m.sides[p.side].role];
    c.beginPath();
    if(small||p.heading===undefined)c.arc(0,0,small?2.35:3.5,0,2*Math.PI);
    else {
      c.rotate(p.heading*Math.PI/180);
      c.moveTo(0,-5.5);c.lineTo(4,4);c.lineTo(0,2.5);c.lineTo(-4,4);c.closePath();
    }
    c.fill();c.stroke();c.restore();
  }
  return canvas;
}

function missionCard(target:HTMLElement,m:MissionPreview,loading:boolean,small:boolean) {
  target.replaceChildren();
  const image=deployment(m,small);
  if(image)target.append(image);
  else {
    const status=document.createElement("span");status.className="map-status";
    status.textContent=m?"No map positions":loading?"Loading scenario…":"Scenario unavailable";
    target.append(status);
  }
  if(!m)return;
  const caption=document.createElement("span");
  caption.className="map-caption";
  const total=totalUnits(m);
  caption.append([m.date,total+(total===1?" unit":" units")].filter(Boolean).join(" · "));
  if(!small) {
    const legend=document.createElement("span");legend.className="map-legend";
    for(const side of m.sides) {
      const text=document.createElement("span"),dot=document.createElement("i");
      dot.style.backgroundColor=colors[side.role];
      text.append(dot,side.name+" × "+side.count);legend.append(text);
    }
    target.append(legend);
  }
  target.append(caption);
}


// A viewBox fits portrait and landscape pages at any graph zoom. The page is
// inert so clicks, drag gestures and keyboard focus still belong to the card.
function storyPreview(event:EventPreview) {
  const root=parsePage(event.xml);
  const page=renderPage(root,new Map(),new Map(event.images));
  const ns="http://www.w3.org/2000/svg";
  const frame=document.createElementNS(ns,"svg"),body=document.createElementNS(ns,"foreignObject");
  frame.setAttribute("viewBox","0 0 "+page.width+" "+page.height);
  frame.setAttribute("preserveAspectRatio","xMidYMid meet");
  body.setAttribute("width",String(page.width));body.setAttribute("height",String(page.height));
  page.paper.inert=true;
  body.append(page.paper);frame.append(body);
  requestAnimationFrame(()=>{if(frame.isConnected)page.fit();});
  return frame;
}

function eventImage(n:MissionNode,event:EventPreview,loading:boolean) {
  const box=document.createElement("div");
  box.className="event-image";
  if(n.type==="NewspaperEvent") {
    const paper=document.createElement("div"),date=document.createElement("span");
    const title=document.createElement("strong"),body=document.createElement("span");
    paper.className="newspaper";
    date.textContent=n.newspaperDate;
    title.textContent=(n.headline||n.name).replaceAll("\\n"," ");
    body.textContent=(n.body||n.description).replaceAll("\\n"," ");
    paper.append(date,title,body);box.append(paper);
    return box;
  }
  let error=event?.error;
  if(event?.xml) {
    try {
      box.append(storyPreview(event));
      return box;
    } catch {error="Invalid story page";}
  }
  if(event?.tile) {
    const tile=document.createElement("img");
    tile.alt="Campaign tile";tile.src=event.tile;
    box.append(tile);
  }
  const status=document.createElement("span");
  status.className="map-status";
  status.textContent=error||(loading?"Loading story…":n.file?"Story page unavailable":"No page linked");
  box.append(status);
  return box;
}

export function entryCard(target:HTMLElement,n:MissionNode,m:MissionPreview,event:EventPreview,loading:boolean) {
  if(n.type==="Mission")missionCard(target,m,loading,target.classList.contains("thumbnail"));
  else target.replaceChildren(eventImage(n,event,loading));
}

export function entryHover(n:MissionNode,m:MissionPreview,event:EventPreview,loading:boolean) {
  const mission=n.type==="Mission";
  const rows:Detail["rows"]=mission&&m?missionRows(m):[];
  const eventNode=n.type==="FreeEvent"||n.type==="NewspaperEvent";
  const preview=mission?deployment(m,false):eventNode?eventImage(n,event,loading):undefined;
  if(mission)rows.push(["Minimum result",n.result&&n.result!=="Incomplete"?n.result.replace(/([a-z])([A-Z])/g,"$1 $2"):"No minimum"]);
  if(n.unlocked)rows.push(["Access","Initially unlocked"]);
  if(n.required.length)rows.push(["Requires",n.required.map(i=>"#"+i).join(", ")]);
  if(n.conditions.length)rows.push(["Conditions",n.conditions.join(" · ")]);
  if(n.specialNote)rows.push(["Mission note",n.specialNote.replaceAll("\\n"," ")]);
  if(n.note)rows.push(["Author notes",n.note]);
  if(n.warnings.length)rows.push(["Warnings",n.warnings.join(" · ")]);
  if(m?.partial)rows.push(["Preview","Local entries only. This mission uses INI directives."]);
  const kind=mission?"Mission":n.type==="NewspaperEvent"?"Newspaper":"Story page";
  const subtitle=mission&&!m?(loading&&n.file?"Loading scenario…":n.file?"Scenario unavailable":"No scenario linked"):m?.name!==n.name?m?.name:"";
  return detailView({title:n.name,subtitle:[kind+" "+n.id,subtitle].filter(Boolean).join(" · "),
    rows,description:(n.intro||m?.description||n.description)?.replaceAll("\\n","\n"),note:n.file},preview);
}
