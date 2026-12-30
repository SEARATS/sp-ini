import {constants} from "node:fs";
import {copyFile,mkdtemp,readFile,writeFile} from "node:fs/promises";
import {basename,extname,join,parse} from "node:path";
import type {UnitObjPlan} from "./unit-obj-plan";

const safe=(text:string)=>text.replace(/[^a-z0-9_-]+/gi,"_").slice(0,50)||"model";

// Keep vertex/UV/normal order and relative indices exactly as authored.
// Sea Power uses the most recent o or g, including repeated groups.
function rebind(source:string,library:string,bindings:Map<string,string>) {
  let mesh="",last="";
  const output=["mtllib "+library];
  for(const line of source.replace(/^\uFEFF/,"").split(/\r\n?|\n/)) {
    const data=line.split("#",1)[0].trim();
    if(/^(?:usemtl|mtllib|call|csh|maplib|usemap)(?:\s|$)/i.test(data))continue;
    if(/^[og](?:\s|$)/.test(data)){mesh=data.slice(1).trim();last="";}
    if(/^f\s/.test(data)) {
      const name=bindings.get(mesh)??"Unassigned";
      if(name!==last){output.push("usemtl "+name);last=name;}
    }
    output.push(line);
  }
  return output.join("\n");
}

export async function exportUnitObj(plan:UnitObjPlan,parent:string) {
  if(!plan.models.length)throw Error("Select a loose OBJ under Model sources first.");
  const folder=await mkdtemp(join(parent,"unit-obj-"));
  const textures=new Map<string,string>(),notes=[...plan.notes],files:string[]=[];
  for(const [index,{file,assignments}] of plan.models.entries()) {
    if(!/\.obj$/i.test(file))throw Error("Expected an OBJ source.");
    const stem=(index+1)+"_"+safe(parse(file).name);
    const source=await readFile(file,"utf8");
    const bindings=new Map<string,string>(),mtl=["newmtl Unassigned","Kd 0.8 0.8 0.8"];
    for(const [i,{mesh,name,tint,texture}] of assignments.entries()) {
      const id="m"+(i+1)+"_"+safe(parse(name).name);
      bindings.set(mesh,id);
      mtl.push("","newmtl "+id,"Kd "+(tint?[tint.red,tint.green,tint.blue].map(n=>+n.toFixed(6)).join(" "):"1 1 1"));
      if(tint&&tint.alpha<1)mtl.push("d "+tint.alpha);
      if(!texture)continue;
      if(!textures.has(texture)) {
        const ext=extname(texture);
        const image="base_"+(textures.size+1)+ext;
        if(!/^\.(png|jpe?g|tga|dds)$/i.test(ext)){notes.push(mesh+" · "+name+" · Unsupported image "+basename(texture));continue;}
        try {
          await copyFile(texture,join(folder,image),constants.COPYFILE_EXCL);
          textures.set(texture,image);
        } catch(e) {
          notes.push(mesh+" · "+name+" · Could not copy "+basename(texture)+" ("+e.code+")");
          continue;
        }
      }
      mtl.push("map_Kd "+textures.get(texture));
    }
    await writeFile(join(folder,stem+".mtl"),mtl.join("\n")+"\n",{flag:"wx"});
    await writeFile(join(folder,stem+".obj"),rebind(source,stem+".mtl",bindings),{flag:"wx"});
    files.push(stem+".obj");
  }
  const report=join(folder,"export.txt");
  await writeFile(report,["Unit OBJ export",...files,"",
    "Original model space. Each OBJ uses the unit's base colors in place of any source MTL.",
    "Transforms, repeated instances, cutouts and game shader effects are not baked.",
    "",...notes].join("\n")+"\n",{flag:"wx"});
  return {folder,files,report,notes,textures:textures.size};
}
