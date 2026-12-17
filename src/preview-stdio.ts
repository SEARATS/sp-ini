// MCP clients spawn this stdio adapter. The actual server lives in the editor.
import {createConnection} from "node:net";
import {pipeName} from "./preview-pipe";

const token=process.env.SP_INI_SESSION;
if (!/^[a-f0-9]{64}$/.test(token ?? "")) throw Error("Start Preview MCP in Sea Power INI and copy its configuration.");
const socket=createConnection(pipeName(token),()=>{
  socket.write(token+"\n");
  process.stdin.pipe(socket);
  socket.pipe(process.stdout);
});
socket.on("error",()=>{
  console.error("Preview session unavailable. Start Preview MCP in the target window and refresh the client configuration.");
  process.exitCode=1;
});
socket.on("close",()=>process.stdin.destroy());
