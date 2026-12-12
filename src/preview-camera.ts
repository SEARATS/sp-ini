import {Vector3, type Camera, type PerspectiveCamera} from "three";
import type {OrbitControls} from "three/addons/controls/OrbitControls.js";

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
