import * as path from "node:path";
import {within} from "./roots";

export const excluded = new Set(["node_modules", "bin", "obj", "dist", "decompiled", "artifacts", "Library", "Packages"]);
export const contentFile=/\.(ini|png|jpe?g|tga|dds|obj|mtl|fbx|blend|prefab|mat|wav|ogg|xml|xaml|json|txt)$/i;

// A single recursive subscription covers a whole Workshop library, including
// newly installed items. Avoid overlapping watchers on individual mods.
export function watchRoots(paths:string[]) {
  const roots:string[]=[];
  for (const dir of paths.filter(p=>path.isAbsolute(p)).sort((a,b)=>a.length-b.length)) {
    if (!roots.some(root=>within(root,dir))) roots.push(dir);
  }
  return roots;
}

export function contentChange(relative:string,kind:"create"|"change"|"delete") {
  const parts=relative.split(/[\\/]/);
  if (!relative || parts.some(p=>p.startsWith(".") || excluded.has(p))) return;
  const name=parts.at(-1);
  if (contentFile.test(name) || /\.(dll|(?:png|jpe?g|tga|dds)\.meta)$/i.test(name)) {
    return kind==="change" && /\.(png|jpe?g|tga|dds|mat|mtl)$/i.test(name) ? "paint" : "file";
  }
  // A pasted or moved tree may produce a single directory event.
  if (kind!=="change" && !path.extname(name)) return "tree";
}
