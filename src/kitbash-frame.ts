import {Group} from "three";
import type {KitMember} from "./kitbash-assets";

export function memberFrame(anchor:Group,chain:KitMember["chain"]) {
  let parent=anchor;
  for (const {position,quaternion,scale} of chain) {
    const frame=new Group();
    frame.position.set(-position[0],position[1],position[2]);
    frame.quaternion.set(quaternion[0],-quaternion[1],-quaternion[2],quaternion[3]);
    frame.scale.fromArray(scale);parent.add(frame);parent=frame;
  }
  return parent;
}
