import {createHash} from "node:crypto";
import {DiagnosticSeverity,Range,TextEdit,type Diagnostic,type CodeAction} from "vscode-languageserver/node";
import type {TextDocument} from "vscode-languageserver-textdocument";
import type {Catalog} from "./catalog";
import {colliderFit,primitiveFields,suggestedPrimitive} from "./collider-fit";
import {replacementRegistration} from "./ini-form-colliders";
import {entityParts} from "./entity-model";
import {field,type parse,type IniEntry} from "./ini";
import {ignoredRules} from "./ini-edits";
import type {MeshFiles} from "./meshes";
import {modelResources,resourceFiles} from "./model-resources";
import type {StockAssets} from "./stock-assets";

const code="primitive-collider-fit";
export const replaceKind="quickfix.seapower.replaceCollider";
type Match={fields:ReturnType<typeof primitiveFields>;delta:number};
// Cache only primitive INI parameters, never the source geometry.
const results=new Map<string,Match|undefined>();
function classify(positions:string) {
  if (!positions || positions.length>1600000) return;
  const key=createHash("sha256").update(positions).digest("hex");
  if (!results.has(key)) {
    const bytes=Buffer.from(positions,"base64");
    if (bytes.length%12) return;
    const fit=colliderFit(new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4));
    if (results.size>=1024) results.delete(results.keys().next().value);
    results.set(key,fit?.nearPerfect ? {fields:primitiveFields(fit.best),delta:fit.delta} : undefined);
  }
  return results.get(key);
}

async function colliderMatches(doc:ReturnType<typeof parse>,catalog:Catalog,meshes:MeshFiles,
    stock?:StockAssets,current=()=>true,line?:number) {
  const issues:{mesh:IniEntry;match:Match}[]=[];
  const models=doc.sections.find(s=>/^models$/i.test(s.name));
  if (!models || doc.modifiers.length || models.source || !doc.sections.some(s=>/^colliders$/i.test(s.name)) ||
      new Set(doc.sections.map(s=>s.name.toLowerCase())).size!==doc.sections.length) return issues;
  const targets=entityParts(doc,new Set()).filter(({part,mesh})=>part.meshCollider && !part.inactiveReason && !part.primitive &&
    mesh?.value && (line===undefined || mesh.line===line) && !mesh.source && !mesh.section.source && !mesh.repeated && !/[{}]/.test(mesh.value) &&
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
    if (match && suggestedPrimitive(match.fields.Collider,part.scale)) issues.push({mesh,match});
  }
  return issues;
}

export async function colliderDiagnostics(doc:ReturnType<typeof parse>,catalog:Catalog,meshes:MeshFiles,
    stock?:StockAssets,current=()=>true) {
  const issues:Diagnostic[]=[];
  for (const {mesh,match} of await colliderMatches(doc,catalog,meshes,stock,current)) {
    const extra=(match.delta*100).toFixed(2);
    const action=replacementRegistration(doc,mesh,"\n")
      ? "Review the fit and bindings before replacing it."
      : "Shape suggestion only. Check hull, parent, kinematic and list bindings before converting manually.";
    issues.push({code,source:"Sea Power INI",severity:DiagnosticSeverity.Information,
      range:Range.create(mesh.line,mesh.valueStart,mesh.line,mesh.valueStart+mesh.value.length),
      message:"A "+match.fields.Collider+" closely matches this convex mesh collider (+"+extra+"% volume). "+action});
  }
  return issues;
}

export async function replaceCollider(document:TextDocument,doc:ReturnType<typeof parse>,line:number,
    catalog:Catalog,meshes:MeshFiles,stock:StockAssets|undefined,versioned:boolean):Promise<CodeAction|undefined> {
  const version=document.version;
  // Re-resolve this one mesh. An external OBJ or the document may have changed since publication.
  const [result]=await colliderMatches(doc,catalog,meshes,stock,()=>document.version===version,line);
  if (!result || document.version!==version) return;
  const {mesh,match}=result,section=mesh.section;
  const eol=document.getText().includes("\r\n") ? "\r\n" : "\n";
  const move=replacementRegistration(doc,mesh,eol);
  if (!move) return;
  const edits=move.map(k=>TextEdit.replace(Range.create(k.line,k.start,k.endLine,k.end),k.text));
  const missing:string[]=[],indent=doc.lines[mesh.line].slice(0,mesh.start);
  // Mesh colliders take vertices directly from sharedMesh. Their authored
  // transforms are ignored by the loader. A primitive uses the fitted pose.
  for (const [key,value] of Object.entries(match.fields)) {
    const k=field(section,key.toLowerCase());
    if (k) edits.push(TextEdit.replace(Range.create(k.line,k.valueStart,k.line,k.valueStart+k.value.length),value));
    else missing.push(indent+key+"="+value);
  }
  // Unity creates mesh objects on layer 0. Primitive hitboxes otherwise default to 15.
  if (!field(section,"layer")) missing.push(indent+"Layer=Default");
  if (missing.length) edits.push(TextEdit.insert({line,character:doc.lines[line].length},eol+missing.join(eol)));
  const uri=document.uri;
  return {title:"Replace ["+section.name+"] mesh collider with "+match.fields.Collider,kind:replaceKind,
    edit:versioned ? {documentChanges:[{textDocument:{uri,version},edits}]} : {changes:{[uri]:edits}}};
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
