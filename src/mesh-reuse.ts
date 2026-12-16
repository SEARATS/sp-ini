import {Matrix4} from "three";
import type {Catalog} from "./catalog";
import {field,type IniEntry,type IniSection,type parse} from "./ini";
import {ignoredRules} from "./ini-edits";
import {compareShapes,localMatrix,objShape,type Pose,type Shape} from "./mesh-equivalence";
import type {MeshFiles,parseObj} from "./meshes";
import {modelResources,resourceFiles,type ModelResource} from "./model-resources";
import type {StockAssets,StockReuse} from "./stock-assets";
import {submodelOrder} from "./submodel-order";

type Doc=ReturnType<typeof parse>;
type Model=ReturnType<typeof parseObj>;
type Asset={
  name:string;root:string;entries:IniEntry[];triangles:number;safe:boolean;
  shape?:Shape;packed?:StockReuse[string];
};
export const reuseCode="duplicate-mesh";
export interface ReuseGroup {
  names:string[]; ids:string[]; reason:string; reusable:boolean;
}
export interface ReuseSummary {
  before:number;after:number;triangles:number;saved:number;groups:ReuseGroup[];
}
export interface ReuseFinding {
  entry:IniEntry; source:IniEntry; group:ReuseGroup; pose?:Pose;
}
type Root={model?:Model;names:Set<string>;packed?:StockReuse};
const simpleKeys=/^(mesh|position|rotation|scale|material|materialtexture(diffuse|normal|specular)|parent|resources(mesh|material)folder|rootmesh|isvisible|castshadows|hidewithactivedamagemodel|displaywhentransport)$/i;

function readPose(section:IniSection):Pose|undefined {
  function vector(name:string,fallback:number) {
    const key=field(section,name);
    if (!key) return [fallback,fallback,fallback];
    const parts=key.value.split(",");
    if (parts.length!==3 || parts.some(n=>!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(n.trim()))) return;
    const numbers=parts.map(n=>Math.fround(Number(n)));
    if (numbers.every(Number.isFinite)) return numbers;
  }
  const position=vector("position",0),rotation=vector("rotation",0),scale=vector("scale",1);
  if (position && rotation && scale?.every(s=>s>0)) return {position,rotation,scale};
}

function distinct(section:IniSection) {
  return !section.source && !section.keys.some(k=>k.repeated || k.source || /[{}]/.test(k.value)) &&
    new Set(section.keys.map(k=>k.name.toLowerCase())).size===section.keys.length;
}

function related(names:Set<string>,name:string) {
  const stem=name.toLowerCase();
  for (const value of names) {
    const s=value.toLowerCase();
    if (s===stem+"_d" || s.startsWith(stem+"_lod") || s.startsWith(stem+"_d_lod")) return true;
  }
  return false;
}

// Analyze only names the INI actually uses. The reader returns identifiers
// for packed assets and never sends geometry for this check.
export async function meshReuse(doc:Doc,catalog:Catalog,meshes:MeshFiles,stock?:StockAssets) {
  const findings:ReuseFinding[]=[];
  const summary:ReuseSummary={before:0,after:0,triangles:0,saved:0,groups:[]};
  const result={findings,summary,unused:[] as {entry:IniEntry;name:string}[]};
  const sections=new Map(doc.sections.map(s=>[s.name.toLowerCase(),s]));
  const models=sections.get("models");
  if (!models || !distinct(models) || doc.modifiers.length || sections.size!==doc.sections.length) return result;
  const {registered,list,late}=submodelOrder(doc);
  if (!registered.size || (list && (!distinct(list) || list.keys.length!==registered.size))) return result;
  const entries=[...registered.keys()].map(id=>field(sections.get(id),"mesh")).filter(k=>k?.value && !/^dummy$/i.test(k.value));
  if (!entries.length) return result;
  const names=[...new Set(entries.map(k=>k.value))].sort();
  const roots=new Map<string,Promise<Root>>();
  const load=(r:ModelResource)=>{
    if (!roots.has(r.key)) roots.set(r.key,(async ()=>{
      const files=catalog.preferred(resourceFiles(catalog,r));
      if (files.length) {
        if (files.length!==1 || r.ext!==".obj" || !/\.obj$/i.test(files[0].file.full)) return;
        const model:Model=await meshes.model(files[0].file);
        if (model) return {model,names:new Set(model.objects.filter(o=>o.faces.length).map(o=>o.name))};
      } else if (!r.ext && stock?.directory && names.length>1) {
        const packed=await stock.read("MeshReuse",JSON.stringify(names),r.stem);
        if (packed) return {packed,names:new Set(Object.keys(packed))};
      }
    })());
    return roots.get(r.key);
  };
  const assets=new Map<string,Asset>();
  const blocked=new Set<string>();
  for (const key of doc.entries) {
    if (key.section===list || (key.section===models && /^submodel\d+$/i.test(key.name)) ||
        (registered.has(key.section?.name.toLowerCase()) && /^mesh$/i.test(key.name))) continue;
    for (const token of key.value.toLowerCase().split(/[,;|\s]+/)) blocked.add(token);
    if (registered.has(key.value.toLowerCase())) blocked.add(key.value.toLowerCase());
  }
  function parentWorld(section:IniSection,seen=new Set<string>()):Matrix4|undefined {
    const id=field(section,"parent")?.value.toLowerCase();
    if (!id || /^(visibleparent|rootobject|models)$/.test(id) || id===field(models,"resourcesmesh")?.value.toLowerCase()) return new Matrix4();
    const parent=sections.get(id);
    if (!parent || !registered.has(id) || seen.has(id) || !distinct(parent) || late.has(id)) return;
    seen.add(id);
    const pose=readPose(parent);
    if (pose) return parentWorld(parent,seen)?.multiply(localMatrix(pose));
  }
  for (const entry of entries) {
    const options=modelResources(entry.section,models);
    for (const r of options) {
      const data=await load(r);
      if (!data) break; // Unknown primary lookup cannot prove a fallback.
      const name=entry.value;
      if (!data.names.has(name)) continue;
      const key=JSON.stringify([r.key,name]);
      if (!assets.has(key)) {
        const packed=data.packed?.[name];
        const object=data.model?.objects.find(o=>o.name===name);
        const shape=object && objShape(data.model,object,r.mirrorObjX);
        if (!shape && !packed) break;
        const safe=options.length===1 && !related(data.names,name) && !/(?:_d|_lod\d+)$/i.test(name) && !/nav_lights|landing_lights|flag/i.test(name);
        assets.set(key,{root:r.key,name,entries:[],shape,packed,triangles:shape?.triangles ?? packed.triangles,safe});
      }
      const asset=assets.get(key);
      if (options.length!==1 || !distinct(entry.section)) asset.safe=false;
      asset.entries.push(entry);
      break;
    }
  }
  const all=[...assets.values()].sort((a,b)=>b.entries.length-a.entries.length);
  summary.before=summary.after=all.length;
  summary.triangles=all.reduce((sum,a)=>sum+a.triangles,0);
  const leaders=new Map<string,Asset[]>();
  for (const target of all) {
    const bucket=target.packed ? "packed:"+target.packed.topology : "obj:"+target.shape.layout;
    let reused=0;
    const candidates=leaders.get(bucket) ?? [];
    const ordered=[...candidates.filter(a=>a.root===target.root),...candidates.filter(a=>a.root!==target.root)];
    for (const entry of target.entries) {
      if (ignoredRules(doc.lines[entry.line]).includes(reuseCode)) continue;
      const section=entry.section, id=section.name.toLowerCase(), parent=parentWorld(section), old=readPose(section);
      let best:ReuseFinding;
      for (const source of ordered) {
        const match=target.packed ? {kind:target.packed.exact && target.packed.exact===source.packed.exact ? "identical" : "review"} :
          compareShapes(source.shape,target.shape,old ?? {position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]},parent);
        if (!match) continue;
        const pose="pose" in match ? match.pose : undefined;
        const unsafe=source.root!==target.root ? "Different resource roots" :
          match.kind==="review" ? "Similar geometry or incompatible transforms" :
          !source.safe || !target.safe ? "Alternate source, LOD or damage variant" :
          !parent || !old || late.has(id) || section.keys.some(k=>!simpleKeys.test(k.name)) ? "Unverified transform or behavior" :
          pose && (blocked.has(id) || blocked.has(target.name.toLowerCase()) ||
            (field(section,"parent") && !field(section,"scale") && !parent.equals(new Matrix4()))) ? "Dependent attachment or inherited scale" : "";
        const group:ReuseGroup={names:[source.name,target.name],ids:[...source.entries,entry].map(k=>k.section.name.toLowerCase()),
          reason:unsafe || (pose ? "Compensated transform" : "Identical geometry"),reusable:!unsafe};
        if (!best || group.reusable) best={entry,source:source.entries[0],group,pose};
        if (group.reusable) break;
      }
      if (!best) continue;
      findings.push(best);
      summary.groups.push(best.group);
      if (best.group.reusable) reused++;
    }
    if (reused===target.entries.length) {summary.after--; summary.saved+=target.triangles;}
    else {candidates.push(target); leaders.set(bucket,candidates);}
  }
  // An OBJ importer still builds objects with faces after their last INI
  // reference is gone. Report that separately and never delete source data.
  const mentioned=new Set(doc.entries.flatMap(k=>[k.value,...k.value.split(",").map(t=>t.trim())]));
  for (const [root,pending] of roots) {
    const data=await pending;
    if (!data?.model) continue;
    const r=modelResources(models,models)[0];
    if (root!==r?.key) continue;
    for (const object of data.model.objects) {
      if (mentioned.has(object.name) || /_(?:d|lod\d+)$/i.test(object.name)) continue;
      const triangles=object.faces.reduce((n,f)=>n+f.indices.length-2,0);
      const candidates=all.filter(a=>a.root===root && a.shape?.triangles===triangles);
      if (!candidates.length) continue;
      const shape=objShape(data.model,object,r.mirrorObjX);
      const same=shape && candidates.find(a=>{
        const match=compareShapes(a.shape,shape,{position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]});
        return match && match.kind!=="review";
      });
      if (same) result.unused.push({entry:same.entries[0],name:object.name});
    }
  }
  return result;
}
