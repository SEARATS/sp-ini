import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {mkdtemp, mkdir, writeFile, readFile,rm,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import * as path from "node:path";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";

test("MCP discovery defaults on and remains a user-controlled setting",async()=>{
  const manifest=JSON.parse(await readFile("package.json","utf8"));
  const setting=manifest.contributes.configuration.properties["seapowerIni.mcp.enabled"];
  assert.equal(setting.default,true);
  assert.equal(setting.scope,"application");
});

test("MCP exposes read-only INI tools over stdio with scoped paths, pagination and fresh buffers",async t=>{
  const tmp=await mkdtemp(path.join(tmpdir(),"sp-ini-mcp-"));
  t.after(()=>rm(tmp,{recursive:true,force:true,maxRetries:5}));
  const root=path.join(tmp,"test mod"),file="vessels/sample.ini";
  await mkdir(path.join(root,"vessels"),{recursive:true});
  const text="[General]\nUnitType=Vessel\n[Models]\nResourcesRoot=demo.obj\nResourcesMesh=Body\n[Submodels]\nSubModel1=Cab\n[Cab]\nMesh=Cab\nPosition=0,1,2\nPosition=0,0,0";
  const source=path.join(root,file);
  await writeFile(source,text);
  await writeFile(path.join(tmp,"outside.ini"),"[Private]");
  await symlink(tmp,path.join(root,"external"),"junction");
  await build({entryPoints:["src/mcp.ts","src/server.ts"],bundle:true,platform:"node",target:"node18",outdir:tmp,external:["vscode"]});
  const alias=path.join(tmp,"project alias");
  await symlink(root,alias,"junction");
  const client=new Client({name:"test",version:"1.0"});
  try {
    await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(tmp,"mcp.js"),alias]}));
    const {tools}=await client.listTools();
    assert.equal(tools.length,24);
    const params={file,line:6,character:11,query:"Cab",newName:"Room"};
    const results=new Map();
    for (const tool of tools) {
      assert.equal(tool.annotations?.readOnlyHint,true);
      const args=Object.fromEntries((tool.inputSchema.required ?? []).map(key=>[key,params[key]]));
      const result=await client.callTool({name:tool.name,arguments:args});
      const body=result.content[0].text;
      assert.ok(!result.isError,tool.name+" "+body.slice(0,150));
      assert.doesNotMatch(body,/data:image|command:/i);
      results.set(tool.name,JSON.parse(body));
    }
    assert.match(results.get("analyze_workspace").summary,/Analyzed 1 INIs/);
    assert.ok(results.get("analyze_workspace").total>0);
    assert.ok(results.get("validate_ini").total>0);
    assert.ok(results.get("quick_fixes").total>0);
    assert.equal(results.get("go_to_definition").items[0].range.start.line,7);
    assert.equal(results.get("find_references").total,2);
    assert.equal(results.get("search_mesh_references").items[0].mesh,"Cab");
    assert.match(JSON.stringify(results.get("rename_preview")),/Room/);
    assert.equal(await readFile(source,"utf8"),text);
    const forbidden=await client.callTool({name:"seapower/kitAsset",arguments:{}});
    assert.ok(forbidden.isError);
    const page=await client.callTool({name:"document_symbols",arguments:{file,limit:1,offset:1}});
    assert.equal(JSON.parse(page.content[0].text).nextOffset,2);
    for (const bad of ["../outside.ini","external/outside.ini",source,"demo.obj"]) {
      assert.ok((await client.callTool({name:"validate_ini",arguments:{file:bad}})).isError,bad);
    }
    assert.ok((await client.callTool({name:"hover",arguments:{file,line:99,character:0}})).isError);
    assert.ok((await client.callTool({name:"validate_ini",arguments:{file,method:"seapower/kitAsset"}})).isError);
    await writeFile(source,"[Replacement]\nName=Changed");
    const latest=await client.callTool({name:"document_symbols",arguments:{file}});
    assert.equal(JSON.parse(latest.content[0].text).items[0].name,"Replacement");
    await client.callTool({name:"refresh_index",arguments:{}});
    const updated=await client.callTool({name:"search_mesh_references",arguments:{query:"Cab"}});
    assert.equal(JSON.parse(updated.content[0].text).total,0);
    assert.ok(JSON.parse(updated.content[0].text).indexGeneration>results.get("search_mesh_references").indexGeneration);
  } finally {
    await client.close();
  }
});
