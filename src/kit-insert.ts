import {parse} from "./ini";
import {kitSections,type KitPart} from "./kitbash-library";
import type {PlacedMember} from "./kit-assembly-placement";

export function kitInsertion(text:string,item:KitPart|PlacedMember[],point:number[],eol:string) {
  if (!Array.isArray(point) || point.length!==3 || !point.every(n=>Number.isFinite(n) && Math.abs(n)<1e6))
    throw Error("Invalid drop position.");
  const doc=parse(text), models=doc.sections.filter(s=>/^models$/i.test(s.name));
  const lists=doc.sections.filter(s=>/^submodels$/i.test(s.name));
  if (models.length!==1 || lists.length>1) throw Error("Open a single model definition to place parts.");
  const list=lists[0], host=list ?? models[0];
  const count=host.keys.find(k=>/^numberofsubmodels$/i.test(k.name));
  const indexed=host.keys.filter(k=>/^submodel\d+$/i.test(k.name));
  const legacy=!list && (!!count || indexed.length>0);
  if (legacy && (!count || Number(count.value)!==indexed.length ||
      indexed.some((_,i)=>!indexed.some(k=>k.name.toLowerCase()==="submodel"+(i+1)))))
    throw Error("Check the legacy submodel count before adding a part.");
  const used=new Set([...doc.sections.map(s=>s.name),...host.keys.map(k=>k.value)].map(s=>s.toLowerCase()));
  const vector=(v:number[],precision=8)=>{
    if (v.length!==3 || !v.every(Number.isFinite)) throw Error("Invalid assembly transform.");
    return v.map(n=>Number(n.toFixed(precision))).join(",");
  };
  const members=Array.isArray(item)?item.map(m=>m.part):[item];
  if (!members.length) throw Error("Empty assembly.");
  const names:string[]=[];
  const section=members.map((part,i)=>{
    if (Object.values(part).some(v=>typeof v==="string" && /[\r\n]/.test(v))) throw Error("Invalid mesh reference.");
    const pose=Array.isArray(item)?item[i]:undefined;
    const transform=["Position="+(i?vector(pose.position):vector(point,6))];
    if (pose) transform.push("Rotation="+vector(pose.rotation),"Scale="+vector(pose.scale));
    else if (part.scale) transform.push("Scale="+part.scale);
    const lines=kitSections([part],false,new Map([[part.id,transform]])).split("\n");
    const base=lines.shift().slice(1,-1);
    if (!base || lines.some(l=>/[\r\n]/.test(l) || !/^(Parent|ResourcesMeshFolder|RootMesh|Mesh|ResourcesMaterialFolder|Material|MaterialTextureDiffuse|MaterialTextureSpecular|MaterialTextureNormal|Position|Rotation|Scale)=.+$/.test(l)))
      throw Error("Invalid mesh reference.");
    let name=base;
    for(let suffix=2;used.has(name.toLowerCase());suffix++) name=base+"_"+suffix;
    used.add(name.toLowerCase());
    names.push(name);
    if (i) lines[0]="Parent="+names[0];
    return ["["+name+"]",...lines].join(eol);
  }).join(eol+eol);
  let index=indexed.reduce((n,k)=>Math.max(n,Number(k.name.slice(8))),0);
  const entry=names.map(name=>"SubModel"+(++index)+"="+name).join(eol);
  const changes:{line:number;start:number;length:number;text:string}[]=[];
  const append=(line:number,value:string)=>changes.push({line,start:doc.lines[line].length,length:0,text:value});
  if (legacy) changes.push({line:count.line,start:count.valueStart,length:count.value.length,text:String(index)});
  const last=doc.lines.length-1;
  const insertAt=host.keys.at(-1)?.line ?? host.line;
  const existing=list || legacy;
  if (existing && insertAt!==last) append(insertAt,eol+entry);
  append(last,(doc.lines[last]?eol:"")+(!existing?"[Submodels]"+eol+entry+eol:insertAt===last?entry+eol:"")+eol+section+eol);
  return {name:names[0],changes};
}
