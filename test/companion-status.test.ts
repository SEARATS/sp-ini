import test from "node:test";
import assert from "node:assert/strict";
import {companionStatus} from "../src/companion-status";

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
