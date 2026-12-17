import type {Catalog} from "./catalog";
import type {Materials} from "./materials";
import {entityDocument} from "./entity-selection";
import {donorMeshes} from "./kitbash-library";

// Expand only requested donors. Inheritance still sees the full catalogue,
// including dependencies supplied by other sources.
export class KitTemplates {
  private done=new Set<string>();
  private tail=Promise.resolve();
  constructor(private index:Catalog,private materials:Materials) {}

  expand(vanillaOnly:boolean,cancelled:()=>boolean) {
    let added=false;
    const task=this.tail.then(async()=>{
      const files=this.index.kitTemplates.filter(f=>(!vanillaOnly || f.source==="Vanilla") && !this.done.has(f.uri));
      for (let i=0;i<files.length;i+=8) {
        if (cancelled()) return;
        const batch=await Promise.all(files.slice(i,i+8).map(async file=>{
          const source=await this.materials.readIni(file);
          if (!source) return;
          const doc=await entityDocument(source.lines.join("\n"),file.uri,this.index,this.materials).catch(()=>source);
          return {file,parts:donorMeshes(file,doc)};
        }));
        if (cancelled()) return;
        for (const result of batch) if (result) {
          if (result.parts.length) added=true;
          for (const part of result.parts) this.index.kitParts.set(part.id,part);
          this.done.add(result.file.uri);
        }
      }
    });
    this.tail=task.catch(()=>{});
    return task.then(()=>added);
  }
}
