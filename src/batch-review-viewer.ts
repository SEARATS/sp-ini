import type {ShotPair,ShotRecord} from "./shot-batches";
declare function acquireVsCodeApi():{postMessage(message:string):void};
const api=acquireVsCodeApi();
const nav=document.querySelector("nav"),main=document.querySelector("main"),filter=document.querySelector("input");
const counts=document.getElementById("counts");

function image(frame:ShotRecord){
  if(!frame?.image)return;
  const img=new Image();
  img.alt=frame.file;
  img.crossOrigin="anonymous";
  img.src=frame.image;
  return img;
}

async function compare({baseline:a,current:b,changes}:ShotPair,output?:HTMLCanvasElement){
  if(a&&!a.image||b&&!b.image)return "Missing PNG";
  if(!a)return "New shot";
  if(!b)return "Missing shot";
  if(changes.includes("resolution"))return "Resolution changed";
  const first=image(a),second=image(b);
  const {width,height}=a;
  try{
    await Promise.all([first.decode(),second.decode()]);
    if([first,second].some(img=>img.naturalWidth!==width||img.naturalHeight!==height))return "Incorrect dimensions";
    const strip=document.createElement("canvas");
    strip.width=width;strip.height=Math.min(128,height);
    const ctx=strip.getContext("2d",{willReadFrequently:true});
    const target=output?.getContext("2d");
    if(output){output.width=width;output.height=height;}
    let changed=0;
    // Decode one pair at a time and keep only a strip of pixel data in JS.
    for(let y=0;y<height;y+=strip.height){
      const rows=Math.min(strip.height,height-y);
      function read(img:HTMLImageElement){
        ctx.clearRect(0,0,width,rows);
        ctx.drawImage(img,0,-y);
        return ctx.getImageData(0,0,width,rows);
      }
      const left=read(first),right=read(second).data,pixels=left.data;
      for(let i=0;i<pixels.length;i+=4){
        const alpha=Math.abs(pixels[i+3]-right[i+3]);
        for(let c=i;c<i+3;c++)pixels[c]=Math.max(alpha,Math.abs(pixels[c]-right[c]));
        pixels[i+3]=255;
        if(pixels[i]||pixels[i+1]||pixels[i+2])changed++;
      }
      target?.putImageData(left,0,y);
    }
    if(output)output.hidden=false;
    if(!changed)return changes.length?"Settings changed":"Identical";
    const percent=100*changed/(width*height);
    return (percent<0.01?"<0.01":percent.toFixed(2))+"% pixels changed";
  }catch{return "Unreadable image";}
}

function showPair(row:ShotPair) {
  const {baseline:a,current:b,changes}=row;
  const title=document.createElement("h2"),details=document.createElement("div"),views=document.createElement("div");
  const diff=document.createElement("canvas"),note=document.createElement("figcaption");
  title.textContent=row.name+" · "+(b??a).view.unit;
  details.id="details";views.id="views";
  const field=(frame:ShotRecord,key:string)=>key==="resolution"?frame.width+" × "+frame.height:frame.view[key]??"—";
  details.textContent=changes.map(key=>key+" "+field(a,key)+" → "+field(b,key)).join("   ·   ");
  details.hidden=!changes.length;
  main.replaceChildren(title,details,views);
  for(const [label,frame] of [["Baseline",a],["Current",b]] as const){
    const figure=document.createElement("figure"),caption=document.createElement("figcaption");
    caption.textContent=label+(frame?" · "+frame.file:"");
    figure.append(caption,image(frame)??(frame?"Missing PNG":"No matching shot"));
    views.append(figure);
  }
  diff.hidden=true;diff.setAttribute("aria-label","Pixel differences");
  main.append(note,diff);
  void compare(row,diff).then(summary=>{
    note.textContent=diff.hidden?summary:summary==="Settings changed"?"Settings changed · identical pixels":
      "Difference · "+summary+" · black pixels match";
  });
}

window.addEventListener("message",async({data})=>{
  const {rows,baseline,current}=data as {rows:ShotPair[];baseline:string;current:string};
  let selected:HTMLButtonElement,checked=0,identical=0;
  const items=rows.map(row=>{
    const button=document.createElement("button"),summary=document.createElement("small");
    summary.textContent="Checking…";
    button.append(row.name,summary);
    button.onclick=()=>{
      selected?.setAttribute("aria-pressed","false");
      selected=button;button.setAttribute("aria-pressed","true");
      showPair(row);
    };
    nav.append(button);
    return {row,button,summary};
  });
  function refresh(){
    counts.textContent="Baseline "+baseline+" · Current "+current+" · "+(checked===rows.length?(checked-identical)+" to review":checked+"/"+rows.length+" checked");
    if(!selected||selected.hidden){
      const next=items.find(i=>!i.button.hidden);
      if(next)next.button.click();
      else {
        selected?.setAttribute("aria-pressed","false");
        selected=undefined;
        main.textContent=rows.length?"No differences among captured shots.":"No shots in either manifest.";
      }
    }
  }
  filter.onchange=()=>{
    for(const {summary,button} of items)button.hidden=filter.checked&&summary.textContent==="Identical";
    refresh();
  };
  refresh();
  for(const {row,button,summary} of items){
    summary.textContent=await compare(row);
    checked++;
    if(summary.textContent==="Identical"){
      identical++;
      button.hidden=filter.checked;
    }
    refresh();
  }
});
api.postMessage("ready");
