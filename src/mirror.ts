import type {EntityPart,Vector} from "./entity-model";
import {parse,type IniSource} from "./ini";

type Pose=Pick<EntityPart,"position"|"rotation"|"scale">;

// S R D = (S R S) (S D). Conjugation reverses the other two Euler
// angles, independent of the parent's rotation or nonuniform scale.
export function mirrorPose(pose:Pose,axis:number):Pose {
  if (![0,1,2].includes(axis)) throw Error("Select a local mirror plane.");
  const flip=(values:Vector,angle=false)=>values.map((v,i)=>{
    if (!Number.isFinite(v)) throw Error("Invalid mirror pose.");
    return ((axis===i)!==angle ? -v : v) || 0;
  }) as Vector;
  return {position:flip(pose.position),rotation:flip(pose.rotation,true),scale:flip(pose.scale)};
}

export function mirrorEdits(text:string,source:IniSource,part:EntityPart,axis:number,eol:string,reserved:string[]) {
  const doc=parse(text);
  const section=doc.sections.find(s=>s.line===source.line && s.name===source.header);
  const list=doc.sections.find(s=>/^submodels$/i.test(s.name)) ?? doc.sections.find(s=>/^models$/i.test(s.name));
  const refs=list?.keys.filter(k=>k.value.toLowerCase()===part.id);
  if (part.inheritedKeys) throw Error("Mirroring requires a complete local section.");
  if (!section || part.collider || part.id==="models" || !part.meshName || !list || refs?.length!==1 ||
      list.keys.some(k=>k.repeated) || section.keys.some(k=>k.repeated))
    throw Error("Choose a directly declared local submodel.");
  const taken=new Set([...reserved,...doc.sections.map(s=>s.name),...list.keys.map(k=>k.value)].map(s=>s.toLowerCase()));
  const keys=new Set(list.keys.map(k=>k.name.toLowerCase()));
  let i=1;
  while (taken.has(part.id+"_mirror"+i) || keys.has("submodel_mirror"+i)) i++;
  const name=section.name+"_Mirror"+i;
  const pose=mirrorPose(part,axis);
  const lines=["["+name+"]",...section.keys.filter(k=>!/^(position|rotation|scale)$/i.test(k.name)).map(k=>doc.lines[k.line]),
    "Position="+pose.position.join(","),"Rotation="+pose.rotation.join(","),"Scale="+pose.scale.join(",")];
  const last=section.keys.at(-1)?.line ?? section.line;
  const insert=(line:number,value:string)=>({line,start:doc.lines[line].length,length:0,text:eol+value});
  const duplicate=insert(last,eol+lines.join(eol));
  if (/^models$/i.test(list.name)) {
    const counts=list.keys.filter(k=>/^numberofsubmodels$/i.test(k.name));
    const count=Number(counts[0]?.value);
    if (counts.length!==1 || !Number.isSafeInteger(count) || count<1 || count>=list.keys.length ||
        keys.has("submodel"+(count+1)) || !/^submodel\d+$/i.test(refs[0].name))
      throw Error("Fix NumberOfSubModels and numbered references before mirroring.");
    const key=counts[0];
    return [{line:key.line,start:key.valueStart,length:key.value.length,text:String(count+1)},
      insert(refs[0].line,"SubModel"+(count+1)+"="+name),duplicate];
  }
  return [insert(refs[0].line,"SubModel_Mirror"+i+"="+name),duplicate];
}
