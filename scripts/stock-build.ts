// Local release builds only. Never use the editor's discovery cache or ship
// build keys. The final index still goes through the full release validator.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {existsSync,closeSync,openSync,readFileSync,readdirSync,readSync,renameSync,statSync,writeFileSync} from "node:fs";
import {dirname,join} from "node:path";
import {gunzipSync} from "node:zlib";
import {build} from "esbuild";

const digest=(data:Buffer)=>createHash("sha256").update(data).digest("hex");

// A game update can replace a file without changing its length. Bound memory
// even for the multi-gigabyte texture stream and hash names as well as bytes.
export function fingerprint(paths:string[],salt:string) {
  const hash=createHash("sha256").update(JSON.stringify(salt));
  const block=Buffer.allocUnsafe(2**20);
  function add(file:string) {
    const stat=statSync(file);
    if (stat.isDirectory()) {
      for(const entry of readdirSync(file).sort())add(join(file,entry));
      return;
    }
    hash.update(JSON.stringify([file,stat.size]));
    const fd=openSync(file,"r");
    try {
      let n=0,total=0;
      while((n=readSync(fd,block))>0){hash.update(block.subarray(0,n));total+=n;}
      if (total!==stat.size) throw Error("Input changed while hashing "+file);
    } finally {closeSync(fd);}
  }
  for(const file of paths)add(file);
  return hash.digest("hex");
}

function report(stage:string,action:string,data:Buffer,started:number) {
  const index=JSON.parse(gunzipSync(data,{maxOutputLength:64*1024*1024}).toString());
  const count=(rows:unknown[])=>rows.reduce<number>((n,row)=>n+Object.keys(row).length,0);
  const summary=stage==="resources"
    ? count(Object.values(index.meshes))+" mesh paths, "+Object.keys(index.textures).length+" textures, "+Object.keys(index.materials).length+" materials"
    : count(Object.values(index.gallery))+" cards";
  console.log(stage+" "+action+" · "+summary+" · "+data.length+" bytes · "+((performance.now()-started)/1000).toFixed(2)+" s");
}

type Build={staged:string; clean:boolean; resources:string; cards:string; run:(step:"resources"|"cards"|"validate")=>void};
export function buildStages({staged,clean,resources,cards,run}:Build) {
  const work=dirname(staged),root=dirname(work),pending:string[]=[];
  function stage(name:"resources"|"cards",key:string) {
    const start=performance.now(),file="stock-"+name;
    if(!clean) {
      let cached:Buffer;
      try {
        const meta=JSON.parse(readFileSync(join(root,file+".json"),"utf8"));
        if(meta.key===key) {
          const bytes=readFileSync(join(root,file+".gz"));
          if(meta.sha256===digest(bytes)) cached=bytes;
          else console.warn(name+" cache checksum mismatch, rebuilding");
        }
      } catch (error) {
        if(error.code!=="ENOENT")console.warn(name+" cache unavailable, rebuilding");
      }
      if(cached) {
        writeFileSync(staged,cached);
        report(name,"reused",cached,start);
        return;
      }
    }
    run(name);
    const data=readFileSync(staged);
    report(name,"rebuilt",data,start);
    writeFileSync(join(work,file+".gz"),data);
    writeFileSync(join(work,file+".json"),JSON.stringify({key,sha256:digest(data)}));
    pending.push(file+".gz",file+".json");
  }
  stage("resources",resources);
  // Bind the gallery to the actual resource output as well as its inputs.
  stage("cards",resources+digest(readFileSync(staged))+cards);
  run("validate");
  // Each rename stays on the same volume. A partial pair fails its checksum.
  for(const file of pending)renameSync(join(work,file),join(root,file));
}

export async function sourceKeys(data:string,python:string) {
  const archives=readdirSync(data).filter(p=>/^(globalgamemanagers|.*\.(assets|resS|resource))$/i.test(p)).sort();
  const versions=execFileSync(python,["-c","import sys, importlib.metadata as m; print(sys.version, sorted((p.name,p.version) for p in m.distributions()))"],{encoding:"utf8"});
  const common=["pnpm-lock.yaml","scripts/stock-build.ts"];
  const resources=fingerprint([...common,"scripts/stock-preview-index.py","reader/stock_reader.py",
    ...archives.map(file=>join(data,file))],process.version+versions);
  // Include the transitive renderer and settings, without invalidating cards
  // when someone edits the manual, language server or an unrelated webview.
  const bundle=await build({entryPoints:["scripts/stock-card-index.ts"],bundle:true,packages:"external",
    platform:"node",write:false,treeShaking:false});
  const optional=["dist/fbx-reader.wasm"].filter(file=>existsSync(file));
  const cards=fingerprint([...common,"dist/stock-reader",...optional,join(data,"StreamingAssets","original")],
    process.version+Intl.Collator().resolvedOptions().locale+digest(Buffer.from(bundle.outputFiles[0].contents)));
  return {resources,cards};
}

async function main() {
  const [data,staged,python,clean]=process.argv.slice(2);
  const started=performance.now();
  const {resources,cards}=await sourceKeys(data,python);
  console.log("Verified bake inputs in "+((performance.now()-started)/1000).toFixed(2)+" s");
  buildStages({staged,resources,cards,clean:clean==="True",run(step){
    const existing="dist/stock-preview-index.json.gz";
    const [cmd,...args]=step==="resources" ? [python,"scripts/stock-preview-index.py",data,staged] :
      step==="cards" ? [process.execPath,"--import","tsx","scripts/stock-card-index.ts",data,staged] :
      [process.execPath,"scripts/check-stock-index.mjs",staged,...(existsSync(existing)?[existing]:[])];
    execFileSync(cmd,args,{stdio:"inherit"});
  }});
  console.log("Total bake time "+((performance.now()-started)/1000).toFixed(2)+" s");
}

if(require.main===module)void main().catch(error=>{console.error(error);process.exitCode=1;});
