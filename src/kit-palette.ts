import * as vscode from "vscode";
import type {KitPart} from "./kitbash-library";

export const savedKey="kitbash.savedMeshes";
const paletteKey="kitbash.savedReferences";
export const kitChanged=new vscode.EventEmitter<void>();

// Persist only the INI references needed for saved items. Never store preview assets here.
export function kitPalette(context:vscode.ExtensionContext) {
  const saved=context.workspaceState.get<string[]>(savedKey,[]);
  const entries=new Map(context.workspaceState.get<KitPart[]>(paletteKey,[]).map(p=>[p.id,p]));
  return saved.map(id=>entries.get(id)).filter(Boolean);
}

export async function syncPalette(context:vscode.ExtensionContext,saved:Set<string>,parts:Map<string,KitPart>) {
  const prior=new Map(kitPalette(context).map(p=>[p.id,p]));
  const entries=[...saved].map(id=>parts.get(id) ?? prior.get(id)).filter(Boolean).map(p=>{
    const {id,mesh,donor,folder,root,material,materialFolder,diffuse,specular,normal,scale}=p;
    return {id,mesh,donor,folder,root,material,materialFolder,diffuse,specular,normal,scale};
  });
  await context.workspaceState.update(paletteKey,entries);
  kitChanged.fire();
}
