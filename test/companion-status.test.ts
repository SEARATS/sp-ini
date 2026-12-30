import test from "node:test";
import assert from "node:assert/strict";
import {companionStatus,snapshot,SavedFiles} from "../src/companion-status";

test("Hotreload status rejects stale, closed and invalid heartbeats",()=>{
  const now=1800000000000;
  const prefix="1\t0.2.3\t"+now+"\t";
  for (const state of ["idle","watching","reloaded","failed"])
    assert.equal(companionStatus(prefix+state,now),"0.2.3 · "+state);
  assert.equal(companionStatus(prefix+"watching",now+21000),"stale");
  assert.equal(companionStatus(prefix+"closed",now),"offline");
  assert.equal(companionStatus("2"+prefix+"watching",now),"offline");
  assert.equal(companionStatus(prefix+"junk",now),"offline");
});

const stamp=1800000000000, session="a".repeat(32), path="C:/Mods/Port/vessels/tug.ini";
const record={path:"c:\\mods\\port\\vessels\\Tug.ini",modified:stamp-700,completed:stamp-100,outcome:"reloaded",message:""};
const heartbeat="1\t0.2.3\t"+stamp+"\treloaded";
const frame=snapshot(heartbeat,JSON.stringify({timestamp:stamp,session,recent:[record]}),stamp);

test("a reload must match the latest save, path, timestamp and session exactly once",()=>{
  const files=new SavedFiles();
  files.save(session,path,record.modified-1,stamp-900);
  assert.deepEqual(files.collect(frame,stamp),[]);
  files.save(session,path,record.modified,stamp-700);
  files.save(session,path.replace("Port","Other"),record.modified,stamp-700);
  assert.deepEqual(files.collect(frame,stamp),[{...record,path}]);
  assert.deepEqual(files.collect(frame,stamp),[]);
  assert.deepEqual(files.results,[{...record,path}]);
  files.save(session,path,record.modified,stamp-700);
  assert.deepEqual(files.collect({...frame,session:"b".repeat(32)},stamp),[]);
  assert.deepEqual(files.results,[]);
  assert.deepEqual(files.collect(frame,stamp),[]);
});

test("older results never acknowledge newer saves, even on a coarse file system",()=>{
  const files=new SavedFiles();
  files.save(session,path,record.modified,stamp);
  assert.deepEqual(files.collect(frame,stamp),[]);
  const failed={...record,path,completed:stamp+1000,outcome:"failed" as const,message:"Missing INI"};
  assert.deepEqual(files.collect({...frame,recent:[failed]},stamp+1000),[failed]);
});

test("old companions, invalid sidecars and mismatched writes still show the heartbeat",()=>{
  for(const text of ["","null","{}",JSON.stringify({session,timestamp:stamp-1,recent:[record]})])
    assert.deepEqual(snapshot(heartbeat,text,stamp),{state:"0.2.3 · reloaded"});
  assert.deepEqual(snapshot(heartbeat,"{}",stamp+21000),{state:"stale"});
});
