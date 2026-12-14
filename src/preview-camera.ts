import {type Sphere,Vector3, type Camera, type PerspectiveCamera} from "three";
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

const frontQuarter=new Vector3(1,0.65,1);
export function placeOrbitCamera(camera:Camera,controls:OrbitControls,center:Vector3,distance:number,direction=frontQuarter) {
  controls.target.copy(center);
  camera.position.copy(direction).normalize().multiplyScalar(distance).add(center);
  camera.lookAt(center);
  camera.updateMatrixWorld();
}
