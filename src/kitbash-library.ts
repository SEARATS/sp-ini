import type {MeshProfile} from "./kitbash-profile";
import {bindMeshSystems,type MeshSystem} from "./kitbash-systems";
import {createHash} from "node:crypto";
import {posix as path} from "node:path";
import {activeText,field,type parse} from "./ini";
import type {CatalogFile} from "./catalog";
import {modelResourcePath} from "./model-resource-path";
import {entityParts,type EntityPart} from "./entity-model";
import {fittingLabel,hullFittings} from "./kitbash-fittings";

type LocalPose=Pick<EntityPart,"position"|"rotation"|"scale"> & {scaleMember?:number};
export interface HullAssembly {
  name:string;
  members:{id:string;mesh:string;label:string;parent?:number}[];
}

export interface KitPart {
  id:string; mesh:string; section:string; donor:string; source:string; family:string;
  uri:string; rel:string; line:number; folder:string; root:string; material:string;
  materialFolder:string; diffuse:string; scale:string; role:"Body"|"Submodel";
  profile?:MeshProfile;
  assembly?:HullAssembly;
  assemblyDimensions?:number[];
  assemblyPose?:LocalPose[];
  shapeTags?:string[];
  bindingSections?:string[];localizedNames?:string[];
  systems?:MeshSystem[];systemTags?:string[];systemLabels?:string[];
  primary?:{folder:string;root:string};
  origin?:"packed"|"loose"; sourceUri?:string; specular?:string; normal?:string;
  nations?:string[]; hullName?:string; hullClass?:string; groundVehicle?:boolean; airfield?:boolean; landSubtype?:string; meshSize?:number; pickCount?:number;
}

export function donorNations(doc:ReturnType<typeof parse>) {
  return [...new Set(doc.sections.filter(s=>/^(general|default|variant\d+|squadron\d+)$/i.test(s.name))
    .map(s=>field(s,"nation")?.value.trim().toUpperCase()).filter(Boolean))];
}

/** Index references, not vertex buffers. A donor's material and texture override are part of the reference. */
export function donorMeshes(file:CatalogFile,doc:ReturnType<typeof parse>):KitPart[] {
  const sections=new Map(doc.sections.map(section=>[section.name.toLowerCase(),section]));
  const models=sections.get("models");
  // Cargo modules declare their own model and material paths without a [Models] section.
  const modules=!models && /(?:^|[\\/])systems[\\/]cargo\.ini$/i.test(file.rel);
  if (!models && !modules) return [];
  const submodels=sections.get("submodels");
  const declared=new Set((submodels?.keys ?? models?.keys.filter(k=>/^submodel(?:\d|_)/i.test(k.name)) ?? []).map(k=>k.value.toLowerCase()));
  const donor=path.basename(file.rel.replaceAll("\\","/")).replace(/\.ini$/i,"");
  const category=file.rel.toLowerCase().replaceAll("\\","/").split("/").at(-2);
  const general=doc.sections.find(s=>/^general$/i.test(s.name));
  const unit=field(general,"unittype")?.value.toLowerCase();
  const family=({vessels:"Vessels",aircraft:"Aircraft",land_units:"Land units",ammunition:"Ammunition",biologic:"Biologics"})[category] ??
    ({vessel:"Vessels",submarine:"Vessels",aircraft:"Aircraft",helicopter:"Aircraft",landunit:"Land units"})[unit] ?? "Other";
  const tag=field(doc.sections.find(s=>/^tacview$/i.test(s.name)),"tag")?.value ?? "";
  const landSubtype=field(general,"landunitsubtype")?.value.trim();
  const mobility=field(general,"ismobile")?.value;
  const airfield=family==="Land units" && /^airbase$/i.test(landSubtype??"");
  const groundVehicle=family==="Land units" && !/^(airbase|port)$/i.test(landSubtype??"") &&
    (mobility ? /^(true|1|yes)$/i.test(mobility) : /^mobileunit$/i.test(landSubtype??"") ||
      !landSubtype && tag.split("+").some(t=>t.trim().toLowerCase()==="vehicle"));
  const nations=donorNations(doc);
  const parts:KitPart[]=[];
  for (const section of sections.values()) {
    const body=section===models;
    if (!modules && !body && !declared.has(section.name.toLowerCase())) continue;
    const mesh=body ? field(models,"resourcesmesh") ?? field(models,"mesh") : field(section,"mesh");
    if (!mesh?.value || /^dummy$/i.test(mesh.value)) continue;
    const alternate=!body && field(section,"rootmesh")?.value && field(section,"resourcesmeshfolder")?.value;
    if (modules && !alternate) continue;
    const folder=(alternate ? field(section,"resourcesmeshfolder") : field(models,"resourcesfolder"))?.value ?? "";
    const root=(alternate ? field(section,"rootmesh") : field(models,"resourcesroot") ?? field(models,"resourcesmesh"))?.value ?? "";
    if (!root) continue;
    const material=field(section,body ? "resourcesmaterial" : "material")?.value ?? "";
    const materialFolder=(field(section,"resourcesmaterialfolder") ?? field(models,"resourcesmaterialfolder") ?? field(models,"resourcesfolder"))?.value ?? "";
    const diffuse=field(section,"materialtexturediffuse")?.value ?? "";
    const scale=field(section,"scale")?.value ?? "";
    const id=createHash("sha256").update(JSON.stringify([file.uri,section.name,mesh.value])).digest("hex").slice(0,32);
    parts.push({id,nations,groundVehicle,airfield,landSubtype,mesh:mesh.value,section:section.name,donor,source:file.source,family,uri:file.uri,rel:file.rel,
      line:section.source?.line ?? section.line,sourceUri:section.source?.uri,
      root,folder,primary:alternate && models ? {folder:field(models,"resourcesfolder")?.value ?? "",root:field(models,"resourcesroot")?.value ?? field(models,"resourcesmesh")?.value ?? ""} : undefined,
      material,materialFolder,diffuse,scale,specular:field(section,"materialtexturespecular")?.value,
      normal:field(section,"materialtexturenormal")?.value,role:body ? "Body" : "Submodel"});
  }
  bindMeshSystems(parts,sections);
  if (family==="Vessels" && models) collectHullAssemblies(parts,doc);
  return parts;
}

// Use the same parent resolution as the entity viewer, including non-rendering transforms.
function collectHullAssemblies(parts:KitPart[],doc:ReturnType<typeof parse>) {
  const nodes=new Map(entityParts(doc,new Set()).filter(({part})=>!part.collider).map(({part})=>[part.id,part]));
  const drawable=new Map(parts.filter(p=>p.role!=="Body").map(p=>[p.section.toLowerCase(),p]));
  const groups=new Map<KitPart,{part:KitPart;chain:EntityPart[]}[]>();
  for (const [id,part] of drawable) {
    const chain:EntityPart[]=[];
    for (let node=nodes.get(id);node && node.id!=="models";node=nodes.get(node.parent)) chain.unshift(node);
    const root=chain.findIndex(n=>drawable.has(n.id));
    if (root<0) continue;
    const anchor=drawable.get(chain[root].id);
    if (!groups.has(anchor)) groups.set(anchor,[]);
    groups.get(anchor).push({part,chain:chain.slice(root)});
  }
  function bind(name:string,rows:{part:KitPart;chain:EntityPart[]}[],siblings=false) {
    if (rows.length<2) return;
    // Parent indices survive renaming on export. Skip non-rendering helpers,
    // whose local transforms will be folded into the next drawable member.
    const indices=new Map<string,number>();
    const assembly:HullAssembly={name,members:rows.map(({part,chain},index)=>{
      let parent:number|undefined;
      for (let i=chain.length-2;i>=0 && parent===undefined;i--) parent=indices.get(chain[i].id);
      indices.set(part.section.toLowerCase(),index);
      return {id:part.id,mesh:part.mesh,label:part.section.replaceAll("_"," "),parent};
    })};
    const origin=rows[0].chain[0].position;
    const implicit=new Map<string,number>();
    rows.forEach(({part},i)=>{if (!part.scale) implicit.set(part.section.toLowerCase(),i);});
    for (const {part,chain} of rows) {
      part.assembly=assembly;
      part.assemblyPose=chain.map(({id,position,rotation,scale},i)=>({
        position:i ? position : position.map((x,j)=>x-origin[j]) as LocalPose["position"],
        rotation:i || siblings ? rotation : [0,0,0],scale,
        ...(implicit.has(id) && {scaleMember:implicit.get(id)})
      }));
    }
  }
  const roots=[...groups].map(([part,rows])=>({part,rows:rows.sort((a,b)=>a.chain.length-b.chain.length)}))
    .filter(({rows})=>rows[0].chain[0].parent==="models");
  // Match only direct siblings, then keep every descendant in its own
  // root's coordinate frame. Independent root rotations matter here.
  for (const {name,members} of hullFittings(roots)) {
    bind(name,members.flatMap(m=>m.rows),true);
  }
  for (const [anchor,rows] of groups) {
    if (!anchor.assembly && rows.length>1) bind(fittingLabel(anchor,rows.slice(1)),rows);
  }
  const free=roots.filter(r=>r.rows.length===1).map(r=>r.rows[0]);
  bind("Hangar",free.filter(({part})=>!part.assembly && /^hangar(?:_?(?:interior|door|ceiling|deck|trans|hatch)(?:_\w+)*)?$/i.test(part.section)),true);
}

export function resourceMeshKey(part:Pick<KitPart,"folder"|"root"|"mesh">) {
  return JSON.stringify([(part.folder+modelResourcePath(part.root).file).replaceAll("\\","/").toLowerCase(),part.mesh]);
}

export function rawMesh(scope:string,mesh:string,file?:CatalogFile):KitPart {
  const split=scope.lastIndexOf("/")+1,folder=scope.slice(0,split),root=scope.slice(split);
  const uri=file?.uri ?? "resource:"+scope;
  const id=createHash("sha256").update(JSON.stringify(["model",uri,mesh])).digest("hex").slice(0,32);
  const family=scope.startsWith("ships/") ? "Vessels" : scope.startsWith("aircraft/") ? "Aircraft" : "Other";
  return {id,uri,rel:file?.rel ?? scope,line:0,source:file?.source ?? "Vanilla",section:mesh,donor:root,
    folder,root,mesh,material:"",materialFolder:"",diffuse:"",scale:"",family,role:"Submodel",origin:file?"loose":"packed"};
}

export function kitSections(parts:KitPart[],includeList=false,placements?:Map<string,string[]>,assembly?:HullAssembly) {
  const used=new Set<string>(["models","submodels","colliders"]),names:string[]=[];
  const sections=parts.map((part,i)=>{
    for (const value of [part.mesh,part.folder,part.root,part.materialFolder,part.material,part.diffuse,part.specular,part.normal]) {
      if (value && (/[\r\n]/.test(value) || activeText(value).trim()!==value))
        throw Error("Invalid mesh reference. INI comments or whitespace would change the asset name: "+value);
    }
    const base=part.mesh.split(/[\\/]/).at(-1).replace(/[^\p{L}\p{N}_.-]+/gu,"_") || "Mesh";
    const label=base.startsWith("-") ? "Part_"+base : base;
    let name=label, suffix=2;
    while (used.has(name.toLowerCase())) name=label+"_"+suffix++;
    used.add(name.toLowerCase());
    const parent=assembly?.members[i].parent;
    names.push(name);
    return ["["+name+"]","Parent="+(parent==null ? "RootObject" : names[parent]),"ResourcesMeshFolder="+part.folder,"RootMesh="+part.root,"Mesh="+part.mesh,
      ...(part.material ? ["ResourcesMaterialFolder="+part.materialFolder,"Material="+part.material] : []),
      ...(part.diffuse ? ["MaterialTextureDiffuse="+part.diffuse] : []),
      ...(part.specular ? ["MaterialTextureSpecular="+part.specular] : []),...(part.normal ? ["MaterialTextureNormal="+part.normal] : []),
      ...(placements?.get(part.id) ?? ["Position=0,0,0",...(part.scale ? ["Scale="+part.scale] : [])])].join("\n");
  });
  if (includeList && names.length) sections.unshift(["[Submodels]","NumberOfSubmodels="+names.length,
    ...names.map((name,i)=>"SubModel"+(i+1)+"="+name)].join("\n"));
  return sections.join("\n\n");
}
