import {Box3,DirectionalLight,DoubleSide,Group,HemisphereLight,LoadingManager,Mesh,PerspectiveCamera,
  Plane,Raycaster,Scene,Vector2,Vector3,WebGLRenderer,type Texture} from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {assembledEntity,waitForTextures} from "./entity-viewer";
import type {EntityScene} from "./entity-model";
import {metresPerUnit} from "./unit-context";
import {Landscape,TerrainSource} from "./scenario-landscape";
import {local,world,spacing,chunk,type Elevation} from "./scenario-terrain";
import {geo,type Point,type Position} from "./scenario";
import type {Bounds} from "./scenario-bounds";

export type Placement={
  name:string;point?:Position;heading:number;bounds?:Bounds;showBounds:boolean;
  nearby:{name:string;label:string;point:Point}[];
  editable:()=>boolean;
  move:(point:Point)=>void;
  turn:(heading:number)=>void;
  select:(name:string)=>void;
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
    this.controls.maxDistance=46000;
    this.controls.maxPolarAngle=Math.PI/2-.009;
    this.controls.screenSpacePanning=false;
    this.controls.addEventListener("change",this.render);
    this.observer.observe(host);
    this.canvas.addEventListener("pointerdown",this.begin,true);
    this.canvas.addEventListener("pointermove",this.drag,true);
    this.canvas.addEventListener("pointerup",this.drop,true);
    this.canvas.addEventListener("pointercancel",this.cancel,true);
    window.addEventListener("keydown",this.escape);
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
  private position() {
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
    this.landscape.set(point??{lat:0,lon:0},this.terrain,/(Submarine|Biologic)\d+$/i.test(name),bounds,showBounds);
    const state=!point?"No fixed position":this.unavailable?"Terrain unavailable":!this.terrain?"Loading terrain…":
      bounds&&!bounds.contains(p)?"Outside scenario bounds":/Vessel\d+$/i.test(name)&&this.terrain.sample(p)>0?"Above sea level":"";
    this.status.textContent=this.pointer?.heading!==undefined?"Heading "+this.pointer.heading+"°":
      this.pointer?.point?geo(p)+(state?" · "+state:""):state;
    this.status.hidden=!this.status.textContent;
  }
  configure(place:Placement,editing:boolean) {
    const previous=this.place;
    this.cancel();
    const resize=editing!==this.editing;
    this.place=place;
    this.editing=editing;
    this.controls.enablePan=editing;
    if(previous?.name!==place.name||previous.point?.lat!==place.point?.lat||previous.point?.lon!==place.point?.lon) {
      this.loading=this.terrain=undefined;
      this.unavailable=false;
      if(previous?.name!==place.name)this.view("Perspective");
    }
    if(!editing)this.recenter();
    this.tags.replaceChildren();
    if(editing&&place.point)for(const m of place.nearby) {
      const {x,z}=this.offset(m.point);
      if(m.name===place.name||Math.hypot(x,z)>85000)continue;
      const tag=document.createElement("button");
      tag.textContent=m.label;tag.title=m.label+" · "+(Math.hypot(x,z)/1852).toFixed(1)+" nm";
      tag.onclick=()=>place.select(m.name);
      this.tags.append(tag);
      tag.dataset.x=String(x);tag.dataset.z=String(z);
    }
    this.position();
    if(resize)this.view("Perspective");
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
    this.recenter();
    const yaw=this.unit.rotation.y+Math.PI/2+(angle==="Perspective" ? .23 : 0);
    const direction=angle==="Top"?new Vector3(0,1,.00001):
      new Vector3(Math.sin(yaw),angle==="Side" ? .03 : .185,Math.cos(yaw)).normalize();
    const ratio=Math.max(.65,this.host.clientWidth/Math.max(1,this.host.clientHeight));
    this.camera.aspect=ratio;
    const distance=this.size*(angle==="Top"?2.35:2.55/Math.min(1.9,ratio));
    this.camera.position.copy(this.controls.target).addScaledVector(direction,distance);
    this.controls.update();this.render();
  }
  zoom(factor:number) {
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
      for(const tag of this.tags.querySelectorAll("button")) {
        const v=new Vector3(+tag.dataset.x,0,+tag.dataset.z).project(this.camera);
        tag.hidden=Math.abs(v.x)>1||Math.abs(v.y)>1||Math.abs(v.z)>1;
        if(!tag.hidden) {
          tag.style.left=(v.x+1)*50+"%";tag.style.top=(1-v.y)*50+"%";
        }
      }
    });
  };
  private ray(e:PointerEvent) {
    const rect=this.canvas.getBoundingClientRect(),ray=new Raycaster();
    ray.setFromCamera(new Vector2((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height),this.camera);
    return ray;
  }
  private plane(e:PointerEvent) {
    return this.ray(e).ray.intersectPlane(new Plane(new Vector3(0,1,0),-this.unit.position.y),new Vector3());
  }
  private begin=(e:PointerEvent)=>{
    if(!this.editing||e.button||this.pointer||!this.place.point||e.ctrlKey||e.metaKey)return;
    if(!this.ray(e).intersectObjects(this.surfaces,false).length)return;
    const grab=this.plane(e);
    if(!grab||!this.place.editable())return;
    e.stopImmediatePropagation();
    this.canvas.setPointerCapture(e.pointerId);
    this.pointer={id:e.pointerId,startX:e.clientX,startY:e.clientY,grab,heading:e.shiftKey?this.place.heading:undefined};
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
    if(!this.pointer)return;
    if(this.canvas.hasPointerCapture(this.pointer.id))this.canvas.releasePointerCapture(this.pointer.id);
    this.controls.enabled=true;this.pointer=undefined;
    this.position();this.render();
  };
  private escape=(e:KeyboardEvent)=>{if(e.key==="Escape")this.cancel();};
  clearUnit() {
    this.cancel();this.loading=this.terrain=undefined;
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
    this.landscape.dispose();this.renderer.dispose();this.renderer.forceContextLoss();
  }
}
