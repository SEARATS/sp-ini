import {createServer, type Socket} from "node:net";
import {randomBytes} from "node:crypto";
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {StdioServerTransport} from "@modelcontextprotocol/sdk/server/stdio.js";
import {z} from "zod";
import {pipeName} from "./preview-pipe";

const id=z.string().min(1).max(256);
const target={preview:id.describe("Window-local ID returned by list_previews")};
const views=["current","front","rear","left","right","top","underside","quarter"] as const;
export type Capture = {view:typeof views[number];focus?:string};
export type Action = {type:"capture"} & Capture | {type:"clearance";first:string;second:string} |
  {type:"select";loadout:string} | {type:"parts"} | {type:"stats"};
export interface LivePreview {
  info():{file:string;visible:boolean;ready:boolean;entity?:string;loadout?:string;loadouts:string[]};
  run(action:Action):Promise<unknown>;
}

export function previewServer(previews:Map<string,LivePreview>) {
  const server=new McpServer({name:"sp-ini",version:"1.0.0"});
  const text=(value:unknown)=>({content:[{type:"text" as const,text:JSON.stringify(value)}]});
  const read={readOnlyHint:true,openWorldHint:false};
  function run(key:string,action:Action) {
    const panel=previews.get(key);
    if (!panel) throw Error("Preview no longer exists in this window. Call list_previews again.");
    if (!panel.info().visible) throw Error("Show the Visual Preview tab first, then list previews again.");
    if (!panel.info().ready) throw Error("Preview is refreshing. Retry when ready.");
    return panel.run(action);
  }
  server.registerTool("list_previews",{description:"List open Sea Power entity previews in this editor window, including loadout IDs and readiness.",inputSchema:{},annotations:read},
    async()=>text([...previews].map(([preview,p])=>({preview,...p.info()}))));
  server.registerTool("list_parts",{description:"List part IDs, mesh references and parent IDs in a visible preview.",inputSchema:target,annotations:read},
    async({preview})=>text(await run(preview,{type:"parts"})));
  server.registerTool("select_loadout",{description:"Change a visible preview to a listed loadout ID. Empty string selects aircraft only. Poll list_previews until ready.",inputSchema:{...target,loadout:z.string().max(256)},annotations:{destructiveHint:false,openWorldHint:false}},
    async({preview,loadout})=>text(await run(preview,{type:"select",loadout})));
  server.registerTool("capture_preview",{description:"Capture a shaded PNG of the current preview. Named views fit the model or focus part without moving the editor camera.",inputSchema:{...target,view:z.enum(views).default("current"),focus:id.optional()},annotations:read},
    async({preview,view,focus})=>{
      const data=await run(preview,{type:"capture",view,focus});
      if(typeof data!=="string" || !data.startsWith("iVBOR")) throw Error("Preview did not return a PNG.");
      return {content:[{type:"image" as const,mimeType:"image/png",data}]};
    });
  server.registerTool("preview_stats",{description:"Sample a frame in the visible editor preview. Reports CPU submission time, load milestones, draw calls, triangles, texture count, mesh bytes and largest parts. Unavailable values are null.",inputSchema:target,annotations:read},
    async({preview})=>text(await run(preview,{type:"stats"})));
  server.registerTool("measure_clearance",{description:"Minimum triangle surface distance between two mesh part IDs in the current pose, in scene units. Zero indicates contact or intersection, not penetration depth.",inputSchema:{...target,first:id,second:id},annotations:read},
    async({preview,first,second})=>text(await run(preview,{type:"clearance",first,second})));
  return server;
}

// Each client gets a separate protocol session, sharing only this window's live panels.
export async function listen(previews:Map<string,LivePreview>) {
  const token=randomBytes(32).toString("hex");
  const sockets=new Set<Socket>();
  const listener=createServer(socket=>{
    sockets.add(socket);
    socket.on("error",()=>socket.destroy());
    socket.once("close",()=>sockets.delete(socket));
    socket.setTimeout(5000,()=>socket.destroy());
    // The pipe name is discoverable on Windows. Authenticate before parsing any MCP.
    const accept=()=>{
      const prefix=socket.read(65);
      if (!prefix) return;
      socket.off("readable",accept);
      if (prefix.toString()!==token+"\n") return socket.destroy();
      socket.setTimeout(0);
      const server=previewServer(previews);
      socket.once("close",()=>void server.close());
      void server.connect(new StdioServerTransport(socket,socket,{maxBufferSize:65536})).catch(()=>socket.destroy());
    };
    socket.on("readable",accept);
  });
  listener.maxConnections=16;
  await new Promise<void>((resolve,reject)=>{
    listener.once("error",reject);
    listener.listen(pipeName(token),()=>resolve());
  });
  return {token,dispose(){listener.close();for(const socket of sockets) socket.destroy();}};
}
