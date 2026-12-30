import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {matchShots,readShotBatch} from "../src/shot-batches";

test("bake comparisons keep shot identity across reordered or partial captures and never resolve manifest paths",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"sp-bake-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const shot=(order:number,name:string,yaw=90)=>({
    file:"00"+order+"-"+name+".png",width:1280,height:800,view:{unit:"escort",name,variant:0,yaw}
  });
  const urls:string[]=[];
  async function load(...frames:ReturnType<typeof shot>[]){
    await writeFile(join(dir,"manifest.json"),JSON.stringify({requested:3,frames}));
    return readShotBatch(dir,file=>{urls.push(file);return file;});
  }
  await writeFile(join(dir,"001-Bow.png"),"");
  const a=await load(shot(1,"Bow"),shot(2,"Beam"),shot(3,"Deck"));
  const b=await load(shot(1,"Beam"),shot(2,"Bow",120));
  assert.deepEqual(urls,["001-Bow.png"]);
  const pairs=matchShots(a,b);
  assert.deepEqual(pairs.map(p=>[p.name,p.changes]),[["Bow",["yaw"]],["Beam",[]],["Deck",[]]]);
  assert.equal(pairs[0].baseline.image,"001-Bow.png");
  assert.equal(pairs[0].current.image,undefined);
  assert.equal(pairs[2].current,undefined);
  await assert.rejects(load(shot(1,"Bow"),shot(2,"bow")),/duplicate/);
  await assert.rejects(load({...shot(1,"Bow"),file:"../001-Bow.png"}),/Invalid/);
});
