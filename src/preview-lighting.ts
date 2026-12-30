import { ACESFilmicToneMapping, Box3, Camera, DirectionalLight, HemisphereLight, NoToneMapping, Object3D, Scene, Sphere, Vector3, WebGLRenderer } from "three";

const lighting = {
  day:  {key:0xffe9e6, strength:3.6, sky:0xe5efff, ground:0xa99790, fill:1.55, height:3},
  dusk: {key:0xffbd85, strength:2.7, sky:0xc3d5ff, ground:0x997870, fill:1.02, height:0.62},
  night:{key:0xb6d5ff, strength:0.64, sky:0xacc8ff, ground:0x626782, fill:0.50, height:1.6}
};

export function previewDaylight(scene:Scene) {
  const sun = new DirectionalLight(), sky = new HemisphereLight();
  sun.layers.enableAll();
  sky.layers.enableAll();
  scene.add(sun,sun.target,sky);
  function update(preset:string, ocean:boolean, degrees:number) {
    const light = preset==="night" || preset==="dusk" ? lighting[preset] : lighting.day;
    sun.color.setHex(light.key);
    sun.intensity=light.strength;
    sky.color.setHex(light.sky);
    // Replace only the lower hemisphere. Leave direct light and sky unchanged.
    sky.groundColor.setHex(ocean ? 0x487c9d : light.ground);
    sky.intensity=light.fill;
    // Keep the fitted shadow camera centred and at the same distance.
    const distance=sun.position.distanceTo(sun.target.position);
    sun.position.set(-2,light.height,1.5).setLength(distance)
      .applyAxisAngle(new Vector3(0,1,0),degrees*Math.PI/180).add(sun.target.position);
  }
  update("day",false,0);
  return {sun,update};
}

/** Tone-map the shaded pass while keeping diagnostic overlay colors literal. */
export function renderDaylight(renderer:WebGLRenderer,scene:Scene,camera:Camera) {
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 2.4;
  renderer.render(scene,camera);
  renderer.toneMapping = NoToneMapping;
}

export function fitEntityShadows(sun:DirectionalLight,model:Object3D) {
  const box = new Box3();
  model.updateMatrixWorld(true);
  model.traverse(node=>{
    if (node.receiveShadow) box.expandByObject(node);
  });
  sun.castShadow = !box.isEmpty();
  if (!sun.castShadow) return;
  const {center,radius} = box.getBoundingSphere(new Sphere());
  const span = Math.max(radius * 1.05,0.001);
  const direction = sun.position.clone().sub(sun.target.position).normalize();
  sun.target.position.copy(center);
  sun.position.copy(center).addScaledVector(direction,span*2);
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.normalBias = span * 0.0005;
  Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:span*0.5,far:span*3.5});
  sun.shadow.camera.updateProjectionMatrix();
}
