import {Box3,DirectionalLight,DoubleSide,Group,HemisphereLight,LoadingManager,Mesh,PerspectiveCamera,
  Plane,Raycaster,Scene,Vector2,Vector3,WebGLRenderer,type Texture} from "three";
import {TransformControls} from "three/addons/controls/TransformControls.js";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {assembledEntity,waitForTextures} from "./entity-viewer";
import type {EntityScene} from "./entity-model";
import {unitTopView} from "./preview-camera";
import {metresPerUnit} from "./unit-context";
import {Landscape,TerrainSource} from "./scenario-landscape";
import {local,world,spacing,chunk,type Elevation} from "./scenario-terrain";
import {geo,type Point,type Position} from "./scenario";
import type {HandleSpace} from "./transform-space";
import type {Bounds} from "./scenario-bounds";

export type Placement={
  name:string;point?:Position;heading:number;bounds?:Bounds;showBounds:boolean;
  nearby:{name:string;label:string;point:Point}[];
  editable:()=>boolean;
  move:(point:Point)=>void;
  turn:(heading:number)=>void;
  select:(name:string)=>void;
  tool:"view"|"translate"|"rotate";space:HandleSpace;water:boolean;canTransform:boolean;
  context:(event:MouseEvent,p:Point,name?:string)=>void;
  hover:(event:PointerEvent,p:Point)=>void;
  leave:()=>void;
};
const rad=Math.PI/180;
function height(place:Placement,p:Point,ground?:Elevation) {
  const value=place.point?.height;
  if(/LandUnit\d+$/i.test(place.name)||/^grounded$/i.test(value))return Math.max(1,ground?.sample(p)??0);
  if(/(Aircraft|Helicopter)\d+$/i.test(place.name))return Math.max(0,Number(value)||0)*.3048;
  if(/(Submarine|Biologic)\d+$/i.test(place.name))return -Math.abs(Number(value)||0)*.3048;
  return 0;
}

export class ScenarioStage {
  private scene=new Scene();
  private landscape=new Landscape(this.scene);
  private camera=new PerspectiveCamera(34,1,.2,200000);
  private renderer=new WebGLRenderer({antialias:true});
  private canvas=this.renderer.domElement;
  private overlay=new Scene();
  private gizmo=new TransformControls(this.camera,this.canvas);
  private discardHandle=false;
  private right?:Vector2;
  private hoverFrame=0;
  private controls=new OrbitControls(this.camera,this.canvas);
  private observer=new ResizeObserver(()=>this.render());
  private status=document.createElement("span");
  private tags=document.createElement("div");
  private unit=new Group();
  private textures:Texture[]=[];
  private surfaces:Mesh[]=[];
  private frame=0;
  private size=120;
  private rise=14;
  private topView=false;
  private place:Placement;
  private editing=false;
  private pointer?:{id:number;startX:number;startY:number;grab:Vector3;heading?:number;point?:Point};
  private loading?:Promise<Elevation>;
  private terrain?:Elevation;
  private unavailable=false;
  private disposed=false;
  constructor(private host:HTMLElement,private source:TerrainSource) {
    this.status.className="scene-status";this.tags.className="scene-tags";
    host.append(this.canvas,this.tags,this.status);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.75));
    const key=new DirectionalLight(0xfff4da,2.15);
    key.position.set(-.4,.8,-.6);
    this.scene.add(this.unit,new HemisphereLight(0xe7f4ff,0x6e8491,1.8),key);
    this.gizmo.enabled=false;this.gizmo.setSize(.82);
    this.overlay.add(this.gizmo.getHelper());
    this.gizmo.addEventListener("change",this.render);
    this.gizmo.addEventListener("dragging-changed",e=>{this.controls.enabled=!e.value;});
    this.gizmo.addEventListener("objectChange",this.onHandle);
    this.gizmo.addEventListener("mouseUp",this.finishHandle);
    this.canvas.addEventListener("contextmenu",this.context);
    this.canvas.addEventListener("pointermove",this.groundHover);
    this.canvas.onpointerleave=()=>{cancelAnimationFrame(this.hoverFrame);this.place?.leave();};
    this.controls.maxDistance=46000;
    this.controls.maxPolarAngle=Math.PI/2-.009;
    this.controls.screenSpacePanning=false;
    this.controls.addEventListener("start",()=>{this.topView=false;});
    this.controls.addEventListener("change",this.render);
    this.observer.observe(host);
    this.canvas.addEventListener("pointerdown",this.begin,true);
    this.canvas.addEventListener("pointermove",this.drag,true);
    this.canvas.addEventListener("pointerup",this.drop,true);
    this.canvas.addEventListener("pointercancel",this.cancel,true);
    window.addEventListener("keydown",this.escape);
  }
  private syncTool() {
    const tool=this.place.tool,g=this.gizmo;
    const active=this.editing&&tool!=="view"&&this.place.canTransform&&this.surfaces.length>0;
    g.enabled=active;
    if(active) {
      g.setSpace(this.place.space);
      g.setMode(tool==="rotate"?"rotate":"translate");
      g.showX=g.showZ=tool==="translate";
      g.showY=tool==="rotate";
      g.attach(this.unit);
    } else g.detach();
    this.render();
  }
  private onHandle=()=>{
    if(!this.gizmo.dragging||this.discardHandle)return;
    const {x,z}=this.unit.position;
    this.status.hidden=false;
    this.status.textContent=this.gizmo.mode==="translate"?geo(this.geo(x,z)):"Heading "+this.heading()+"°";
    this.render();
  };
  private heading() {
    return (Math.round((180-this.unit.rotation.y/rad)*10)%3600+3600)%3600/10;
  }
  private finishHandle=()=>{
    const {x,z}=this.unit.position,heading=this.heading(),mode=this.gizmo.mode;
    const keep=!this.discardHandle&&this.place.editable();
    // mouseUp fires before dragging is cleared. Restore the saved pose on
    // cancellation or a click without a drag, even if no INI update follows.
    if(keep&&mode==="translate"&&Math.hypot(x,z)>.05&&Math.hypot(x,z)<80000) {
      this.place.move(this.geo(x,z));
    } else if(keep&&mode==="rotate"&&Math.abs((heading-this.place.heading)%360)>.049) {
      this.place.turn(heading);
    } else {
      this.position(true);this.render();
    }
  };
  private context=(e:MouseEvent)=>{
    if(!this.editing||!this.place.point)return;
    e.preventDefault();
    if(this.right&&Math.hypot(e.clientX-this.right.x,e.clientY-this.right.y)>4)return;
    const ray=this.ray(e);
    if(ray.intersectObjects(this.surfaces,false).length)this.place.context(e,this.place.point,this.place.name);
    else {
      const hit=this.landscape.pick(ray);
      if(hit)this.place.context(e,this.geo(hit.x,hit.z));
    }
  };
  private groundHover=(e:PointerEvent)=>{
    cancelAnimationFrame(this.hoverFrame);
    if(!this.editing||!this.place.point||this.gizmo.dragging||e.buttons)return;
    // Raycast the full terrain and hull at most once per display frame.
    this.hoverFrame=requestAnimationFrame(()=>this.hoverAt(e));
  };
  private hoverAt(e:PointerEvent) {
    const ray=this.ray(e);
    if(this.gizmo.enabled&&this.gizmo.axis||ray.intersectObjects(this.surfaces,false).length)return this.place.leave();
    const p=this.landscape.pick(ray);
    if(!p)return this.place.leave();
    this.place.hover(e,this.geo(p.x,p.z));
  }
  private offset(p:Point) {
    const {bounds,point}=this.place;
    if(!bounds)return local(point,p);
    const a=bounds.project(point),b=bounds.project(p);
    return {x:b.x-a.x,z:b.z-a.z};
  }
  private geo(x:number,z:number) {
    const {bounds,point}=this.place;
    if(!bounds)return world(point,x,z);
    const base=bounds.project(point);
    return bounds.inverse(base.x+x,base.z+z);
  }
  private loadTerrain() {
    if(!this.place.point)return;
    const t=this.controls.target,p=this.geo(t.x,t.z);
    if(this.terrain) {
      const offset=this.terrain.offset(p);
      if(Math.max(Math.abs(offset.x),Math.abs(offset.z))<spacing*chunk) {
        this.loading=undefined;return;
      }
    }
    const loading=this.source.get(p);
    if(loading===this.loading)return;
    this.loading=loading;
    void loading.then(data=>{
      if(this.loading!==loading||this.disposed)return;
      this.unavailable=!data;
      this.terrain=data;
      this.position();
      this.render();
    });
  }
  private position(force=false) {
    if(this.gizmo.dragging&&!force)return;
    const {point,bounds,name,heading,showBounds}=this.place;
    const p=this.pointer?.point??point;
    const {x,z}=p?this.offset(p):{x:0,z:0};
    const y=p?height(this.place,p,this.terrain):0;
    const dy=y-this.unit.position.y;
    if(!this.pointer) {
      this.controls.target.y+=dy;
      this.camera.position.y+=dy;
    }
    this.unit.position.set(x,y,z);
    this.unit.rotation.y=Math.PI-(this.pointer?.heading??heading)*rad;
    this.landscape.set(point??{lat:0,lon:0},this.terrain,/(Submarine|Biologic)\d+$/i.test(name),bounds,showBounds,this.place.water);
    const state=!point?(name?"No fixed position":""):this.unavailable?"Terrain unavailable":!this.terrain?"Loading terrain…":
      bounds&&!bounds.contains(p)?"Outside scenario bounds":/Vessel\d+$/i.test(name)&&this.terrain.sample(p)>0?"Above sea level":"";
    this.status.textContent=this.pointer?.heading!==undefined?"Heading "+this.pointer.heading+"°":
      this.pointer?.point?geo(p)+(state?" · "+state:""):state;
    this.status.hidden=!this.status.textContent;
  }
  configure(place:Placement,editing:boolean) {
    const previous=this.place;
    this.cancel();
    const resize=editing!==this.editing;
    // Rebase coordinates around the new unit position while leaving the
    // camera and its orbit target fixed in the world until the user frames it.
    if(editing&&this.editing&&previous?.point&&place.point&&previous.name===place.name) {
      const {x,z}=this.offset(place.point);
      for(const v of [this.camera.position,this.controls.target]) {v.x-=x;v.z-=z;}
    }
    this.place=place;
    this.editing=editing;
    this.controls.enablePan=editing;
    if(!previous||previous.name!==place.name||previous.point?.lat!==place.point?.lat||previous.point?.lon!==place.point?.lon) {
      // Keep the current tile during short moves. Rebuilding the terrain on
      // every coordinate change would briefly drop land units to sea level.
      if(previous?.name!==place.name||!place.point||this.terrain?.sample(place.point)===undefined) {
        this.loading=this.terrain=undefined;
      }
      this.unavailable=false;
      if(previous?.name!==place.name)this.view("Perspective");
    }
    if(!editing&&!this.topView)this.recenter();
    this.tags.replaceChildren();
    if(editing&&place.point)for(const m of place.nearby) {
      const {x,z}=this.offset(m.point);
      if(m.name===place.name||Math.hypot(x,z)>85000)continue;
      const tag=document.createElement("button");
      tag.textContent=m.label;tag.title=m.label+" · "+(Math.hypot(x,z)/1852).toFixed(1)+" nm";
      tag.onclick=()=>place.select(m.name);
      tag.oncontextmenu=e=>place.context(e,m.point,m.name);
      this.tags.append(tag);
      tag.dataset.x=String(x);tag.dataset.z=String(z);
    }
    this.position();
    if(resize)this.view("Perspective");
    else if(!editing&&this.topView&&previous?.heading!==place.heading)this.view("Top");
    this.syncTool();
    this.render();
  }
  async setUnit(data:EntityScene) {
    if(!data?.parts?.some(p=>p.visible!==false&&!p.collider&&p.geometry!==undefined))return false;
    const view=assembledEntity(data,new LoadingManager());
    const hidden=new Set(data.parts.filter(p=>p.visible===false||p.collider).map(p=>p.id));
    this.textures=view.textures;
    this.unit.add(view.model);
    view.model.scale.multiplyScalar(metresPerUnit);
    view.model.traverse(node=>{
      if(!(node instanceof Mesh)||node.userData.widget||node.userData.platformOverlay) {
        if(node.userData.widget||node.userData.platformOverlay)node.visible=false;
        return;
      }
      node.visible=!hidden.has(node.userData.partId);
      if(!node.visible)return;
      this.surfaces.push(node);
      for(const mat of [node.material].flat()){mat.side=DoubleSide;mat.shininess=18;}
    });
    view.model.updateWorldMatrix(true,true);
    const box=new Box3();
    for(const mesh of this.surfaces)box.union(new Box3().setFromObject(mesh));
    if(box.isEmpty())return false;
    this.size=Math.max(box.getSize(new Vector3()).length(),2);
    this.rise=Math.max(0,box.max.y-this.unit.position.y)*.38;
    this.controls.minDistance=this.size*.08;
    this.syncTool();
    this.view("Perspective");
    await waitForTextures(view.textures);
    if(this.disposed||view.model.parent!==this.unit)return false;
    this.render();return true;
  }
  private recenter() {
    const target=new Vector3(0,this.unit.position.y+this.rise,0);
    this.camera.position.add(target).sub(this.controls.target);
    this.controls.target.copy(target);
    this.controls.update();
  }
  view(angle:"Perspective"|"Side"|"Top") {
    this.topView=angle==="Top";
    const ratio=Math.max(1,this.host.clientWidth)/Math.max(1,this.host.clientHeight);
    this.camera.aspect=ratio;
    if(this.topView) {
      const {target,direction,distance}=unitTopView(this.unit,this.surfaces,this.camera);
      this.controls.target.copy(target);
      this.camera.position.copy(target).addScaledVector(direction,distance);
    } else {
      this.recenter();
      const yaw=this.unit.rotation.y+Math.PI/2+(angle==="Perspective" ? .23 : 0);
      const direction=new Vector3(Math.sin(yaw),angle==="Side" ? .03 : .185,Math.cos(yaw)).normalize();
      const distance=this.size*2.55/Math.max(.65,Math.min(1.9,ratio));
      this.camera.position.copy(this.controls.target).addScaledVector(direction,distance);
    }
    this.controls.update();this.render();
  }
  previewHeading(heading:number) {
    // Top initially frames the long axis. Hold that camera fixed during a turn.
    this.topView=false;
    this.unit.rotation.y=Math.PI-heading*rad;
    this.render();
  }
  zoom(factor:number) {
    this.topView=false;
    const t=this.controls.target;
    this.camera.position.sub(t).multiplyScalar(1/factor).add(t);
    this.controls.update();this.render();
  }
  orbit(seconds:number) {
    this.controls.autoRotate=true;this.controls.autoRotateSpeed=.5;
    this.controls.update(seconds);this.controls.autoRotate=false;
  }
  private render=()=>{
    if(this.frame||this.disposed)return;
    this.frame=requestAnimationFrame(()=>{
      this.frame=0;
      const w=this.host.clientWidth,h=this.host.clientHeight;
      if(!w||!h||!this.place||!this.unit.children.length)return;
      this.loadTerrain();
      if(this.topView&&this.camera.aspect!==w/h)this.view("Top");
      if(this.camera.aspect!==w/h) {
        const target=this.controls.target;
        const ratio=(a:number)=>Math.max(.65,Math.min(1.9,a));
        this.camera.position.sub(target).multiplyScalar(ratio(this.camera.aspect)/ratio(w/h)).add(target);
      }
      if(this.camera.aspect!==w/h||
        this.canvas.width!==Math.floor(w*this.renderer.getPixelRatio())||this.canvas.height!==Math.floor(h*this.renderer.getPixelRatio()))this.renderer.setSize(w,h,false);
      this.camera.aspect=w/h;
      this.camera.near=Math.max(.1,this.camera.position.distanceTo(this.controls.target)*.002);
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene,this.camera);
      if(this.gizmo.enabled) {
        this.renderer.autoClear=false;this.renderer.clearDepth();
        this.renderer.render(this.overlay,this.camera);
        this.renderer.autoClear=true;
      }
      for(const tag of this.tags.querySelectorAll("button")) {
        const v=new Vector3(+tag.dataset.x,0,+tag.dataset.z).project(this.camera);
        tag.hidden=Math.abs(v.x)>1||Math.abs(v.y)>1||Math.abs(v.z)>1;
        if(!tag.hidden) {
          tag.style.left=(v.x+1)*50+"%";tag.style.top=(1-v.y)*50+"%";
        }
      }
    });
  };
  private ray(e:MouseEvent) {
    const rect=this.canvas.getBoundingClientRect(),ray=new Raycaster();
    ray.setFromCamera(new Vector2((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height),this.camera);
    return ray;
  }
  private plane(e:PointerEvent) {
    return this.ray(e).ray.intersectPlane(new Plane(new Vector3(0,1,0),-this.unit.position.y),new Vector3());
  }
  private begin=(e:PointerEvent)=>{
    cancelAnimationFrame(this.hoverFrame);
    this.place?.leave();
    if(e.button===2)this.right=new Vector2(e.clientX,e.clientY);
    if(!this.editing||e.button||this.pointer||!this.place.point||e.ctrlKey||e.metaKey)return;
    if(this.gizmo.enabled&&!e.shiftKey) {
      const rect=this.canvas.getBoundingClientRect();
      this.gizmo.pointerHover({x:(e.clientX-rect.left)*2/rect.width-1,y:1-(e.clientY-rect.top)*2/rect.height} as PointerEvent);
      if(this.gizmo.axis) {
        if(!this.place.editable())e.stopImmediatePropagation();
        return;
      }
    }
    if(this.place.tool==="view")return;
    if(!this.ray(e).intersectObjects(this.surfaces,false).length)return;
    const grab=this.plane(e);
    if(!grab||!this.place.editable())return;
    e.stopImmediatePropagation();
    this.canvas.setPointerCapture(e.pointerId);
    this.pointer={id:e.pointerId,startX:e.clientX,startY:e.clientY,grab,heading:e.shiftKey||this.place.tool==="rotate"?this.place.heading:undefined};
    this.controls.enabled=false;
  };
  private drag=(e:PointerEvent)=>{
    const d=this.pointer;
    if(!d||e.pointerId!==d.id)return;
    if(d.heading!==undefined)d.heading=(Math.round(this.place.heading+(e.clientX-d.startX)*.5)%360+360)%360;
    else {
      const at=this.plane(e);
      if(!at)return;
      at.sub(d.grab);
      if(Math.hypot(at.x,at.z)>80000)return;
      d.point=this.geo(at.x,at.z);
    }
    this.position();this.render();
  };
  private drop=(e:PointerEvent)=>{
    const d=this.pointer;
    if(!d||e.pointerId!==d.id)return;
    const rect=this.canvas.getBoundingClientRect();
    this.cancel();
    if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom||
      Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<3||!this.place.editable())return;
    if(d.heading!==undefined)this.place.turn(d.heading);
    else if(d.point)this.place.move(d.point);
  };
  cancel=()=>{
    if(this.gizmo.dragging) {
      this.discardHandle=true;
      this.gizmo.reset();this.gizmo.pointerUp(null);this.controls.enabled=true;
      this.discardHandle=false;
    }
    if(!this.pointer)return;
    if(this.canvas.hasPointerCapture(this.pointer.id))this.canvas.releasePointerCapture(this.pointer.id);
    this.controls.enabled=true;this.pointer=undefined;
    this.position();this.render();
  };
  private escape=(e:KeyboardEvent)=>{if(e.key==="Escape")this.cancel();};
  clearUnit() {
    this.topView=false;
    cancelAnimationFrame(this.hoverFrame);
    this.cancel();this.gizmo.detach();this.gizmo.enabled=false;this.loading=this.terrain=undefined;
    this.landscape.clear();this.tags.replaceChildren();
    this.unit.traverse(o=>{
      if("geometry" in o) {
        const mesh=o as Mesh;
        mesh.geometry.dispose();
        for(const m of [mesh.material].flat())m.dispose();
      }
    });
    this.unit.clear();this.surfaces=[];
    for(const tex of this.textures)tex.dispose();
    this.textures=[];
  }
  dispose() {
    this.disposed=true;cancelAnimationFrame(this.frame);
    window.removeEventListener("keydown",this.escape);
    this.observer.disconnect();this.controls.dispose();this.clearUnit();
    this.gizmo.dispose();this.landscape.dispose();this.renderer.dispose();this.renderer.forceContextLoss();
  }
}
