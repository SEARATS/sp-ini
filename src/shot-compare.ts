// Read WebGL only during render. The drawing buffer is normally discarded after presentation.
export function shotCompare(panel:HTMLFormElement,draw:()=>void) {
  const controls=document.createElement("section");
  controls.id="shot-compare";
  controls.innerHTML=`<header><strong>Compare</strong><button type="button" hidden>Clear</button></header>
    <footer><button type="button">Pin preview</button><button type="button">Open image…</button></footer>
    <input hidden type="file" accept="image/png,image/jpeg">
    <small aria-live="polite"></small>
    <select hidden aria-label="Comparison mode"><option>Side by side</option><option>Wipe</option><option>Difference</option></select>
    <input hidden type="range" min="0" max="100" value="50" aria-label="Reference width">`;
  panel.append(controls);
  const layer=document.createElement("canvas");
  layer.id="shot-comparison";layer.hidden=true;
  layer.setAttribute("aria-label","Shot comparison");
  panel.before(layer);
  const [clear,pin,open]=controls.querySelectorAll("button");
  const file=controls.querySelector<HTMLInputElement>('[type="file"]');
  const label=controls.querySelector("small"),mode=controls.querySelector("select");
  const wipe=controls.querySelector<HTMLInputElement>('[type="range"]');
  const liveFrame=document.createElement("canvas");
  let reference:HTMLCanvasElement,pinning=false,request=0;
  function release(){
    reference=undefined;
    layer.hidden=mode.hidden=clear.hidden=wipe.hidden=true;
    layer.width=layer.height=0;
    label.textContent="";
    ++request;
  }
  function clearComparison(){release();liveFrame.width=liveFrame.height=0;}
  function show(image:typeof reference,name:string) {
    release();
    reference=image;
    label.textContent=name+" · "+image.width+" × "+image.height;
    layer.hidden=mode.hidden=clear.hidden=false;
    wipe.hidden=mode.value!=="Wipe";
  }
  pin.onclick=()=>{
    pinning=true;
    try{draw();}finally{pinning=false;}
  };
  clear.onclick=clearComparison;
  open.onclick=()=>file.click();
  file.onchange=async()=>{
    const selected=file.files[0];
    if(!selected)return;
    file.value="";
    const id=++request;
    try{
      if(!["image/png","image/jpeg"].includes(selected.type)||selected.size>32*1024*1024)throw Error();
      const image=await createImageBitmap(selected);
      if(request!==id){image.close();return;}
      if(image.width*image.height>36_000_000){image.close();throw Error();}
      const flat=document.createElement("canvas");
      flat.width=image.width;flat.height=image.height;
      const pixels=flat.getContext("2d",{alpha:false});
      pixels.fillStyle="#252525";pixels.fillRect(0,0,flat.width,flat.height);
      pixels.drawImage(image,0,0);
      image.close();
      show(flat,selected.name);
      draw();
    }catch{
      if(id===request){
        clearComparison();
        label.textContent="Choose a readable PNG or JPEG up to 32 MB and 36 megapixels.";
      }
    }
  };
  mode.onchange=()=>{wipe.hidden=mode.value!=="Wipe";draw();};
  wipe.oninput=draw;
  return {
    release:clearComparison,
    render(source:HTMLCanvasElement,scale:number,w:number,h:number,x:number,y:number,width:number,height:number,name:string) {
      if(!pinning&&!reference)return;
      const sx=Math.round(x*scale),sw=Math.round(width*scale),sh=Math.round(height*scale);
      const sy=source.height-Math.round(y*scale)-sh;
      if(sw<1||sh<1)return;
      // Use identical opaque rasterization on both sides. Blending translucent silhouette
      // pixels directly in difference mode would leave an outline even on identical frames.
      const current=pinning?document.createElement("canvas"):liveFrame;
      if(current.width!==sw||current.height!==sh){current.width=sw;current.height=sh;}
      const pixels=current.getContext("2d",{alpha:false});
      pixels.fillStyle="#252525";pixels.fillRect(0,0,sw,sh);
      pixels.drawImage(source,sx,sy,sw,sh,0,0,sw,sh);
      if(pinning)show(current,"Pinned "+name);
      if(layer.width!==Math.round(w*scale)||layer.height!==Math.round(h*scale)){
        layer.width=Math.round(w*scale);layer.height=Math.round(h*scale);
        layer.style.width=w+"px";layer.style.height=h+"px";
      }
      const ctx=layer.getContext("2d");
      ctx.setTransform(scale,0,0,scale,0,0);
      ctx.fillStyle="#171717";ctx.fillRect(0,0,w,h);
      ctx.font="12px "+getComputedStyle(panel).fontFamily;
      const paired=mode.value==="Side by side";
      // Stack on tall viewports. Fit the reference inside the same frame without stretching.
      const stacked=paired&&w/h<width/height;
      const cellW=paired&&!stacked?w/2:w,cellH=stacked?h/2:h;
      const factor=Math.min((cellW-12)/sw,(cellH-36)/sh);
      if(factor<=0)return;
      const fw=sw*factor,fh=sh*factor,left=(cellW-fw)/2,top=(cellH-fh)/2+10;
      const fit=Math.min(fw/reference.width,fh/reference.height);
      function caption(text:string,cx:number,cy:number) {
        ctx.fillStyle="#dedede";ctx.fillText(text,cx,cy-8,fw);
      }
      function live(){
        ctx.drawImage(current,left,top,fw,fh);
      }
      function baseline(){
        if(reference.width===sw&&reference.height===sh){
          ctx.drawImage(reference,left,top,fw,fh);
          return;
        }
        const rw=reference.width*fit,rh=reference.height*fit;
        ctx.drawImage(reference,left+(fw-rw)/2,top+(fh-rh)/2,rw,rh);
      }
      ctx.save();
      if(paired){
        caption("Reference",left,top);baseline();
        ctx.translate(stacked?0:cellW,stacked?cellH:0);
        caption("Live preview",left,top);live();
      }else if(mode.value==="Wipe"){
        caption("Reference  /  Live preview",left,top);live();
        const edge=left+fw*wipe.valueAsNumber/100;
        ctx.fillStyle="#fff";ctx.fillRect(edge,top,1,fh);
        ctx.beginPath();ctx.rect(left,top,edge-left,fh);ctx.clip();
        ctx.fillStyle="#171717";ctx.fillRect(left,top,fw,fh);baseline();
      }else{
        caption("Difference · unchanged pixels are black",left,top);
        ctx.fillStyle="black";ctx.fillRect(left,top,fw,fh);
        live();ctx.globalCompositeOperation="difference";baseline();
      }
      ctx.restore();
    }
  };
}
