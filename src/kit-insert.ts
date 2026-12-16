import {parse} from "./ini";
import {kitSections,type KitPart} from "./kitbash-library";

export function kitInsertion(text:string,part:KitPart,point:number[],eol:string) {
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
  const position=point.map(n=>Number(n.toFixed(6))).join(",");
  if (Object.values(part).some(v=>typeof v==="string" && /[\r\n]/.test(v))) throw Error("Invalid mesh reference.");
  const lines=kitSections([part]).split("\n");
  const base=lines.shift().slice(1,-1);
  if (!base || lines.some(l=>/[\r\n]/.test(l) || !/^(Parent|ResourcesMeshFolder|RootMesh|Mesh|ResourcesMaterialFolder|Material|MaterialTextureDiffuse|MaterialTextureSpecular|MaterialTextureNormal|Position|Scale)=.+$/.test(l)))
    throw Error("Invalid mesh reference.");
  let name=base;
  for(let i=2;used.has(name.toLowerCase());i++) name=base+"_"+i;
  const section=["["+name+"]",...lines.map(line=>line.startsWith("Position=")?"Position="+position:line)].join(eol);
  const index=indexed.reduce((n,k)=>Math.max(n,Number(k.name.slice(8))),0)+1;
  const entry="SubModel"+index+"="+name;
  const changes:{line:number;start:number;length:number;text:string}[]=[];
  const append=(line:number,value:string)=>changes.push({line,start:doc.lines[line].length,length:0,text:value});
  if (legacy) changes.push({line:count.line,start:count.valueStart,length:count.value.length,text:String(index)});
  const last=doc.lines.length-1;
  const insertAt=host.keys.at(-1)?.line ?? host.line;
  const existing=list || legacy;
  if (existing && insertAt!==last) append(insertAt,eol+entry);
  append(last,(doc.lines[last]?eol:"")+(!existing?"[Submodels]"+eol+entry+eol:insertAt===last?entry+eol:"")+eol+section+eol);
  return {name,changes};
}
