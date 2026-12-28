import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {parse} from "../src/ini";
import {formations,projectWave,waveConfig} from "../src/campaign-waves";

const read=(path:string)=>readFileSync(path,"utf8");

test("the manual includes each chapter and lists the extension's commands and settings",()=>{
  const index=read("docs/manual.md");
  const chapters=[...index.matchAll(/\[\d+\. [^\]]+\]\(manual\/([\w-]+\.md)\)/g)].map(m=>m[1]);
  assert.deepEqual(chapters.sort(),readdirSync("docs/manual").filter(f=>f.endsWith(".md")).sort());
  const {contributes}=JSON.parse(read("package.json"));
  const ids=[...contributes.commands.map((c:{command:string})=>c.command),
    ...[contributes.configuration].flat().flatMap(group=>Object.keys(group.properties))];
  const reference=read("docs/manual/reference.md");
  assert.deepEqual(ids.filter(id=>!reference.includes("`"+id+"`")),[]);
});

test("the copyable reinforcement lesson matches the live preview in both economies",()=>{
  const example=read("docs/manual/reinforcements.md").split("## Try a small delivery")[1];
  const [mission,file]=[...example.matchAll(/```ini\r?\n([\s\S]*?)```/g)].map(m=>parse(m[1]));
  const {points,waves}=waveConfig(mission).missions[0],groups=formations(file);
  const totals=(ids:string[],level:string)=>{
    const r=projectWave(groups,ids,level);
    assert.deepEqual(r.errors,[]);
    return [r.ships,r.aircraft];
  };
  assert.deepEqual(totals(waves,"Moderate"),[1,3]);
  assert.deepEqual(totals(waves,"Difficult"),[1,2]);
  assert.deepEqual(totals(points,"Moderate"),[0,2]);
});
