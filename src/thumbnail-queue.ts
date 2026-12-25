import {thumbnailAffected} from "./thumbnail-dependencies";
type Result={error?:string;image?:string;dependencies?:string[]};

export class ThumbnailQueue {
  readonly images=new Map<string,string>();
  readonly painted=new Map<string,boolean>();
  readonly failures=new Set<string>();
  readonly paintErrors=new Map<string,string>();
  private files=new Map<string,string[]>();
  private inFlight=new Set<string>();
  private revision=0;
  painting="";

  constructor(private fetch:(id:string,paint:boolean)=>Promise<Result|undefined>,
    private render:(id:string,image?:string)=>void,
    private evict:(id:string)=>void,
    private resume:()=>void) {}

  invalidate(changed?:string[]) {
    this.revision++;
    this.failures.clear();
    this.inFlight.clear();
    this.painting="";
    for (const id of this.images.keys()) if (thumbnailAffected(this.files.get(id),changed)) this.remove(id);
  }

  private remove(id:string) {
    this.images.delete(id);
    this.painted.delete(id);
    this.paintErrors.delete(id);
    this.files.delete(id);
    this.evict(id);
  }

  pump(visible:string[],page:string[],next:string[]) {
    for (const ids of [visible,page,next]) {
      const limit=ids===next?1:2;
      for (const id of ids) {
        if (this.images.has(id) || this.failures.has(id)) continue;
        if (this.inFlight.size<limit && !this.inFlight.has(id)) {
          this.inFlight.add(id);
          void this.load(id,false);
        }
      }
      if (!this.painting) {
        const id=ids.find(id=>this.images.has(id) && !this.painted.has(id));
        if (id) {
          this.painting=id;
          void this.load(id,true);
        }
      }
      if (this.inFlight.size || this.painting) return;
    }
  }

  private async load(id:string,paint:boolean) {
    const revision=this.revision;
    try {
      const fetch=()=>this.fetch(id,paint).catch(error=>({error:String(error)} as Result));
      let result=await fetch();
      if (paint && result?.error && revision===this.revision) result=await fetch();
      if (!result || revision!==this.revision) return;
      if (paint) {
        this.painted.set(id,!!result.image);
        if (result.error) this.paintErrors.set(id,result.error);
      }
      if (result.image) {
        if (!this.images.has(id) && this.images.size>=384) this.remove(this.images.keys().next().value);
        this.images.set(id,result.image);
        if (result.dependencies?.length) this.files.set(id,result.dependencies);
      } else if (!paint) this.failures.add(id);
      this.render(id,this.images.get(id));
    } finally {
      if (revision===this.revision) {
        if (paint) this.painting="";
        else this.inFlight.delete(id);
        this.resume();
      }
    }
  }
}
