import {createHash} from "node:crypto";
import {DiagnosticSeverity,Range,type Diagnostic,type CodeAction} from "vscode-languageserver/node";
import type {Catalog} from "./catalog";
import {colliderFit} from "./collider-fit";
import {entityParts} from "./entity-model";
import type {parse} from "./ini";
import {ignoredRules} from "./ini-edits";
import type {MeshFiles} from "./meshes";
import {modelResources,resourceFiles} from "./model-resources";
import type {StockAssets} from "./stock-assets";

const code="primitive-collider-fit";
type Match={type:"Box"|"Sphere";delta:number};
// Keep only the classification. The preview cache owns the geometry.
const results=new Map<string,Match|undefined>();
function classify(positions:string) {
  if (!positions || positions.length>1600000) return;
  const key=createHash("sha256").update(positions).digest("hex");
  if (!results.has(key)) {
    const bytes=Buffer.from(positions,"base64");
    if (bytes.length%12) return;
    const fit=colliderFit(new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4));
    if (results.size>=1024) results.delete(results.keys().next().value);
    results.set(key,fit?.nearPerfect ? {type:fit.best.type,delta:fit.delta} : undefined);
  }
  return results.get(key);
}

export async function colliderDiagnostics(doc:ReturnType<typeof parse>,catalog:Catalog,meshes:MeshFiles,
    stock?:StockAssets,current=()=>true) {
  const issues:Diagnostic[]=[];
  const models=doc.sections.find(s=>/^models$/i.test(s.name));
  if (!models || doc.modifiers.length || models.source || !doc.sections.some(s=>/^colliders$/i.test(s.name)) ||
      new Set(doc.sections.map(s=>s.name.toLowerCase())).size!==doc.sections.length) return issues;
  const targets=entityParts(doc,new Set()).filter(({part,mesh})=>part.meshCollider && !part.primitive &&
    mesh?.value && !mesh.source && !mesh.section.source && !mesh.repeated && !/[{}]/.test(mesh.value) &&
    !ignoredRules(doc.lines[mesh.line]).includes(code));
  if (!targets.length) return issues;
  const [root]=modelResources(models,models);
  if (!root) return issues;
  const files=catalog.preferred(resourceFiles(catalog,root));
  if (files.length>1 || (files.length && !/\.(obj|fbx)$/i.test(files[0].file.full))) return issues;
  const lookup=files.length && await meshes.previewSource(files[0].file);
  if (!lookup && (files.length || root.ext || !stock?.directory)) return issues;
  const matches=new Map<string,Match|undefined>();
  for (const {part,mesh} of targets) {
    if (!current()) return [];
    const name=mesh.value;
    if (!matches.has(name)) {
      const geometry=lookup ? await lookup(name,root.mirrorObjX) : await stock.read("MeshGeometry",name,root.stem);
      if (!current()) return [];
      let match:Match;
      try {match=classify(geometry?.positions);}
      catch { /* Skip malformed geometry without losing other diagnostics. */ }
      matches.set(name,match);
      // Let document updates cancel a long scan between convex hulls.
      await new Promise<void>(resolve=>setImmediate(resolve));
    }
    const match=matches.get(name);
    if (!match || (match.type==="Sphere" && new Set(part.scale).size!==1)) continue;
    const extra=(match.delta*100).toFixed(2);
    issues.push({code,source:"Sea Power INI",severity:DiagnosticSeverity.Information,
      range:Range.create(mesh.line,mesh.valueStart,mesh.line,mesh.valueStart+name.length),
      message:"A "+match.type+" closely matches this convex mesh collider (+"+extra+"% volume). Review the fit and bindings before replacing it."});
  }
  return issues;
}

export function colliderActions(issues:Diagnostic[],doc:ReturnType<typeof parse>,uri:string,version:number):CodeAction[] {
  return issues.filter(d=>d.code===code).flatMap(diagnostic=>{
    const entry=doc.entries.find(k=>k.line===diagnostic.range.start.line && /^collider$/i.test(k.name));
    if (!entry?.section) return [];
    const title="Review ["+entry.section.name+"] in Collider Fit";
    return [{title,kind:"quickfix",diagnostics:[diagnostic],command:{title,command:"seapower-ini.reviewColliderFit",
      arguments:[uri,version,entry.section.name.toLowerCase()]}}];
  });
}
