import {mkdtemp,realpath,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join} from "node:path";
import {blendScales,runBlendScript,writeBlendExport} from "./blend-export";
import {expandEntityIni} from "./entity-model";
import {field,parse} from "./ini";
import {meshColliderSections} from "./references";

export function referencedMeshNames(text:string) {
  let doc:ReturnType<typeof parse>;
  try { doc=expandEntityIni(text); }
  catch { doc=parse(text); } // Explicit references still work while a repeat block is being edited.
  const colliders=meshColliderSections(doc);
  const models=doc.sections.find(s=>/^models$/i.test(s.name));
  const levels=Math.min(64,Number(field(models,"lodlevels")?.value)||0);
  const names=new Set<string>();
  for (const key of doc.entries) {
    const visual=/^(?:resources|assetbundle)?(?:mesh|damagedmesh)$/i.test(key.name);
    const asset=/^(?:rootmesh|(?:resources|assetbundle)?meshhullcollider|resourcesmesh(?:canister|forlaunch|fordebris))$/i.test(key.name);
    const damage=key.section===models && /^damagemodel\d+$/i.test(key.name);
    const collider=/^collider$/i.test(key.name) && colliders.has(key.section?.name.toLowerCase());
    if (!(visual || asset || damage || collider) || !key.value || /^dummy$/i.test(key.value)) continue;
    names.add(key.value);
    if (visual) for (let i=1;i<=levels;i++) names.add(key.value+"_lod"+i);
  }
  return names;
}

export type MeshExportFormat="obj"|"blend";

export async function exportReferencedMeshes(blender:string, source:string, target:string, format:MeshExportFormat,
    names:Set<string>, script:string, signal?:AbortSignal) {
  const canonicalSource = await realpath(source);
  const destination = join(await realpath(dirname(target)), basename(target));
  const normalize = (path:string) => process.platform === "win32" ? path.toLowerCase() : path;
  if (normalize(canonicalSource) === normalize(destination)) throw Error("Choose a different file to keep the source .blend.");
  const scratch = await mkdtemp(join(tmpdir(),"sp-ini-mesh-export-"));
  try {
    const request = join(scratch,"request.json");
    await writeFile(request,JSON.stringify({source,target:destination,format,names:[...names],scale:blendScales.obj}));
    await writeBlendExport(source,destination,format,()=>runBlendScript(blender,source,["--python",script],[request],signal));
  } finally { await rm(scratch,{recursive:true,force:true}); }
}
