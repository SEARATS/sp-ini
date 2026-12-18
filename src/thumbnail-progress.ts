export type ThumbnailStage="Geometry"|"Materials"|"Rendering";
export type ThumbnailUpdate={stage:ThumbnailStage;done:number;total:number;fraction:number;unitFraction?:number;unitMs?:number;preview?:string};
export type ThumbnailNotice=ThumbnailUpdate & {panel:string;ticket:number};

// Geometry and paint run as separate requests. Measure only active service
// time, excluding time queued behind other thumbnails or spent off screen.
export class ThumbnailTimings {
  private averages=new Map<string,number>();
  constructor(private now=()=>performance.now()) {}

  start(family:string,paint:boolean,send:(update:ThumbnailUpdate)=>void) {
    const start=this.now(),phase=paint?"Materials":"Geometry";
    const key=(p:boolean,render:boolean)=>family+"/"+(p?"paint":"mesh")+"/"+(render?"render":"work");
    // Milliseconds per surface and per render until the first measured sample.
    const estimate=(p:boolean,render:boolean)=>this.averages.get(key(p,render)) ?? (render?5:p?8:4);
    const learn=(render:boolean,ms:number)=>{
      const id=key(paint,render),old=this.averages.get(id);
      const sample=Math.max(.01,ms);
      this.averages.set(id,old==null?sample:old*.8+sample*.2);
    };
    let total=1,last=-Infinity,renderStart:number;
    const publish=(stage:ThumbnailStage,done:number,count:number,force=false,preview?:string)=>{
      const now=this.now();
      if (!force && now-last<50 && done<count) return;
      last=now;
      const geometry=estimate(false,false)*total+estimate(false,true);
      const materials=estimate(true,false)*total+estimate(true,true);
      const elapsed=(paint?geometry:0)+estimate(paint,false)*(stage==="Rendering"?total:done)
        +(stage==="Rendering" && done?estimate(paint,true):0);
      const rendering=stage==="Rendering";
      const unitMs=done<count ? this.averages.get(key(paint,rendering)) : undefined;
      send({stage,done,total:count,preview,fraction:Math.min(1,elapsed/(geometry+materials)),
        unitMs,unitFraction:unitMs && unitMs/(geometry+materials)});
    };
    return {
      work:(done:number,count:number,preview?:string)=>{
        total=Math.max(1,count);
        publish(phase,done,total,!!preview,preview);
      },
      render:()=>{
        renderStart=this.now();
        publish("Rendering",0,1,true);
      },
      finish:()=>{
        // An image cache hit never calls render. Don't teach the estimator
        // that an entire geometry pass and PNG encoding took zero time.
        if (renderStart==null) return;
        const end=this.now();
        publish("Rendering",1,1,true);
        learn(false,(renderStart-start)/total);
        learn(true,end-renderStart);
      }
    };
  }
}
export type ThumbnailProgress=ReturnType<ThumbnailTimings["start"]>;
