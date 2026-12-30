import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {gunzipSync,gzipSync} from "node:zlib";
import {buildStages,fingerprint} from "../scripts/stock-build";

test("stock builds reuse only verified stages and validate even after a complete hit",t=>{
  const root=mkdtempSync(join(tmpdir(),"stock-index-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,"work"));
  const staged=join(root,"work","index.gz"),file=join(root,"resource");
  const read=()=>JSON.parse(gunzipSync(readFileSync(staged)).toString());
  function bake(expected:string,model:string,settings:string,clean=false,fail=false) {
    writeFileSync(file,model);
    const resources=fingerprint([file],"test-reader");
    const steps:string[]=[];
    buildStages({staged,clean,resources,cards:settings,run(name){
      steps.push(name);
      if(name==="validate") {
        if(fail)throw Error("validation failed");
        assert.deepEqual(read().gallery.parts,[model,settings]);
        return;
      }
      const data=name==="resources" ? {meshes:{example:{hull:model}},materials:{},textures:{}} : read();
      if(name==="cards")data.gallery={parts:[data.meshes.example.hull,settings]};
      writeFileSync(staged,gzipSync(JSON.stringify(data)));
    }});
    assert.equal(steps.join(" "),expected);
    return read();
  }
  const full="resources cards validate";
  const initial=bake(full,"A","day");
  assert.deepEqual(bake("validate","A","day"),initial);
  bake("cards validate","A","night");
  const changed=bake(full,"B","night");
  assert.deepEqual(bake(full,"B","night",true),changed);
  writeFileSync(join(root,"stock-cards.gz"),"interrupted");
  assert.deepEqual(bake("cards validate","B","night"),changed);
  assert.throws(()=>bake(full,"C","night",false,true),/validation failed/);
  assert.deepEqual(bake("validate","B","night"),changed);
});
