import {BoxGeometry, BufferGeometry, CylinderGeometry, Euler, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, PerspectiveCamera, Scene, Sphere, Vector3} from "three";
import type {ShotView} from "./screenshot-views";

// FilmCamera.Frame uses heading-local metres. The viewer mirrors Unity's X axis.
const metre=0.0148809375;
export function screenshotCamera(view:ShotView,origin:Vector3,aspect:number) {
  const distance=view.distance*metre;
  const focus=new Vector3(-view.right,view.up,view.forward).multiplyScalar(metre).add(origin);
  const direction=new Vector3(0,0,1).applyEuler(new Euler(view.pitch*Math.PI/180,-view.yaw*Math.PI/180,0,"YXZ"));
  const camera=new PerspectiveCamera(view.fov,aspect,Math.min(distance/1000,0.001),distance+10000);
  camera.position.copy(focus).addScaledVector(direction,-distance);
  camera.lookAt(focus);
  camera.updateMatrixWorld();
  return {camera,distance,focus};
}

export function cameraGuide(view:ShotView,origin:Vector3,aspect:number) {
  const {camera,distance,focus}=screenshotCamera(view,origin,aspect);
  const overlay=new Scene();
  const h=distance*Math.tan(view.fov*Math.PI/360), w=h*aspect;
  const corners=[[-w,h],[w,h],[w,-h],[-w,-h]].map(([x,y])=>new Vector3(x,y,-distance));
  const points:Vector3[]=[];
  const lens=new Vector3();
  corners.forEach((corner,i)=>points.push(lens,corner,corner,corners[(i+1)%4]));
  const size=Math.max(distance,h,w)*0.035;
  // The triangle marks the top edge. The cross marks the offset focus point.
  const peak=new Vector3(0,h+size,-distance);
  points.push(new Vector3(-size,h,-distance),peak,peak,new Vector3(size,h,-distance),
    new Vector3(-size/2,0,-distance),new Vector3(size/2,0,-distance),
    new Vector3(0,-size/2,-distance),new Vector3(0,size/2,-distance));
  const lines=new LineSegments(new BufferGeometry().setFromPoints(points),
    new LineBasicMaterial({color:0x6ed7ff,transparent:true,opacity:0.76,depthTest:false}));
  const body=new Mesh(new BoxGeometry(2*size,1.35*size,1.5*size),new MeshBasicMaterial({color:0xffbd53}));
  body.position.z=1.65*size;
  const barrel=new Mesh(new CylinderGeometry(size*.45,size*.75,size,12),new MeshBasicMaterial({color:0xdb852d}));
  barrel.rotation.x=Math.PI/2;
  barrel.position.z=-1.15*size;
  const finder=new Mesh(new BoxGeometry(size*0.8,size*0.4,size*0.7),body.material);
  finder.position.y=size*0.82;
  body.add(finder,barrel);
  lines.add(body);
  lines.position.copy(camera.position);
  lines.quaternion.copy(camera.quaternion);
  overlay.add(lines);
  lines.updateMatrixWorld();
  // Center the sphere along the optical axis, enclosing both frame and body.
  const reach=distance+3*size, radius=Math.hypot(w,h+size);
  const offset=Math.max(0,(reach*reach-radius*radius)/(2*reach));
  const extent=new Sphere(focus.lerp(camera.position,offset/distance),Math.max(radius,reach-offset));
  return {overlay,camera,extent,dispose(){
    lines.material.dispose();
    lines.geometry.dispose();
    body.material.dispose();
    body.geometry.dispose();
    finder.geometry.dispose();
    barrel.geometry.dispose();
    barrel.material.dispose();
  }};
}

export function screenshotControls(onChange:(name:string)=>void,frame:(extent:Sphere,direction:Vector3)=>void,
  draw:()=>void,look:()=>void) {
  const panel=document.getElementById("shot-tools");
  const select=document.querySelector<HTMLSelectElement>("#shot-view");
  const aspect=document.querySelector<HTMLSelectElement>("#shot-aspect");
  const visible=document.querySelector<HTMLInputElement>("#shot-visible");
  let guide:ReturnType<typeof cameraGuide>,views:ShotView[]=[];
  const origin=new Vector3();
  function rebuild() {
    guide?.dispose();
    const view=views.find(v=>v.name===select.value);
    guide=view && cameraGuide(view,origin,Number(aspect.value) || window.innerWidth/window.innerHeight);
  }
  function fit() {
    if (!guide) return;
    visible.checked=true;
    // Look across the line of sight so the camera doesn't cover the subject.
    frame(guide.extent,new Vector3(1,0.48,0.45).applyQuaternion(guide.camera.quaternion));
  }
  document.getElementById("shot-fit").onclick=fit;
  document.getElementById("shot-look").onclick=()=>{if (guide) look();};
  visible.onchange=draw;
  aspect.onchange=()=>{rebuild();draw();};
  select.onchange=()=>{
    rebuild();
    onChange(select.value);
    if (visible.checked) fit(); else draw();
  };
  return {
    update(shots:ShotView[],name:string,position:Vector3) {
      const first=!guide;
      views=shots ?? [];
      panel.hidden=!views.length;
      select.replaceChildren(...views.map(v=>new Option(v.name,v.name)));
      select.value=name ?? "";
      origin.copy(position);
      rebuild();
      if (first && guide && visible.checked) fit(); else draw();
    },
    resize(){if (guide && !Number(aspect.value)) rebuild();},
    get overlay(){return visible.checked && guide?.overlay;},
    get camera(){return guide?.camera;}
  };
}
