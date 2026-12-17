import test from "node:test";
import assert from "node:assert/strict";
import {resolve,join} from "node:path";
import {readFileSync} from "node:fs";
import {bakeReply,screenshotTemplate} from "../src/screenshot-bake";

test("screenshot INI defaults match the example, with an editable unit",()=>{
  assert.equal(screenshotTemplate().trim(),readFileSync("docs/hotreload/screenshots.ini","utf8").replaceAll("\r","").trim());
  assert.match(screenshotTemplate("Ferry One"),/Unit=Ferry One\n/);
});

test("only accept a finished batch directly under the chosen folder",()=>{
  const parent=resolve("shots"),output=join(parent,"bake-test");
  const ok={ok:true,state:"baked",count:3,output};
  assert.deepEqual(bakeReply(JSON.stringify(ok),"",parent),{count:3,output});
  for (const change of [{state:"validated"},{count:0},{output:resolve("unrelated")},{ok:false}])
    assert.throws(()=>bakeReply(JSON.stringify({...ok,...change}),"",parent));
  assert.throws(()=>bakeReply("",'{"error":"wrong variant"}',parent),/wrong variant/);
});
