import test from "node:test";
import assert from "node:assert/strict";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import {Group,Mesh,BoxGeometry} from "three";
import {clearance} from "../src/preview-measure";
import {listen,type LivePreview} from "../src/preview-mcp";

test("live mesh clearance follows scale, parenting and edits without changing shared buffers",()=>{
  const geometry=new BoxGeometry(),index=geometry.index.array.slice();
  const nodes=new Map<string,Group>();
  for(const id of ["wing","skyhawk"]){
    const mesh=new Mesh(geometry);
    mesh.userData.partId=id;
    nodes.set(id,new Group().add(mesh));
  }
  const measure=()=>clearance(nodes,"wing","skyhawk");
  nodes.get("wing").scale.x=3;
  nodes.get("skyhawk").position.x=2.5;
  assert.equal(measure().distance,.5);
  nodes.get("skyhawk").position.x=2;
  assert.equal(measure().contact,true);
  nodes.get("skyhawk").position.x=1.75;
  assert.equal(measure().contact,true);
  assert.deepEqual(geometry.index.array,index);
  assert.throws(()=>clearance(nodes,"wing","missing"),/No mesh/);
});

test("stdio connects to one editor session and rejects stale or hidden panels", {timeout:15000}, async t=>{
  let visible=true,ready=true;
  const calls=[];
  const panel:LivePreview={
    info:()=>({visible,ready,file:"test.ini",loadouts:["","Pair"]}),
    async run(action){calls.push(action);return action.type==="capture"?"iVBORw0KGgo=":[];}
  };
  const panels=new Map([["1",panel]]);
  const session=await listen(panels);
  const client=new Client({name:"preview-test",version:"1"});
  t.after(async()=>{session.dispose();await client.close();});
  const transport=new StdioClientTransport({command:process.execPath,
    args:["--import","tsx","src/preview-stdio.ts"],env:{SP_INI_SESSION:session.token}});
  await client.connect(transport);
  assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),
    ["capture_preview","list_parts","list_previews","measure_clearance","preview_stats","select_loadout"]);
  const call=(name:string,args={})=>client.callTool({name,arguments:{preview:"1",...args}});
  assert.match(JSON.stringify(await client.callTool({name:"list_previews"})),/test.ini/);
  assert.deepEqual((await call("capture_preview")).content,[{type:"image",mimeType:"image/png",data:"iVBORw0KGgo="}]);
  assert.deepEqual(calls,[{type:"capture",view:"current",focus:undefined}]);
  assert.ok((await call("capture_preview",{view:"wrong"})).isError);
  await call("preview_stats");
  assert.deepEqual(calls.at(-1),{type:"stats"});
  ready=false;
  assert.ok((await call("list_parts")).isError);
  visible=false;
  assert.ok((await call("select_loadout",{loadout:"Pair"})).isError);
  panels.clear();
  assert.ok((await call("list_parts")).isError);
  assert.equal(calls.length,2);
});
