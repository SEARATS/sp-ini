import assert from "node:assert/strict";
import {test} from "node:test";
import {TextDocument} from "vscode-languageserver-textdocument";
import {Catalog} from "../src/catalog";
import {diagnosticFixes} from "../src/diagnostic-fixes";
import {diagnostics} from "../src/features";
import {iniFolds} from "../src/folding";
import {parse} from "../src/ini";
import {iniCategories,promotedDivider} from "../src/ini-categories";

test("Tarawa dividers fold at each level and promote only the chosen heading",()=>{
  const lines=["[--- FlightDeck Definitions ---]","[ === Helicopter Taxi === ]","  [ ---- Takeoff  ---- ] // keep",
    "[TaxiPath1]","A=1","[ --- Taxi to queue --- ]","[TaxiPath2]","A=2"];
  assert.deepEqual(iniFolds(lines).map(r=>[r.startLine,r.endLine]),[[0,7],[1,7],[2,4],[3,4],[5,7],[6,7]]);
  lines[2]=promotedDivider(lines[2]);
  assert.equal(lines[2],"  [ ==== Takeoff  ==== ] // keep");
  assert.deepEqual(iniCategories(parse(lines.join("\n"))).categories.map(h=>h.level),[1,2,2,3]);
  assert.equal(promotedDivider(lines[2]),"  [==== Takeoff  ====] // keep");
  for (const line of [lines[0],lines[3],"[ ---- ]","# --- Taxi ---","A=1"]) assert.equal(promotedDivider(line),undefined);
});

test("diagnostic repairs preserve comments and avoid guessing counts across gaps",()=>{
  const uri="file:///mod/vessels/ship.ini",catalog=new Catalog();
  const text="[General]\nUnitType=Vessel\nArmorType=Heavyd // note\nLength=3\nLength=4\n[Colliders]\nNumberOfColliders=3\nCollider1=a";
  function repairs(source:string,code:string) {
    const doc=parse(source),document=TextDocument.create(uri,"seapower-ini",4,source);
    return diagnostics(doc,catalog,uri).filter(d=>d.code===code).flatMap(d=>
      diagnosticFixes(document,doc,catalog,d,false).map(a=>TextDocument.applyEdits(document,a.edit.changes[uri])));
  }
  assert.ok(repairs(text,"invalid-value").some(s=>s.includes("ArmorType=Heavy // note")));
  const duplicates=repairs(text,"conflicting-duplicate-key");
  assert.equal(duplicates.length,2);
  assert.ok(duplicates.some(s=>s.includes("; Length=3\nLength=4")));
  assert.ok(repairs(text,"count-too-large")[0].includes("NumberOfColliders=1"));
  assert.deepEqual(repairs(text+"\nCollider4=b","count-too-large"),[]);
});

test("repair contiguous lists together without changing gaps, comments, repeated keys or suppressed counts",()=>{
  const uri="file:///mod/vessels/carrier.ini",catalog=new Catalog();
  const source=["[Colliders]","NumberOfColliders=0 // keep","Collider1=Hull","MeshCollider1=Deck",
    "[FlightDeck] ; carrier","[LaunchPoint1]","[LaunchPoint2]","[RecoveryPoint1]",
    "[Models]","NumberOfSubModels=1","SubModel1=Bridge","SubModel3=Radar",
    "[DeckZone1]","NumberOfPoints=2 ; sp-ini-ignore count-too-large","Point1=4,0,1",
    "[DeckZone2]","NumberOfPoints=2","Point1=1,0,1","Point1=2,0,1"].join("\r\n");
  const doc=parse(source),document=TextDocument.create(uri,"seapower-ini",7,source);
  const issue=diagnostics(doc,catalog,uri).find(d=>d.code==="count-too-small"&&d.range.start.line===5);
  const [single,all]=diagnosticFixes(document,doc,catalog,issue,false);
  const result=source.replace("carrier","carrier\r\nNumberOfLaunchPoints=2");
  assert.equal(TextDocument.applyEdits(document,single.edit.changes[uri]),result);
  assert.equal(all.title,"Update 5 list counts in this file");
  assert.equal(TextDocument.applyEdits(document,all.edit.changes[uri]),result
    .replace("NumberOfColliders=0","NumberOfColliders=1")
    .replace("[Colliders]","[Colliders]\r\nNumberOfMeshColliders=1")
    .replace("LaunchPoints=2","LaunchPoints=2\r\nNumberOfRecoveryPoints=1\r\nNumberOfDeckZones=2"));
});

test("each missing flight-deck index can be removed or defined with its count",()=>{
  const uri="file:///mod/vessels/carrier.ini",catalog=new Catalog();
  const text=["[FlightDeck]","NumberOfLaunchPoints=8 // deck count","[RecoveryPoint1]",
    "BlocksLaunchPoints=1, 9, 10 // deck","AssociatedElevators=2"].join("\r\n");
  const document=TextDocument.create(uri,"seapower-ini",7,text),doc=parse(text);
  const fixes=(value:string)=>{
    const issue=diagnostics(doc,catalog,uri).find(d=>d.code==="missing-reference" && document.getText(d.range)===value);
    return diagnosticFixes(document,doc,catalog,issue,true).map(a=>{
      const edit=a.edit.documentChanges[0];
      assert.ok("textDocument" in edit && edit.textDocument.version===7);
      return TextDocument.applyEdits(document,edit.edits as import("vscode-languageserver").TextEdit[]);
    });
  };
  const [create,remove]=fixes("9");
  assert.ok(create.includes("NumberOfLaunchPoints=9 // deck count") && create.endsWith("[LaunchPoint9]\r\n"));
  assert.ok(remove.includes("BlocksLaunchPoints=1, 10 // deck"));
  assert.ok(fixes("10")[1].includes("BlocksLaunchPoints=1, 9 // deck"));
  const [elevator,empty]=fixes("2");
  assert.ok(elevator.includes("[FlightDeck]\r\nNumberOfElevators=2") && elevator.endsWith("[Elevator2]\r\n"));
  assert.ok(empty.endsWith("AssociatedElevators="));
});
