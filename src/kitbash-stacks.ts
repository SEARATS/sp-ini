import type {KitPart} from "./kitbash-library";

export function meshStacks(parts:KitPart[],near:boolean) {
  const exact=new Map<string,KitPart[]>(),groups:KitPart[][]=[];
  const candidates=new Map<number,KitPart[]>();
  for (const part of parts) {
    const profile=part.profile;
    if (!profile || part.pickCount!==1) {groups.push([part]);continue;}
    const known=exact.get(profile.geometryId);
    if (known) {known.push(part);continue;}
    let group:KitPart[];
    if (near && profile.stackId!==undefined) {
      group=candidates.get(profile.stackId);
      if (!group) candidates.set(profile.stackId,group=[]);
    }
    if (!group) group=[];
    if (!group.length) groups.push(group);
    group.push(part);
    exact.set(profile.geometryId,group);
  }
  return groups;
}
