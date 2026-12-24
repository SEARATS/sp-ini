import {renderPage} from "./event-render";
import {templates,type TemplateChoice} from "./event-templates";
import {storyPage} from "./story-page";

export function storyPicker(dialog:HTMLDialogElement) {
  const get=<T extends HTMLElement>(id:string)=>dialog.querySelector<T>("#"+id);
  const style=get<HTMLSelectElement>("template"),source=get<HTMLSelectElement>("reference");
  const input=(id:string)=>get<HTMLInputElement>(id);
  const file=input("file"),image=input("image"),name=input("name"),description=input("description");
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
  function choice():TemplateChoice|undefined {
    if (!active || !style.value) return;
    return {id:style.value,source:source.value,image:image.parentElement.hidden ? "" : image.value.trim()};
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
      // A template never fetches an image from a path supplied in the form.
      const xml=storyPage({...selected,image:""},name.value,description.value);
      const doc=new DOMParser().parseFromString(xml,"application/xml");
      const page=renderPage(doc.documentElement,new Map(),new Map());
      const ratio=Math.min((sample.clientWidth-16)/page.width,470/page.height);
      sample.style.height=page.height*ratio+"px";
      page.paper.style.transform="scale("+ratio+")";
      page.paper.style.transformOrigin="top left";
      page.paper.style.left=(sample.clientWidth-page.width*ratio)/2+"px";
      sample.append(page.paper);
      page.fit();
    } catch (e) {sample.textContent=e.message;}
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
      suggest();render();
    }
  }
  style.onchange=()=>{
    if (style.value && preview.hidden) {link=file.value;file.value="";}
    if (!style.value) file.value=link;
    refresh();
  };
  source.onchange=render;
  description.addEventListener("input",render);
  name.addEventListener("input",()=>{if (choice()) {suggest();render();}});
  let width=0;
  new ResizeObserver(()=>{
    if (preview.clientWidth && width!==preview.clientWidth) {width=preview.clientWidth;render();}
  }).observe(preview);
  return {choice,reset(enabled:boolean,base:string,next:number) {
    active=enabled;campaign=base;number=next;
    style.value=lastPath=link=image.value="";
    style.parentElement.hidden=!active;
    refresh();
  }};
}
