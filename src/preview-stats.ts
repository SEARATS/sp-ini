import type {BufferAttribute,WebGLRenderer} from "three";
import type {EntityScene} from "./entity-model";
import type {assembledEntity} from "./entity-viewer";

type Preview={scene:EntityScene;view:ReturnType<typeof assembledEntity>};

// Count shared source buffers once. Draw statistics, by contrast, include every
// pass and instance, including overlays and any shadow passes submitted.
export function meshStats({scene,view}:Preview) {
  const buffers=new Set<ArrayBufferLike>();
  const sizes=view.meshes.map(g=>{
    for(const a of [g.index,...Object.values(g.attributes)])if(a)buffers.add((a as BufferAttribute).array.buffer);
    return (g.index??g.attributes.position).count/3;
  });
  const parts=scene.parts.filter(p=>!p.collider&&sizes[p.geometry])
    .map(p=>({id:p.id,name:p.name,triangles:sizes[p.geometry]}))
    .sort((a,b)=>b.triangles-a.triangles).slice(0,5);
  return {parts,geometryBytes:[...buffers].reduce((n,b)=>n+b.byteLength,0)};
}

export function measureFrame(renderer:WebGLRenderer,render:()=>void) {
  const info=renderer.info,auto=info.autoReset;
  try {
    info.autoReset=false;
    info.reset();
    const start=performance.now();
    render();
    return {submitMs:Math.round((performance.now()-start)*100)/100,drawCalls:info.render.calls,
      triangles:info.render.triangles,textures:info.memory.textures,gpuBytes:null};
  } finally {info.autoReset=auto;}
}

export function previewStats(read:()=>{preview:Preview;renderer:WebGLRenderer;key:string},render:()=>void,select:(id:string)=>void) {
  const pane=document.querySelector<HTMLDetailsElement>("#preview-stats");
  let start:number,firstMeshMs:number,loadMs:number,previous:ReturnType<typeof snapshot>,key:string;
  const snapshot=(preview:Preview,renderer:WebGLRenderer)=>({
    firstMeshMs:firstMeshMs??null,loadMs:loadMs??null,...measureFrame(renderer,render),...meshStats(preview)
  });
  function sample() {
    const state=read();
    if(!state?.preview||!state.renderer)throw Error("Wait for a loaded model in the 3D preview.");
    const stats=snapshot(state.preview,state.renderer);
    if(key!==state.key)previous=undefined;
    key=state.key;
    if(pane?.open) {
      const table=document.createElement("table");
      function row(...cells:string[]) {
        const tr=table.insertRow();
        for(const cell of cells)tr.insertCell().textContent=cell;
      }
      row("Metric","Now","Previous");
      function metric(label:string,id:Exclude<keyof typeof stats,"parts">,suffix="",scale=1) {
        const format=(n:number)=>n==null?"—":(n/scale).toLocaleString(undefined,{maximumFractionDigits:2})+suffix;
        row(label,format(stats[id]),format(previous?.[id]));
      }
      metric("First mesh","firstMeshMs"," ms");
      metric("Assembled","loadMs"," ms");
      metric("Submit frame","submitMs"," ms");
      metric("Draw calls","drawCalls");
      metric("Triangles","triangles");
      metric("Textures","textures");
      metric("Mesh buffers","geometryBytes"," MiB",1048576);
      const body=pane.querySelector("div");
      body.replaceChildren(table);
      const help=document.createElement("small");
      help.textContent="Frame includes overlays. GPU time and memory unavailable.";
      body.append(help);
      if(stats.parts.length) {
        const title=document.createElement("strong");title.textContent="Largest meshes · triangles";body.append(title);
        for(const part of stats.parts) {
          const b=document.createElement("button"),value=document.createElement("span");
          b.type="button";b.title="Select "+part.name;b.onclick=()=>select(part.id);
          b.textContent=part.name;value.textContent=part.triangles.toLocaleString();
          b.append(value);body.append(b);
        }
      }
    }
    previous=stats;
    return stats;
  }
  function refresh() {
    if(!pane?.open)return;
    try {sample();}
    catch(e) {pane.querySelector("div").textContent=e.message;}
  }
  if(pane) {
    pane.ontoggle=refresh;
    pane.querySelector("button").onclick=refresh;
  }
  return {
    sample,
    start(loading:boolean) {
      start=loading?performance.now():undefined;
      firstMeshMs=loadMs=undefined;
      if(pane?.open)pane.querySelector("div").textContent=loading?"Loading…":"Preview unavailable";
    },
    mesh(){if(start!==undefined)firstMeshMs??=Math.round(performance.now()-start);},
    ready(){
      if(start!==undefined)loadMs=Math.round(performance.now()-start);
      refresh();
    }
  };
}
