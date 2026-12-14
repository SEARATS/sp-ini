// A full refresh subsumes all queued paths. Events arriving during a pass
// are collected for the next pass, before any new catalogue is published.
export class CatalogChanges {
  private paths=new Set<string>();
  private full=false;
  add(paths?:string[]) {
    if (!paths) this.full=true;
    else for (const path of paths) this.paths.add(path);
  }
  take() {
    const result=this.full ? undefined : this.paths;
    this.paths=new Set();
    this.full=false;
    return result;
  }
  get pending() {return this.full || this.paths.size>0;}
}
