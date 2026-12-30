import {previewColors,type PreviewColor} from "./preview-colors";
import { MeshPhongMaterial, Mesh, type Color, type Material, type Object3D } from "three";
import { isColliderName } from "./mesh-names";
import { missingTextureColors, type MissingTextureColor } from "./missing-textures";

export const previewLayer = { mesh:0, collider:1, widget:2, highlight:3, arc:4, route:5, elevator:6, aircraft:7, zone:8 } as const;

// World-space guide sizes in Sea Power units.
export const previewSize = {arcRadius:0.225, aircraftSide:0.03, widget:0.024, taxiWidth:0.006} as const;

export function placeAircraftMarker(cube:Object3D, root:Object3D, [x,y,z]:readonly number[],heading=0) {
  root.localToWorld(cube.position.set(-x,y,z));
  root.getWorldQuaternion(cube.quaternion);
  cube.rotateY(-heading*Math.PI/180);
  cube.translateY(previewSize.aircraftSide/2);
  cube.scale.setScalar(previewSize.aircraftSide);
}

export interface DisplaySettings {
  lighting?:{preset:string;angle:number;ocean:boolean};
  meshes: boolean;
  colliders: boolean;
  objects?: boolean;
  arcs?: boolean;
  taxiPaths?: boolean;
  deckZones?: boolean;
  airPaths?: boolean;
  meshWireframe: boolean;
  elevatorStyle?:"colored"|"wireframe"|"shaded";
  meshColored?: boolean;
  colliderWireframe: boolean;
  missingTextureColor?: MissingTextureColor;
}

export function colorEntityMesh(material:MeshPhongMaterial, role:PreviewColor, colored:boolean, missing?:MissingTextureColor) {
  const tint=colored ? previewColors[role] : undefined;
  material.userData.systemTint=tint;
  material.emissive.set(tint ?? 0).multiplyScalar(0.20);
  if (tint) material.color.set(tint);
  else if (material.userData.baseTint) material.color.set(material.userData.baseTint);
  else material.color.setHex(material.userData.missingDiffuse ? missingTextureColors[missing ?? "grey"] : material.map ? 0xffffff : 0xaaaaaa);
}

export function applyDisplay(model: Object3D, categories: Map<string, boolean>, hidden: Set<string>, settings: DisplaySettings) {
  const used = new Set<Material>();
  const alternate = new Map<Material, Material>();
  function styled(material: Material, wireframe: boolean, collider: boolean) {
    if (!("wireframe" in material)) return material;
    if ("color" in material) {
      const base = material.userData.objBaseColor;
      const color = collider && base !== undefined ? 0xff833d : material.userData.missingDiffuse
        ? missingTextureColors[settings.missingTextureColor ?? "grey"] : base;
      if (color !== undefined && !material.userData.systemTint) (material.color as Color).setHex(color);
    }
    // An FBX may assign the same material to a visible surface and its collider.
    if (used.has(material) && material.wireframe !== wireframe) {
      if (!alternate.has(material)) alternate.set(material, Object.assign(material.clone(), {wireframe}));
      return alternate.get(material);
    }
    material.wireframe = wireframe;
    used.add(material);
    return material;
  }
  model.traverse(node => {
    if (!("geometry" in node) || node.userData.placementGhost) return;
    const id = node.userData.partId ?? String((node as Object3D & {ID?: number}).ID);
    if (node.userData.deckZone) {
      if (settings.deckZones && !hidden.has(id)) node.layers.set(previewLayer.zone);
      else node.layers.disableAll();
      return;
    }
    if (node.userData.platformOverlay) {
      if (settings.elevatorStyle) {
        node.userData.renderMode=settings.elevatorStyle;
        node.visible=settings.elevatorStyle==="colored";
      }
      if (settings.meshes && !hidden.has(id)) node.layers.set(previewLayer.elevator);
      else node.layers.disableAll();
      return;
    }
    const collider = categories.get(id) ?? isColliderName(node.userData.originalName || node.name);
    const widget = node.userData.widget;
    const hasVisibleCollider = widget && settings.colliders && node.userData.colliderIds?.some((partId:string)=>!hidden.has(partId));
    const visible = node.userData.routeKind ? settings.objects && settings[node.userData.routeKind] :
      widget ? settings.objects && !hasVisibleCollider : collider ? settings.colliders : settings.meshes;
    // A parent's layer does not hide its children.
    if (visible && !hidden.has(id)) node.layers.set(node.userData.routeKind ? previewLayer.route :
      widget ? previewLayer.widget : collider ? previewLayer.collider : previewLayer.mesh);
    else node.layers.disableAll();
    if (!widget && node instanceof Mesh) {
      const elevator=node.userData.elevatorSurface && settings.elevatorStyle;
      if (elevator && node.material instanceof MeshPhongMaterial) colorEntityMesh(node.material,undefined,false,settings.missingTextureColor);
      else if (node.userData.meshRole && node.material instanceof MeshPhongMaterial)
        colorEntityMesh(node.material,node.userData.meshRole,!!settings.meshColored,settings.missingTextureColor);
      const wireframe = elevator ? elevator==="wireframe" : collider ? settings.colliderWireframe : settings.meshWireframe;
      node.material = Array.isArray(node.material) ? node.material.map(m => styled(m, wireframe, collider)) : styled(node.material, wireframe, collider);
    }
  });
}
