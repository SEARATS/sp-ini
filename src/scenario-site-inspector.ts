import {geo,position,type Point} from "./scenario";
import {locationFields} from "./scenario-poi-view";
import type {Poi,PoiLayer} from "./scenario-poi";
import type {Mark} from "./scenario-map";

// This card lives on the chart. It never becomes the scenario selection or
// stages a change against a mission section.
export function siteInspector(viewport:HTMLElement,send:(message:unknown)=>void,draw:()=>void,pick:(move?:(p:Point)=>void)=>void) {
  const card=document.createElement("div");card.className="site-inspector";card.hidden=true;
  viewport.append(card);
  let ticket=0,layer:PoiLayer,site:Poi,draft:Point,armed=false;
  function button(parent:HTMLElement,title:string,run:()=>void) {
    const b=document.createElement("button");b.textContent=title;b.onclick=run;parent.append(b);return b;
  }
  function close() {
    if(armed)pick();
    armed=false;ticket++;draft=site=undefined;layer=undefined;
    card.hidden=true;card.replaceChildren();draw();
  }
  function show(source:PoiLayer,point:Poi) {
    close();layer=source;site=point;card.hidden=false;
    const row=document.createElement("div");row.className="row";
    const title=document.createElement("strong");title.textContent=site.title;row.append(title);
    const exit=button(row,"",close);
    exit.className="codicon codicon-close";exit.title=exit.ariaLabel="Close site inspector";
    const detail=document.createElement("small");
    detail.textContent=[site.kinds.join(" / "),site.nation,site.role].filter(Boolean).join(" · ");
    const file=document.createElement("div");file.className="row";
    const open=button(file,layer.file.split("/").at(-1),()=>send({type:"poiSource",uri:layer.uri,line:site.line}));
    open.title="Open source · "+layer.file;
    const coords=document.createElement("small");coords.textContent=geo(site);
    file.append(coords);card.append(row,detail,file);
    const actions=document.createElement("div");actions.className="row";
    const edit=button(actions,"Override in mod…",()=>{
      edit.disabled=true;
      send({type:"prepareSite",ticket:++ticket,uri:layer.uri,name:site.name});
    });
    edit.className="primary";
    button(actions,"Open layer",()=>send({type:"openLayer",uri:layer.uri,name:site.name}));
    card.append(actions);
  }
  function destination(file:string,create:boolean) {
    card.lastElementChild.remove();
    const target=document.createElement("small");
    target.textContent=(create?"New file":"Edit")+" · "+file+"  ["+site.name+"]";
    const form=document.createElement("div"),actions=document.createElement("div");
    actions.className="row";
    const apply=button(actions,create?"Create override":"Apply to layer",()=>{
      apply.disabled=true;
      send({type:"moveSite",ticket,point:draft});
    });
    apply.className="primary";
    function fields(p:Point) {
      form.replaceChildren();draft={lat:p.lat,lon:p.lon};
      locationFields(form,geo(p),false,value=>{
        draft=position(value);apply.disabled=!draft;draw();
      });
      apply.disabled=false;draw();
    }
    button(actions,"Pick on map",()=>{
      armed=true;
      pick(p=>{armed=false;fields(p);});
    });
    button(actions,"Cancel",()=>show(layer,site));
    card.append(target,form,actions);
    fields(site);
  }
  return {show,close,
    preview(m:Mark) {
      return draft&&m.layer===layer.uri&&m.poi.name===site.name?
        {...m,...draft,poi:{...m.poi,...draft}}:m;
    },
    receive(msg:{type:string;ticket:number;file?:string;create?:boolean;error?:string}) {
      if(msg.ticket!==ticket||!site)return;
      if(msg.type==="siteSaved")return close();
      if(msg.file)return destination(msg.file,msg.create);
      show(layer,site);
      if(msg.error) {
        const error=document.createElement("small");error.className="problem";error.textContent=msg.error;card.append(error);
      }
    },
    refresh(layers:PoiLayer[]) {
      if(!site)return;
      const source=layers.find(l=>l.uri===layer.uri),next=source?.points.find(p=>p.name===site.name);
      if(!next)return close();
      if(!draft)show(source,next);
    }
  };
}
