import test from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {gameCliPath,gameReply,gameUnit,openInGame} from "../src/open-in-game";

test("Open in Game sends a unit name only for direct entity paths",()=>{
  assert.equal(gameUnit("C:\\test\\Vessels\\Ferry One.INI"),"Ferry One");
  assert.equal(gameUnit("/mod/aircraft/Test.ini"),"Test");
  assert.equal(gameUnit("/mod/land_units/port.ini"),"port");
  for (const path of ["a.ini","vessels/a_variants.ini","aircraft/a_squadrons.ini","vessels/sub/a.ini",
      "missions/test.ini","vessels/--help.ini","vessels/.ini","vessels/foo.obj"])
    assert.equal(gameUnit(path),undefined);
  assert.throws(()=>openInGame("seapower-cli.exe","Test"),/absolute/);
});

test("Use CLI errors from stderr and require completed selection",()=>{
  assert.equal(gameReply("",JSON.stringify({error:"Sea Power is not running."})).error,"Sea Power is not running.");
  assert.ok(gameReply(JSON.stringify({ok:true,state:"unit-selected"}),"").ok);
  assert.ok(!gameReply(JSON.stringify({ok:true,state:"ready"}),"").ok);
});

test("Only an unconfigured development host falls back to the standalone CLI",()=>{
  const exe=join("dev","external","sp-cli","artifacts","seapower-cli","seapower-cli.exe");
  assert.equal(gameCliPath("custom.exe","dev",()=>true),"custom.exe");
  assert.equal(gameCliPath("","dev",path=>path===exe),exe);
  assert.equal(gameCliPath(undefined,"dev",()=>false),undefined);
  assert.equal(gameCliPath(undefined,undefined,()=>true),undefined);
});
