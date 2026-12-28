import {Box3,Matrix4,type Group,type Mesh,type Sphere,Vector3,type Camera,type PerspectiveCamera} from "three";
import type {OrbitControls} from "three/addons/controls/OrbitControls.js";

// Restore the previous framing if a provisional stream is superseded.
export function saveOrbit(camera:PerspectiveCamera, controls:Pick<OrbitControls,"target"|"maxDistance"|"update">, bounds:Sphere) {
  const position=camera.position.clone(), target=controls.target.clone(), extent=bounds.clone();
  const {near,far}=camera, {maxDistance}=controls;
  return ()=>{
    bounds.copy(extent);
    camera.position.copy(position);
    controls.target.copy(target);
    controls.maxDistance=maxDistance;
    camera.near=near;
    camera.far=far;
    camera.updateProjectionMatrix();
    controls.update();
  };
}

/** Fit a sphere inside the narrower of the horizontal and vertical fields of view. */
export function perspectiveFitDistance(camera:PerspectiveCamera,radius:number,aspect=camera.aspect) {
  const halfAngle=Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.min(1,aspect));
  return radius*1.1/Math.sin(halfAngle);
}

// Measure the visible footprint in unit space so a diagonal mission heading
// cannot change which axis is longer. Only run this when framing Top.
export function unitTopView(unit:Group,meshes:Mesh[],camera:PerspectiveCamera) {
  unit.updateWorldMatrix(true,true);
  const inverse=unit.matrixWorld.clone().invert();
  const local=new Matrix4(),point=new Vector3(),bounds=new Box3();
  function vertices(visit:(p:Vector3)=>void) {
    for(const mesh of meshes) {
      const positions=mesh.geometry.getAttribute("position");
      if(!mesh.visible||!positions)continue;
      local.multiplyMatrices(inverse,mesh.matrixWorld);
      for(let i=0;i<positions.count;i++)visit(point.fromBufferAttribute(positions,i).applyMatrix4(local));
    }
  }
  vertices(p=>bounds.expandByPoint(p));
  const center=bounds.getCenter(new Vector3()),size=bounds.getSize(new Vector3());
  const lengthwise=size.z>size.x;
  const halfHeight=.9*Math.tan(camera.getEffectiveFOV()*Math.PI/360);
  const halfWidth=halfHeight*camera.aspect;
  let distance=.2;
  // Fit each point at its own depth. A tall mast near the center should
  // not force the same extra clearance at the bow and stern.
  vertices(p=>{
    const x=Math.abs(p.x-center.x),z=Math.abs(p.z-center.z);
    distance=Math.max(distance,p.y-center.y+Math.max(.2,(lengthwise?z:x)/halfWidth,(lengthwise?x:z)/halfHeight));
  });
  // A tiny horizontal offset gives OrbitControls a stable azimuth at the pole.
  const direction=lengthwise?new Vector3(.00001,1,0):new Vector3(0,1,.00001);
  return {target:unit.localToWorld(center),direction:direction.applyQuaternion(unit.quaternion),distance};
}

const frontQuarter=new Vector3(1,0.65,1);
export function placeOrbitCamera(camera:Camera,controls:OrbitControls,center:Vector3,distance:number,direction=frontQuarter) {
  controls.target.copy(center);
  camera.position.copy(direction).normalize().multiplyScalar(distance).add(center);
  camera.lookAt(center);
  camera.updateMatrixWorld();
}
