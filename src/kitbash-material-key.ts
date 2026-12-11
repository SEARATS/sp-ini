import type {KitPart} from "./kitbash-library";

export function kitMaterialKey(part:KitPart) {
  return JSON.stringify([part.uri,part.materialFolder,part.material,part.diffuse,...(part.material?[]:[part.root,part.mesh])]);
}
