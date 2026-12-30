import {test} from "node:test";
import assert from "node:assert/strict";
import {BoxGeometry,Group,HemisphereLight,Mesh,PerspectiveCamera,Scene,Sphere,Vector3} from "three";
import {saveOrbit,unitTopView} from "../src/preview-camera";
import {fitEntityShadows,previewDaylight} from "../src/preview-lighting";

test("rotating sunlight preserves a fitted model's shadow volume and resets exactly",()=>{
  const scene=new Scene(), {sun,update}=previewDaylight(scene);
  const sky=scene.children.find(c=>c instanceof HemisphereLight);
  const hull=new Mesh(new BoxGeometry(15,10,170));
  hull.position.set(0,-3,42);
  hull.receiveShadow=true;
  fitEntityShadows(sun,hull);
  const start=sun.position.clone(),centre=sun.target.position.clone(),ground=sky.groundColor.clone();
  update("day",true,0);
  assert.ok(!ground.equals(sky.groundColor));
  assert.equal(sun.intensity,3.6);
  update("night",true,180);
  assert.ok(sun.intensity<1);
  assert.ok(sun.target.position.equals(centre));
  assert.ok(Math.abs(sun.position.distanceTo(centre)-start.distanceTo(centre))<1e-8);
  assert.ok(sun.position.x>centre.x && start.x<centre.x);
  update("day",false,0);
  assert.ok(ground.equals(sky.groundColor));
  assert.ok(sun.position.distanceTo(start)<1e-8);
});

test("successive cancelled preview frames restore orbit, clipping and bounds",()=>{
  const camera=new PerspectiveCamera(42,1,.1,100);
  camera.position.set(2,8,4);
  const controls={target:new Vector3(1,3,5),maxDistance:50,update(){return true;}};
  const bounds=new Sphere(new Vector3(1,2,3),5);
  for (let i=0;i<3;i++) {
    const cancel=saveOrbit(camera,controls,bounds);
    camera.position.setScalar(22);
    controls.target.setScalar(9);
    controls.maxDistance=200;
    camera.near=1;
    camera.far=400;
    bounds.radius=200;
    cancel();
    assert.deepEqual(camera.position.toArray(),[2,8,4]);
    assert.deepEqual(controls.target.toArray(),[1,3,5]);
    assert.deepEqual([camera.near,camera.far,bounds.radius,controls.maxDistance],[.1,100,5,50]);
  }
});

test("Top keeps the longest unit axis horizontal and fits the available width or height",()=>{
  for(const [width,length] of [[14,120],[120,14],[60,50]])for(const aspect of [.8,1.8,3]) {
    const camera=new PerspectiveCamera(34,aspect,.1,2000),unit=new Group();
    unit.rotation.y=1.23;
    unit.position.set(43,6,42);
    const hull=new Mesh(new BoxGeometry(width,6,length)),mast=new Mesh(new BoxGeometry(2,30,2));
    hull.position.set(3,0,7);
    mast.position.set(3,15,7);
    unit.add(hull,mast);
    const {target,direction,distance}=unitTopView(unit,[hull,mast],camera);
    camera.position.copy(target).addScaledVector(direction,distance);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const axis=width>length?new Vector3(1,0,0):new Vector3(0,0,1);
    const tip=unit.localToWorld(axis).project(camera),base=unit.localToWorld(new Vector3()).project(camera);
    assert.ok(Math.abs(tip.y-base.y)<1e-6);
    let extent=0;
    for(const mesh of [hull,mast]) {
      const vertices=mesh.geometry.getAttribute("position");
      for(let i=0;i<vertices.count;i++) {
        const p=mesh.localToWorld(new Vector3().fromBufferAttribute(vertices,i)).project(camera);
        extent=Math.max(extent,Math.abs(p.x),Math.abs(p.y));
      }
    }
    assert.ok(Math.abs(extent-.9)<.001);
    assert.equal(unit.rotation.y,1.23);
    assert.deepEqual(unit.position.toArray(),[43,6,42]);
  }
});
