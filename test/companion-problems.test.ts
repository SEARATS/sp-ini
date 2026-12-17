import test from "node:test";
import assert from "node:assert/strict";
import {gameProblems} from "../src/companion-problems";
import {snapshot,type Receipt} from "../src/companion-status";

const text="[General]\r\nName=Tug\r\n[Paint]\r\nName=Blue\r\nColor=0";
const receipt:Receipt={path:"C:/Mods/tug.ini",modified:1,completed:2,outcome:"reloaded",message:""};

test("game errors use explicit lines, sections and unambiguous keys",()=>{
  const errors=["tug.ini:2 bad value","Error on line 3","[Paint] Key 'Name' is invalid","Unknown property Color","Missing key Name"];
  assert.deepEqual(gameProblems({...receipt,errors},text).map(p=>p.line),[1,2,3,4,0]);
});

test("duplicate errors collapse and success replaces earlier diagnostics",()=>{
  const errors=["<b>Bad data</b> on line 90","Bad data on line 90"];
  assert.deepEqual(gameProblems({...receipt,errors,outcome:"failed",message:errors[1]},text),[{line:0,message:errors[1]}]);
  assert.deepEqual(gameProblems(receipt,text),[]);
});

test("reject invalid log entries from the local companion",()=>{
  const timestamp=1800000000000;
  for(const errors of [1,[null],["x".repeat(501)],Array(13).fill("error")]) {
    const data=JSON.stringify({session:"a".repeat(32),timestamp,recent:[{...receipt,errors}]});
    assert.deepEqual(snapshot("1\t0.2.3\t"+timestamp+"\tfailed",data,timestamp).recent,[]);
  }
});
