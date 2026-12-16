import {DoubleSide,Matrix3,Mesh,MeshPhongMaterial,type Object3D,Vector3} from "three";
import type {EntityScene,Vector} from "./entity-model";
import {entityGeometry} from "./entity-viewer";

// Parent=RootObject resolves to [Models]. Round once, at the INI's precision.
export function placementPoint(mesh:Mesh,hit:Vector3,normal:Vector3,surface:boolean) {
  const parent=mesh.parent;
  parent.updateWorldMatrix(true,false);
  const geometry=mesh.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const center=geometry.boundingBox.getCenter(new Vector3());
  const target=hit.clone();
  if (surface) {
    // Project vertices onto the contact normal without transforming each into world space.
    const axis=normal.clone().applyMatrix3(new Matrix3().setFromMatrix4(parent.matrixWorld).transpose()).multiply(mesh.scale);
    const vertices=geometry.getAttribute("position");
    let min=Infinity;
    for (let i=0;i<vertices.count;i++) {
      min=Math.min(min,vertices.getX(i)*axis.x+vertices.getY(i)*axis.y+vertices.getZ(i)*axis.z);
    }
    target.addScaledVector(normal,center.dot(axis)-min);
  }
  const local=parent.worldToLocal(target).sub(center.multiply(mesh.scale));
  return [-local.x,local.y,local.z].map(n=>Number(n.toFixed(6))) as Vector;
}

export function placementGhost(parent:Object3D,data:EntityScene["geometry"][number],scale:Vector,explicitScale:boolean) {
  const material=new MeshPhongMaterial({color:0xffda82,emissive:0x534019,transparent:true,
    opacity:0.68,depthWrite:false,side:DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  const mesh=new Mesh(entityGeometry(data),material);
  mesh.name="Kit placement preview";
  mesh.userData.placementGhost=true;
  mesh.visible=false;
  mesh.raycast=()=>{};
  if (scale) {
    mesh.scale.fromArray(scale);
    // Packed mesh scale is in world units unless Scale was explicitly authored.
    if (!explicitScale) for (const axis of ["x","y","z"] as const) {
      if (parent.scale[axis]) mesh.scale[axis]/=parent.scale[axis];
    }
  }
  parent.add(mesh);
  return {
    mesh,
    move(point?:Vector) {
      mesh.visible=!!point;
      if (point) mesh.position.set(-point[0],point[1],point[2]);
    },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
    }
  };
}
