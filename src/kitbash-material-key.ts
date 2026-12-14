import type {KitPart} from "./kitbash-library";

export function usesAirbaseRadarAtlas(part:Pick<KitPart,"source"|"rel"|"mesh"|"material"|"materialFolder"|"diffuse">) {
  return part.source==="Vanilla" && part.rel.replaceAll("\\","/").toLowerCase()==="scenery/airbase_1.ini" &&
    part.mesh==="airbase_1_radar" && part.material==="usn_parts" && !part.diffuse &&
    /^ships\/materials\/?$/i.test(part.materialFolder.replaceAll("\\","/"));
}

export function kitMaterialKey(part:KitPart) {
  return JSON.stringify([part.uri,part.materialFolder,part.material,part.diffuse,...(part.material?[]:[part.root,part.mesh])]);
}
