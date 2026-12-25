import {renderPage} from "./event-render";
import {sampleStory} from "./story-copy";
import {templates,inspiration,stationery,type TemplateChoice} from "./event-templates";
import {storyPage} from "./story-page";

export function storyPicker(dialog:HTMLDialogElement) {
  const get=<T extends HTMLElement>(id:string)=>dialog.querySelector<T>("#"+id);
  const style=get<HTMLSelectElement>("template"),source=get<HTMLSelectElement>("reference");
  const input=(id:string)=>get<HTMLInputElement>(id);
  const file=input("file"),image=input("image"),name=input("name"),description=get<HTMLTextAreaElement>("description");
  const preview=get("story-preview"),credit=get("credit"),sample=get("sample");
  let active=false,number=0,lastPath="",link="",campaign="";
  const groups=new Map<string,HTMLOptGroupElement>();
  for (const t of templates) {
    if (!groups.has(t.group)) {
      const group=document.createElement("optgroup");
      group.label=t.group;groups.set(t.group,group);style.append(group);
    }
    groups.get(t.group).append(new Option(t.title,t.id));
  }
  let art=new Map<string,string>(),autoName=false,autoDescription=false;
  function choice():TemplateChoice|undefined {
    if (!active || !style.value) return;
    const value={id:style.value,source:source.value,image:image.parentElement.hidden ? "" : image.value.trim()};
    const stock=!value.image&&!!stationery(inspiration(value))?.paths.every(p=>art.has(p));
    return {...value,stock};
  }
  function suggest() {
    const slug=name.value.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"_").replace(/^_|_$/g,"").slice(0,55);
    if (!file.value || file.value===lastPath) file.value=lastPath="art/"+number+"_"+(slug || style.value)+"_en.xml";
  }
  function render() {
    const selected=choice();
    if (!selected) return;
    credit.textContent=selected.source;
    sample.replaceChildren();
    try {
      const stock=selected.stock&&stationery(inspiration(selected));
      const images=new Map<string,string>();
      if(stock)stock.keys.forEach((key,i)=>images.set(key.toLowerCase(),art.get(stock.paths[i])));
      get("art-credit").textContent=stock?"Game artwork · "+stock.keys.join(", "):
        selected.image?"Your image will appear when the new page opens.":"";
      // Never request a URL from a typed image name.
      const xml=storyPage({...selected,image:""},name.value,description.value);
      const doc=new DOMParser().parseFromString(xml,"application/xml");
      const page=renderPage(doc.documentElement,new Map(),images);
      const ratio=Math.min((sample.clientWidth-16)/page.width,Math.max(250,innerHeight*.94-244)/page.height);
      sample.style.height=page.height*ratio+"px";
      page.paper.style.transform="scale("+ratio+")";
      page.paper.style.transformOrigin="top left";
      page.paper.style.left=(sample.clientWidth-page.width*ratio)/2+"px";
      sample.append(page.paper);
      page.fit();
    } catch (e) {sample.textContent=e.message;}
  }
  function defaults() {
    const selected=choice();
    if(!selected)return;
    const sample=sampleStory(inspiration(selected).variant);
    if(autoName||!name.value) {name.value=sample.name;autoName=true;}
    if(autoDescription||!description.value) {description.value=sample.description;autoDescription=true;}
    suggest();render();
  }
  function clearDefaults() {
    if(autoName)name.value="";
    if(autoDescription)description.value="";
    autoName=autoDescription=false;
  }
  function refresh() {
    const t=active && templates.find(t=>t.id===style.value);
    preview.hidden=!t;
    dialog.classList.toggle("templated",!!t);
    get("browse").hidden=!!t;
    get("reference-field").hidden=!t || t.sources.length<2;
    image.parentElement.hidden=!t || !t.photo;
    source.replaceChildren();
    if (t) {
      const variants=new Map<string,HTMLOptGroupElement>();
      for (const s of t.sources) {
        if (!variants.has(s.variant)) {
          const group=document.createElement("optgroup");
          group.label=s.label;variants.set(s.variant,group);source.append(group);
        }
        variants.get(s.variant).append(new Option(s.campaign.toUpperCase()+" / "+s.file,s.path));
      }
      const local=t.sources.find(s=>s.path.startsWith(campaign+"/"));
      if (local) source.value=local.path;
      defaults();
    }
  }
  style.onchange=()=>{
    if (style.value && preview.hidden) {link=file.value;file.value="";}
    if (!style.value) {file.value=link;clearDefaults();}
    refresh();
  };
  source.onchange=defaults;
  image.oninput=render;
  description.addEventListener("input",()=>{autoDescription=false;render();});
  name.addEventListener("input",()=>{autoName=false;if (choice()) {suggest();render();}});
  window.addEventListener("resize",()=>{if(dialog.open)render();});
  let width=0;
  new ResizeObserver(()=>{
    if (preview.clientWidth && width!==preview.clientWidth) {width=preview.clientWidth;render();}
  }).observe(preview);
  return {choice,stationery(files:[string,string][]) {
    art=new Map(files);
    if(dialog.open)render();
  },reset(enabled:boolean,base:string,next:number) {
    if(dialog.open)clearDefaults();
    autoName=autoDescription=false;
    active=enabled;campaign=base;number=next;
    style.value=lastPath=link=image.value="";
    style.parentElement.hidden=!active;
    refresh();
  }};
}
