import type {EntityScene} from "./entity-model";
import type {IniSection} from "./ini";
import {KitStage} from "./kitbash-stage";
import {drawCardPreview,type CardBlur} from "./preview-blur";
import {scenarioUnit} from "./scenario";

type Slot="hover"|"inspector";
type Reply={ticket:number;kind:"picture";payload?:string}|{ticket:number;kind:"model";payload?:EntityScene};
type Job={ticket:number;key:string;picture?:string;model?:EntityScene;finished?:boolean;release?:number};

// One renderer per visible surface. Reuse the canvas when the form is rebuilt
// so an unrelated INI edit doesn't reset the user's camera.
class UnitView {
  readonly root=document.createElement("div");
  private host=document.createElement("div");
  private status=document.createElement("span");
  private hint=document.createElement("canvas");
  private image=new Image();
  private tools=document.createElement("div");
  private stage?:KitStage;
  private frame=0;
  private ready=false;
  private generation=0;
  job?:Job;

  constructor(private slot:Slot) {
    this.root.className="unit-visual";
    this.root.role="group";
    this.host.className="unit-stage";
    this.status.className="unit-status";
    this.tools.className="unit-views";
    this.image.alt="";
    this.hint.ariaHidden="true";
    this.root.append(this.hint,this.image,this.host,this.status,this.tools);
    if(slot==="inspector") {
      for(const angle of ["Side","Top","Perspective"] as const) {
        const button=document.createElement("button");
        button.type="button";
        button.title=angle==="Perspective"?"Reset camera":angle+" view";
        button.ariaLabel=button.title;
        if(angle==="Perspective")button.className="codicon codicon-discard";
        else button.textContent=angle;
        button.onclick=()=>this.stage.view(angle);
        this.tools.append(button);
      }
      this.host.title="Drag to orbit · Scroll to zoom";
    }
  }
  clear() {
    this.generation++;
    this.job=undefined;
    cancelAnimationFrame(this.frame);
    this.stage?.clearUnit();
    this.ready=false;
    this.tools.hidden=this.hint.hidden=this.image.hidden=true;
    this.image.removeAttribute("src");
    this.host.classList.remove("ready");
    this.status.hidden=false;
    this.status.classList.add("loading");
    this.status.textContent="Loading 3D";
  }
  show(job:Job,name:string,blur?:CardBlur) {
    if(this.job!==job) {
      this.clear();
      this.job=job;
      this.root.ariaLabel=name+" preview";
      if(job.picture)this.picture();
      if(job.finished)void this.model();
    }
    if(blur&&!this.ready&&this.image.hidden&&this.hint.hidden) {
      try { drawCardPreview(this.hint,blur);this.hint.hidden=false; }
      catch { /* A stale gallery hint must not prevent the real preview. */ }
    }
    return this.root;
  }
  picture() {
    const job=this.job;
    if(!job.picture||this.ready)return;
    this.image.src="data:image/png;base64,"+job.picture;
    void this.image.decode().then(()=>{
      if(this.job!==job||this.ready)return;
      this.hint.hidden=true;
      this.image.hidden=false;
    },()=>{ /* Keep the cached image. */ });
  }
  async model() {
    const job=this.job,generation=this.generation;
    // A cached result may be ready before its tooltip has entered the DOM.
    await new Promise(requestAnimationFrame);
    if(this.generation!==generation||!this.root.isConnected)return;
    let painted=false;
    try {
      if(job.model?.parts?.length) {
        this.stage??=new KitStage(this.host,()=>{});
        this.host.querySelector("canvas").ariaLabel=this.slot==="hover"?"3D preview":this.host.title;
        painted=await this.stage.setUnit(job.model);
      }
    } catch { /* WebGL is optional. The profile and unit details remain useful. */ }
    if(this.generation!==generation)return;
    this.status.classList.remove("loading");
    if(!painted) {
      this.stage?.clearUnit();
      this.status.textContent="3D unavailable";
      return;
    }
    this.ready=true;
    this.hint.hidden=this.image.hidden=this.status.hidden=true;
    this.host.classList.add("ready");
    if(this.slot==="inspector")this.tools.hidden=false;
    else if(!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // A short reveal keeps long hulls broadside and leaves the GPU idle.
      const start=performance.now();
      let last=start;
      const rotate=(now:number)=>{
        const progress=Math.min(1,(now-start)/5500);
        this.stage.orbit(Math.max(0,Math.min(.05,(now-last)/1000))*(1-progress));
        last=now;
        if(progress<1)this.frame=requestAnimationFrame(rotate);
      };
      this.frame=requestAnimationFrame(rotate);
    }
  }
  dispose() { this.clear();this.stage?.dispose(); }
}

export class UnitPreviews {
  private sequence=0;
  private jobs=new Map<number,Job>();
  private views={hover:new UnitView("hover"),inspector:new UnitView("inspector")};
  constructor(private send:(message:unknown)=>void) {}

  show(slot:Slot,s:IniSection,version:number,blur?:CardBlur) {
    const unit=scenarioUnit(s);
    if(!unit) { this.hide(slot);return; }
    const key=JSON.stringify(unit);
    const view=this.views[slot];
    if(view.job?.key!==key)this.hide(slot);
    let job=Array.from(this.jobs.values()).find(j=>j.key===key);
    if(!job) {
      job={ticket:++this.sequence,key};
      this.jobs.set(job.ticket,job);
      this.send({type:"unitImage",ticket:job.ticket,version,section:s.name});
    }
    clearTimeout(job.release);
    return view.show(job,unit.shotUnit,blur);
  }
  receive(reply:Reply) {
    const job=this.jobs.get(reply.ticket);
    if(!job)return;
    if(reply.kind==="picture") {
      if(typeof reply.payload!=="string")return;
      job.picture=reply.payload;
    } else {
      job.model=reply.payload;
      job.finished=true;
    }
    for(const view of Object.values(this.views))if(view.job===job) {
      if(reply.kind==="picture")view.picture();
      else void view.model();
    }
  }
  private release(job:Job) {
    clearTimeout(job.release);
    this.jobs.delete(job.ticket);
    this.send({type:"cancelUnitImage",ticket:job.ticket});
  }
  hide(slot:Slot) {
    const view=this.views[slot],job=view.job;
    if(!job)return;
    view.clear();
    // Pointer-down dismisses the hover just before click selects the unit.
    if(!Object.values(this.views).some(v=>v.job===job))
      job.release=window.setTimeout(()=>this.release(job),200);
  }
  reset() {
    for(const view of Object.values(this.views))view.clear();
    for(const job of this.jobs.values())this.release(job);
  }
  dispose() {
    this.reset();
    for(const view of Object.values(this.views))view.dispose();
  }
}
