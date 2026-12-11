import type {KitPart} from "./kitbash-library";

export function usesAirbaseRadarAtlas(part:KitPart) {
  return part.source==="Vanilla" && part.rel.toLowerCase()==="scenery/airbase_1.ini" &&
    part.mesh==="airbase_1_radar" && part.material==="usn_parts" && !part.diffuse;
}

export function kitMaterialKey(part:KitPart) {
  return JSON.stringify([part.uri,part.materialFolder,part.material,part.diffuse,...(part.material?[]:[part.root,part.mesh])]);
}
