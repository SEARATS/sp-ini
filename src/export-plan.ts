import { assignPaths, defaultRole, flatten, generate, snippet, type ModelNode, type Role, type PrimitiveCollider } from "./hierarchy";
import type { ExportPreferences } from "./mesh-sidecar";
import { flightFields, type FlightBinding } from "./flight-surfaces";
import { parse } from "./ini";
import type { MeshBounds } from "./export-rig";
import { colliderType, tagOverride, type MeshTags } from "./mesh-names";
import { meshFlagMatcher } from "./mesh-flags";
import { categoryFor, lodLevel, primitiveTags, type ExportCategory, type ExportChoice } from "./export-roles";
export { exportCategories, type ExportCategory, type ExportChoice } from "./export-roles";

export interface ExportRow { path: string; name: string; mesh: string; depth: number; category: ExportChoice; tags: string[]; triangles?: number }

export function fitTaggedColliders(rows:ExportRow[], bounds:() => ReadonlyMap<string,MeshBounds>) {
  const primitives:PrimitiveCollider[] = [];
  for (const row of rows) for (const [tag,shape] of Object.entries(primitiveTags)) {
    if (!row.tags.includes(tag)) continue;
    const fit = bounds().get(row.path);
    if (!fit || ![...fit.center,...fit.pivot,...fit.size,fit.diameter].every(Number.isFinite)) throw Error("Cannot fit " + tag + " to " + row.path + ": no valid mesh faces.");
    primitives.push({name:"col_" + row.name + "_" + shape.toLowerCase(),path:row.path,shape,fit});
  }
  return primitives;
}

export function objExportHierarchy(text: string, tags: MeshTags) {
  const objects: {name:string; triangles:number}[] = [], groups = new Map<string, number>();
  let active: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([og])\s+([^#\r\n]+)/.exec(line);
    const name = match?.[2].trim();
    if (name && match[1] === "o") objects.push({name,triangles:0});
    else if (name) {
      active = [...new Set(name.split(/\s+/))];
      for (const group of active) if (!groups.has(group)) groups.set(group,0);
    } else if (/^\s*f\s/.test(line)) {
      const triangles = Math.max(0,line.split("#",1)[0].trim().split(/\s+/).length - 3);
      if (objects.length) objects.at(-1).triangles += triangles;
      else for (const group of active) groups.set(group,groups.get(group) + triangles);
    }
  }
  return assignPaths((objects.length ? objects : [...groups].map(([name,triangles]) => ({name,triangles}))).map(({name,triangles}, i) => ({
    name, triangles, mesh:name, id:String(i), path:"", position:[0,0,0], children:[], colliderOverride:tagOverride(tags, "Collider", [name])
  })));
}

function categoryOf(node: ModelNode): ExportCategory {
  if (!node.mesh) return "Helper";
  return defaultRole(node) === "Collider" ? "Collider" : "Mesh";
}

export function exportRows(nodes: ModelNode[], tags?: MeshTags, rules?: unknown): ExportRow[] {
  const match = meshFlagMatcher(rules, tags);
  function rows(nodes: ModelNode[], depth: number): ExportRow[] {
    return nodes.flatMap(n => {
      const labels = n.mesh ? match(n.mesh, n.name).map(flag => flag.label) : [];
      const collider = tags ? colliderType(tags, n.mesh, n.name) || labels.includes("Collider") : categoryOf(n) === "Collider";
      if (n.mesh && collider && !labels.includes("Collider") && !(tags && tagOverride(tags,"Collider",[n.mesh,n.name]) === false)) labels.push("Collider");
      const category: ExportChoice = !n.mesh ? "Helper" : labels.includes("Hull collider") ? "Hull collider" : collider ? "Collider" :
        labels.includes("Primary damage mesh") ? "Primary damage mesh" : labels.includes("Primary mesh") ? "Primary mesh" :
        labels.includes("LOD") ? "LOD" : labels.includes("Damaged") ? "Damaged" : "Mesh";
      return [{path:n.path, name:n.name, mesh:n.mesh, triangles:n.triangles, depth, category, tags:labels}, ...rows(n.children, depth + 1)];
    });
  }
  return rows(nodes, 0);
}

/** Export all scene roots, including single-part models. INI section names must be unique. */
export const exportRoot="/!export-scene";
export function planExport(model: string, roots: ModelNode[], enabled: ReadonlySet<ExportCategory>,
    overrides: ReadonlyMap<string, ExportChoice>, original?: string, distances: readonly number[] = [], primitives:PrimitiveCollider[] = [], precision?: number,
    preferences:ExportPreferences & {flightControls?:readonly FlightBinding[]} = {}) {
  const controls=preferences.flightControls??[],meshes=new Map<string,string>();
  const reserved = new Set(flatten(roots).map(n => n.name.toLowerCase()));
  const used = new Set(["visibleparent", "models", "colliders", "submodels"]), roles: Record<string, Role> = {};
  let count = 0;
  let levels = 0;
  const damage = new Set<string>();
  const modelFields = new Map<string,string>();
  let primaryPath:string;
  function prepare(node: ModelNode): ModelNode {
    const choice = overrides.get(node.path) ?? categoryOf(node);
    const category = categoryFor(choice);
    const selected = category !== "Skip" && enabled.has(category);
    // Unity resolves the child Transform name; FBX geometry can have a separate datablock name.
    const reference = /\.(fbx|blend)$/i.test(model) ? node.name : node.mesh;
    const variant = category === "LOD" || category === "Damaged";
    const modelKey = choice === "Primary mesh" ? "ResourcesMesh" : choice === "Primary damage mesh" ? "ResourcesDamagedMesh" : choice === "Hull collider" ? "ResourcesMeshHullCollider" : "";
    if (selected && modelKey) {
      if (modelFields.has(modelKey)) throw Error("Choose only one " + choice.toLowerCase() + ".");
      if (/[\r\n\[\];#=]|\/\//.test(reference)) throw Error("Invalid mesh name: " + reference);
      modelFields.set(modelKey,reference);
      if (choice === "Primary mesh") {
        primaryPath = node.path;
        if (node.material?.Material !== undefined) modelFields.set("ResourcesMaterial",node.material.Material);
        for (const [key,value] of Object.entries(node.material ?? {})) {
          if (key !== "Material") modelFields.set(key,value);
        }
      }
      if (choice !== "Hull collider") count++;
    } else if (selected && variant) {
      if (category === "LOD") {
        const level = lodLevel(reference,node.mesh);
        if (!Number.isInteger(level) || level < 1 || level > 64) throw Error(node.mesh + ": use a mesh ending in _lod1 through _lod64, or choose another export role.");
        levels = Math.max(levels, level);
        count++;
      } else if (!/_d$/i.test(reference)) {
        if (/[\r\n\[\];#=]|\/\//.test(reference)) throw Error("Invalid damage mesh name: " + reference);
        damage.add(reference);
      }
    }
    const role = !selected || variant || choice === "Primary mesh" ? "Skip" : category === "Collider" ? "Collider" : "Submodel";
    roles[node.path] = role;
    const label=node.name.startsWith("-") ? "Part_"+node.name : node.name;
    let name = label;
    if (role !== "Skip") {
      count++;
      if (used.has(name.toLowerCase())) {
        let i = 2;
        do { name = label + "_" + i++; } while (reserved.has(name.toLowerCase()) || used.has(name.toLowerCase()));
      }
      used.add(name.toLowerCase());
    }
    if(controls.length&&role==="Submodel"&&category==="Mesh"&&node.mesh)meshes.set(node.path,name);
    return {...node, name, mesh:category === "Helper" ? "" : reference, children:node.children.map(prepare)};
  }
  const scene: ModelNode = {name:"VisibleParent", mesh:"", path:exportRoot, id:"", position:[0,0,0], children:roots.map(prepare)};
  const lod = Array.from({length:levels}, (_, i) => distances[i] ?? (i + 1) * 0.5);
  if (lod.some((v,i) => !Number.isFinite(v) || v <= (lod[i-1] ?? 0))) throw Error("LOD distances must be positive and increase with each level.");
  const hitboxes = enabled.has("Collider") ? primitives : [];
  count += damage.size + hitboxes.length;
  const renames = new Map<string,string>();
  const variants = {renames,lod, damage:[...damage], fields:modelFields,primitives:hitboxes,primaryPath};
  // Resolve bindings after each generation. A target may reserve names that
  // were free in the clipboard snippet. Keep aircraft settings outside the
  // regenerated mesh region so later mesh-only exports cannot erase them.
  function bind(ini:string) {
    if(!controls.length)return ini;
    const names=new Map([...meshes].map(([path,name])=>[path,renames.get(path)??name]));
    const fields=flightFields(controls,names);
    const existing=parse(ini).sections.filter(s=>/^FlightControls$/i.test(s.name));
    if(existing.length) {
      // An extra limit or side would make the saved rig differ from the preview.
      const actual=existing[0].keys.map(k=>k.name+"="+k.value);
      if(existing.length===1&&actual.length===fields.length&&fields.every(row=>actual.includes(row)))return ini;
      throw Error("The target already has [FlightControls]. Review the generated bindings separately to keep existing controls.");
    }
    const eol=ini.includes("\r\n")?"\r\n":"\n";
    return ini+(ini.endsWith("\n")?"":eol)+eol+["[FlightControls]",...fields,""].join(eol);
  }
  const text = bind(count ? snippet(model, scene, roles, variants, precision, preferences) : "");
  const surfaceNames=controls.map(b=>renames.get(b.path)??meshes.get(b.path));
  if (original !== undefined) renames.clear();
  const after = original === undefined ? undefined : bind(generate(original, model, scene, roles, variants, precision, preferences));
  const primary = modelFields.get("ResourcesMesh"), wreck = modelFields.get("ResourcesDamagedMesh");
  let note = primary && wreck && wreck.toLowerCase() !== primary.toLowerCase() + "_d" ?
    "Sea Power looks for " + primary + "_d as the primary damage mesh." : "";
  if (/\.obj$/i.test(model) && new Set(roots.map(n=>n.name)).size<roots.length)
    note=[note,"Repeated OBJ names share geometry in the game preview. Rename the objects to keep their meshes separate."].filter(Boolean).join(" ");
  return {count, text, after, note, renames, surfaceNames};
}
