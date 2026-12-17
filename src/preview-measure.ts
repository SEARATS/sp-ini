import {Box3,BufferGeometry,Group,Matrix4,Mesh,PerspectiveCamera,Scene,Sphere,Vector3,WebGLRenderer} from "three";
import {MeshBVH} from "three-mesh-bvh";
import {renderDaylight} from "./preview-lighting";
import {previewLayer} from "./preview-display";
import {perspectiveFitDistance} from "./preview-camera";
import type {Capture} from "./preview-mcp";

type Nodes=Map<string,Group>;
function surface(nodes:Nodes,id:string) {
  const mesh=nodes.get(id)?.children.find(c=>c instanceof Mesh && c.userData.partId===id);
  if(!(mesh instanceof Mesh)) throw Error("No mesh for part "+id);
  mesh.updateWorldMatrix(true,false);
  return mesh;
}

// Work in world space even for non-uniformly scaled kitbash parts. Never reorder
// the viewer's shared index buffers. Reuse acceleration until a part moves.
const trees=new WeakMap<Mesh,{source:BufferGeometry;pose:Matrix4;tree:MeshBVH}>();
function worldMesh(mesh:Mesh) {
  const prior=trees.get(mesh);
  if(prior?.source===mesh.geometry && prior.pose.equals(mesh.matrixWorld)) return prior.tree;
  const geometry=new BufferGeometry();
  geometry.setAttribute("position",mesh.geometry.getAttribute("position").clone());
  if(mesh.geometry.index) geometry.setIndex(mesh.geometry.index.clone());
  geometry.applyMatrix4(mesh.matrixWorld);
  const tree=new MeshBVH(geometry);
  geometry.boundsTree=tree;
  trees.set(mesh,{source:mesh.geometry,pose:mesh.matrixWorld.clone(),tree});
  return tree;
}

export function clearance(nodes:Nodes,first:string,second:string) {
  if(first===second) throw Error("Choose two different parts.");
  const a=worldMesh(surface(nodes,first)),b=worldMesh(surface(nodes,second));
  const result=a.closestPointToGeometry(b.geometry,new Matrix4(),undefined,undefined,1e-9);
  if(!result || !Number.isFinite(result.distance)) throw Error("Cannot measure these parts.");
  return {first,second,distance:result.distance,contact:result.distance<=1e-9,units:"scene"};
}

const directions={front:[0,0,1],rear:[0,0,-1],left:[1,0,0],right:[-1,0,0],
  top:[0,1,0],underside:[0,-1,0],quarter:[1,0.55,1]};
export function capturePreview(renderer:WebGLRenderer,scene:Scene,camera:PerspectiveCamera,
    bounds:Sphere,nodes:Nodes,{view,focus}:Capture,restore:()=>void) {
  const copy=camera.clone(),canvas=renderer.domElement;
  if(!canvas.width || !canvas.height) throw Error("Preview canvas is hidden.");
  if(view!=="current" || focus) {
    const extent=focus ? new Box3().setFromObject(surface(nodes,focus)).getBoundingSphere(new Sphere()) : bounds;
    const direction=view==="current" ? camera.getWorldDirection(new Vector3()).negate() : new Vector3(...directions[view]);
    copy.clearViewOffset();
    copy.aspect=canvas.width/canvas.height;
    if(!direction.x && !direction.z) copy.up.set(0,0,-Math.sign(direction.y));
    const distance=perspectiveFitDistance(copy,Math.max(extent.radius,1e-5));
    copy.position.copy(extent.center).addScaledVector(direction.normalize(),distance);
    copy.near=distance/1000;
    copy.far=distance+4*bounds.radius;
    copy.lookAt(extent.center);
    copy.updateProjectionMatrix();
  }
  copy.layers.set(previewLayer.mesh);
  const output=document.createElement("canvas"),scale=Math.min(1,1600/Math.max(canvas.width,canvas.height));
  output.width=Math.max(1,Math.round(canvas.width*scale));
  output.height=Math.max(1,Math.round(canvas.height*scale));
  try {
    renderer.clear();
    renderDaylight(renderer,scene,copy);
    output.getContext("2d").drawImage(canvas,0,0,output.width,output.height);
    return output.toDataURL("image/png").split(",")[1];
  } finally {restore();}
}
