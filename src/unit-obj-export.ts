import { mkdir, mkdtemp, rm, writeFile, open } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { Euler, MathUtils, Matrix3, Matrix4, Quaternion, Vector3 } from "three";
import type { EntityScene } from "./entity-model";

function floats(data:string) {
  const bytes = Buffer.from(data,"base64");
  return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
}

export async function exportUnitObj(directory:string, label:string, scene:EntityScene, signal?:AbortSignal, hidden?:ReadonlySet<string>) {
  const safe = (s:string) => s.replace(/[^a-z0-9_-]+/gi,"_").slice(0,80) || "unit";
  const parts = new Map(scene.parts.map(part=>[part.id,part]));
  const transforms = new Map<string,Matrix4>();
  function world(id:string):Matrix4 {
    if (transforms.has(id)) return transforms.get(id);
    const part = parts.get(id);
    const [x,y,z] = part.position, [rx,ry,rz] = part.rotation.map(MathUtils.degToRad);
    const local = new Matrix4().compose(new Vector3(-x,y,z),new Quaternion().setFromEuler(new Euler(rx,-ry,-rz,"YXZ")),
      new Vector3().fromArray(part.scale));
    if (parts.has(part.parent)) local.premultiply(world(part.parent));
    transforms.set(id,local);
    return local;
  }
  function visible(part:EntityScene["parts"][number]) {
    // The viewer tracks each surface independently, including children of hidden nodes.
    if (hidden) return !hidden.has(part.id);
    for (let node=part; node; node=parts.get(node.parent)) {
      if (node.visible===false) return false;
    }
    return true;
  }
  const visual = scene.parts.filter(p=>!p.collider && p.geometry!==undefined && visible(p));
  // Keep unique base names available even when an earlier collision needs a suffix.
  const reserved = new Set(visual.map(p=>safe(p.name).toLowerCase()));
  const nextSuffix = new Map<string,number>();
  function objectName(name:string) {
    const base=safe(name), key=base.toLowerCase();
    if (!nextSuffix.has(key)) {
      nextSuffix.set(key,2);
      return base;
    }
    let n=nextSuffix.get(key), candidate:string;
    do {
      const suffix="_"+n++;
      candidate=base.slice(0,80-suffix.length)+suffix;
    } while (reserved.has(candidate.toLowerCase()));
    nextSuffix.set(key,n);
    reserved.add(candidate.toLowerCase());
    return candidate;
  }
  if (!visual.length) throw Error("This unit has no resolved visual meshes to export.");
  const folder = await mkdtemp(join(directory,safe(label)+"-"));
  try {
    const obj = await open(join(folder,"model.obj"),"wx");
    const materials = new Map<string,string>(), mtl:string[] = [];
    const textures = new Map<number,string>();
    try {
      await obj.writeFile("mtllib model.mtl\n");
      let vertex = 1, uvIndex = 1, normalIndex = 1;
      for (const part of visual) {
        signal?.throwIfAborted();
        const geo = scene.geometry[part.geometry], points = floats(geo.positions), uv = floats(geo.uvs);
        const normals = geo.normals ? floats(geo.normals) : undefined;
        const matrix = world(part.id), mirrored = matrix.determinant()<0, normalMatrix = new Matrix3().getNormalMatrix(matrix);
        const material = part.materialName || "unassigned", key = JSON.stringify([material,part.texture]);
        if (!materials.has(key)) {
          const name = "mat_"+materials.size+"_"+safe(material);
          materials.set(key,name);
          mtl.push("newmtl "+name,"Kd 1 1 1");
          const ini = ["[Shader]","Path=Marmoset/Bumped Specular IBL","","[Properties]","_Color=Color,white"];
          if (part.texture!==undefined) {
            let path = textures.get(part.texture);
            if (!path) {
              const png = Buffer.from(scene.textures[part.texture].png,"base64");
              path = "textures/"+createHash("sha256").update(png).digest("hex").slice(0,20)+".png";
              await mkdir(join(folder,"textures"),{recursive:true});
              await writeFile(join(folder,path),png);
              textures.set(part.texture,path);
            }
            mtl.push("map_Kd "+path);
            ini.push("","[Textures]","_MainTex="+path);
          }
          await writeFile(join(folder,name+".ini"),ini.join("\n")+"\n");
          mtl.push("");
        }
        await obj.writeFile("o "+objectName(part.name)+"\nusemtl "+materials.get(key)+"\n");
        const p = new Vector3();
        let lines:string[] = [];
        for (let i=0;i<points.length/3;i+=3) {
          const face:string[] = [];
          for (let corner=0;corner<3;corner++) {
            const j=i+corner;
            lines.push("v "+p.fromArray(points,3*j).applyMatrix4(matrix).toArray().join(" "));
            const tex = uv.length>=2*j+2 ? uvIndex++ : "";
            if (tex) lines.push("vt "+uv[j*2]+" "+uv[j*2+1]);
            const normal = normals && normals.length>=3*j+3 ? normalIndex++ : "";
            if (normal) lines.push("vn "+p.fromArray(normals,3*j).applyNormalMatrix(normalMatrix).toArray().join(" "));
            face.push(String(vertex++)+(tex || normal ? "/"+tex : "")+(normal ? "/"+normal : ""));
          }
          if (mirrored) face.reverse();
          lines.push("f "+face.join(" "));
          if (lines.length>=4096) {
            signal?.throwIfAborted();
            await obj.writeFile(lines.join("\n")+"\n"); lines=[];
          }
        }
        if (lines.length) await obj.writeFile(lines.join("\n")+"\n");
      }
    } finally { await obj.close(); }
    await writeFile(join(folder,"model.mtl"),mtl.join("\n"));
    return {folder,warnings:scene.warnings};
  } catch (error) { await rm(folder,{recursive:true,force:true}); throw error; }
}
