import assert from "node:assert/strict";
import test from "node:test";
import {materialDifferences,mtlMaterials,type MaterialEdit} from "../src/material-alignment";
function apply(text:string,e:MaterialEdit) {
  const sep=text.includes("\r\n")?"\r\n":"\n",lines=text.split(sep);
  lines[e.line]=lines[e.line].slice(0,e.start)+e.text+lines[e.line].slice(e.end);
  return lines.join(sep);
}
const check=(lib:string,ini:string,dir="")=>{
  const m=mtlMaterials(lib);
  return materialDifferences(m,m.blocks.find(b=>b.name==="Paint"),ini,dir);
};
test("either material can supply the diffuse map without changing options, other materials or comments",()=>{
  const m='newmtl Skip\r\nmap_Kd untouched.png\r\nnewmtl Paint\r\n  map_Kd -clamp on -s 1 1 1 "old map.png"   # local\r\n';
  const ini="[Shader]\r\nPath=Standard\r\n[Textures]\r\n_MainTex=art/new paint.png ; base color\r\n";
  const [issue]=check(m,ini,"units");
  assert.equal(issue.preferredTarget,"mtl");
  const m2=apply(m,issue.toMtl),i2=apply(ini,issue.toIni);
  assert.equal(m2,m.replace("old map.png","../art/new paint.png"));
  assert.equal(i2,ini.replace("art/new paint.png","units/old map.png"));
  assert.equal(check(m2,ini,"units").length,0);
  assert.equal(check(m,i2,"units").length,0);
});
test("one-sided diffuse maps can be added or cleared and comments survive",()=>{
  const m="newmtl Paint\nmap_Kd hull.png  # old\n",i="[Shader]\nPath=Standard";
  let [issue]=check(m,i);
  assert.equal(issue.preferredTarget,"ini");
  assert.deepEqual(check(m,apply(i,issue.toIni)),[]);
  assert.equal(apply(m,issue.toMtl),"newmtl Paint\n  # old\n");
  const blank="newmtl Paint\nnewmtl Another";
  const textured="[Textures]\n_MainTex=hull.png  ; note\n";
  [issue]=check(blank,textured);
  assert.equal(issue.preferredTarget,"mtl");
  assert.equal(apply(blank,issue.toMtl),"newmtl Paint\nmap_Kd hull.png\nnewmtl Another");
  assert.equal(apply(textured,issue.toIni),"[Textures]\n_MainTex=  ; note\n");
});
test("diffuse color fixes retain alpha, normalize equivalent values and ignore ambiguous forms",()=>{
  const m="newmtl Paint\nKd 1 0 0";
  const i="[Properties]\n_Color=Color, {*}00FF0080 ; authored";
  const [issue]=check(m,i);
  assert.equal(issue.preferredTarget,"mtl");
  assert.equal(apply(i,issue.toIni),i.replace("00FF0080","FF000080"));
  assert.equal(apply(m,issue.toMtl),"newmtl Paint\nKd 0 1 0");
  assert.deepEqual(check(apply(m,issue.toMtl),i),[]);
  assert.deepEqual(check(m+"\nKd 0 0 0",i),[]);
  assert.deepEqual(check("newmtl Paint\nmap_Kd -unknown value file.png","[Textures]\n_MainTex=old.png"),[]);
  assert.deepEqual(check(m,"[Models]\nMaterialTextureDiffuse=custom.png"),[]);
});
