import {thumbnailAffected} from "./thumbnail-dependencies";
type Result={image?:string;dependencies?:string[];lod?:{count:number;chars:number}};

export class ThumbnailQueue {
  readonly previews=new Map<string,Result>();
  private previewing=new Set<string>();
  readonly images=new Map<string,string>();
  readonly painted=new Map<string,boolean>();
  readonly failures=new Set<string>();
  private files=new Map<string,string[]>();
  private inFlight=new Set<string>();
  private revision=0;
  painting="";

  constructor(private fetch:(id:string,paint:boolean)=>Promise<Result|undefined>,
    private render:(id:string,image?:string)=>void,
    private evict:(id:string)=>void,
    private resume:()=>void,
    private preview?:(id:string)=>Promise<Result|undefined>) {}

  invalidate(changed?:string[]) {
    this.revision++;
    this.failures.clear();
    this.previews.clear();
    this.previewing.clear();
    this.inFlight.clear();
    this.painting="";
    for (const id of this.images.keys()) if (thumbnailAffected(this.files.get(id),changed)) this.remove(id);
  }

  private remove(id:string) {
    this.images.delete(id);
    this.painted.delete(id);
    this.files.delete(id);
    this.evict(id);
  }

  // A slow or unavailable preview must never delay the real model. Keep
  // the lightweight requests separate and let exact results win races.
  pump(visible:string[],page:string[],next:string[]) {
    for (const ids of [visible,page,next]) {
      const limit=ids===next?1:2;
      for (const id of ids) {
        if (this.images.has(id) || this.failures.has(id)) continue;
        if (this.preview && ids!==next && this.previewing.size<2 &&
            !this.previewing.has(id) && !this.previews.has(id)) {
          this.previewing.add(id);
          void this.load(id,false,true);
        }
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

  private async load(id:string,paint:boolean,preview=false) {
    const revision=this.revision;
    try {
      const result=await (preview ? this.preview(id) : this.fetch(id,paint)).catch(()=>({} as Result));
      if (!result || revision!==this.revision) return;
      if (preview) {
        if (this.images.has(id) || this.failures.has(id)) return;
        if (this.previews.size>=384) this.previews.delete(this.previews.keys().next().value);
        this.previews.set(id,result);
        if (result.image) this.render(id,result.image);
        return;
      }
      this.previews.delete(id);
      if (paint) this.painted.set(id,!!result.image);
      if (result.image) {
        if (!this.images.has(id) && this.images.size>=384) this.remove(this.images.keys().next().value);
        this.images.set(id,result.image);
        if (result.dependencies?.length) this.files.set(id,result.dependencies);
      } else if (!paint) this.failures.add(id);
      this.render(id,this.images.get(id));
    } finally {
      if (revision===this.revision) {
        if (paint) this.painting="";
        else if (preview) this.previewing.delete(id);
        else this.inFlight.delete(id);
        this.resume();
      }
    }
  }
}
