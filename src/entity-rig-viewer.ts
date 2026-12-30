import {perspectiveFitDistance,placeOrbitCamera} from "./preview-camera";
import { previewDaylight, renderDaylight } from "./preview-lighting";
import { Box3, BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial,
  LineSegments, LoadingManager, Mesh, PerspectiveCamera, Points, PointsMaterial, Scene, Sphere, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { exportRigScene } from "./entity-model";
import { assembledEntity, entityGeometry, transform } from "./entity-viewer";
import { applyDisplay, previewLayer } from "./preview-display";
import type { RigAssets } from "./export-rig";

/** Compact INI viewer for the live export. Geometry stays resident across role changes. */
export function createRigViewer(canvas: HTMLCanvasElement, assets: RigAssets) {
  const renderer = new WebGLRenderer({canvas, antialias:true, alpha:true});
  renderer.autoClear = false;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  const camera = new PerspectiveCamera(40, 1, 0.01, 10000);
  const controls = new OrbitControls(camera, canvas);
  const scene = new Scene(), guides = new Scene();
  previewDaylight(scene);
  const names = new Map(assets.names), geometry = assets.geometry.map(entityGeometry);
  const shared = new Set(geometry), manager = new LoadingManager(), bounds = new Sphere();
  let model: Group, framed = false, links = true;
  let view:ReturnType<typeof assembledEntity>,rig:ReturnType<typeof exportRigScene>;
  let restore:(()=>void)|undefined;

  function draw() {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    renderer.clear();
    camera.layers.set(previewLayer.mesh);
    renderDaylight(renderer,scene,camera);
    renderer.clearDepth();
    camera.layers.set(previewLayer.collider);
    renderer.render(scene, camera);
    camera.layers.set(previewLayer.mesh);
    if (links&&!restore) { renderer.clearDepth(); renderer.render(guides, camera); }
  }
  function fit() {
    if (bounds.isEmpty()) return;
    const distance=perspectiveFitDistance(camera,Math.max(bounds.radius,0.01));
    placeOrbitCamera(camera,controls,bounds.center,distance);
    camera.near = distance / 10000; camera.far = distance * 1000;
    camera.updateProjectionMatrix();
    controls.update();
    draw();
    framed = true;
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w,h,false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!framed && !bounds.isEmpty()) fit(); else draw();
  }
  function clear() {
    for (const group of [model, guides]) group?.traverse(object => {
      if (!(object instanceof Mesh || object instanceof LineSegments || object instanceof Points)) return;
      if (!shared.has(object.geometry)) object.geometry.dispose();
      for (const material of [object.material].flat()) material.dispose();
    });
    if (model) scene.remove(model);
    model = undefined;view=undefined;rig=undefined;restore=undefined;
    guides.clear();
    bounds.makeEmpty();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener("change",draw);
  resize();
  return {
    fit,
    showLinks(value: boolean) { links = value; draw(); },
    deflect(name:string,axis:string,base:number|undefined,offset:number) {
      restore?.();restore=undefined;
      const part=name&&rig?.parts.find(p=>p.id===name.toLowerCase());
      if(part) {
        const node=view.nodes.get(part.id),i="XYZ".indexOf(axis);
        const rotation=part.rotation.slice() as typeof part.rotation;
        rotation[i]=(base??rotation[i])+offset;
        transform(node,part.position,rotation);
        restore=()=>transform(node,part.position,part.rotation);
      }
      draw();
    },
    update(ini: string) {
      clear();
      if (!ini) { draw(); return ""; }
      rig = exportRigScene(ini, names);
      view = assembledEntity(rig, manager, geometry);
      model = view.model;
      scene.add(model);
      applyDisplay(model, new Map(rig.parts.map(p => [p.id,p.collider])), new Set(),
        {meshes:true,colliders:true,meshWireframe:false,colliderWireframe:true});
      const pivots: number[] = [], segments: number[] = [], box = new Box3().setFromObject(model);
      const point = new Vector3(), parent = new Vector3();
      for (const part of rig.parts) {
        view.nodes.get(part.id).getWorldPosition(point);
        box.expandByPoint(point);
        pivots.push(point.x, point.y, point.z);
        if (part.parent) {
          view.nodes.get(part.parent).getWorldPosition(parent);
          segments.push(parent.x, parent.y, parent.z, point.x, point.y, point.z);
        }
      }
      const positions = (values: number[]) => new BufferGeometry().setAttribute("position",new Float32BufferAttribute(values,3));
      guides.add(new LineSegments(positions(segments), new LineBasicMaterial({color:0x59c5ff})),
        new Points(positions(pivots), new PointsMaterial({color:0xffda80,size:5,sizeAttenuation:false})));
      box.getBoundingSphere(bounds);
      if (!framed) resize(); else draw();
      return rig.warnings.join("\n");
    },
    dispose() {
      observer.disconnect(); controls.dispose(); clear();
      geometry.forEach(mesh => mesh.dispose());
      renderer.dispose();
    }
  };
}
