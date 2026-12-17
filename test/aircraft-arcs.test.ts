import test from "node:test";
import assert from "node:assert/strict";
import { DiagnosticSeverity } from "vscode-languageserver/node";
import { Catalog } from "../src/catalog";
import { diagnostics } from "../src/features";
import { parse } from "../src/ini";

function hints(value:string, folder="aircraft", section="WeaponSystem1", type="Hardpoint") {
  const doc=parse("["+section+"]\nType="+type+"\nFiringArcs="+value);
  return diagnostics(doc,new Catalog(),"file:///mod/"+folder+"/unit.ini")
    .filter(issue=>issue.code==="narrow-aircraft-firing-arc");
}

test("aircraft firing arcs use total horizontal width and hint severity",()=>{
  const issues=hints("-2,2");
  assert.equal(issues.length,1);
  assert.equal(issues[0].severity,DiagnosticSeverity.Hint);
  assert.deepEqual(issues[0].range,{start:{line:2,character:11},end:{line:2,character:15}});
  assert.equal(hints("-1,1","aircraft","WeaponSystem2_Default","CIWS").length,1);
  assert.equal(hints("-15,15|178,-178").length,1);
  for (const value of ["-2,3","-3,3","90,-90","0,0","360,360","-2,","bad,2","{min},2"])
    assert.equal(hints(value).length,0,value);
  assert.equal(hints("-2,2","vessels").length,0);
  assert.equal(hints("-2,2","aircraft","SensorSystem1").length,0);
});
