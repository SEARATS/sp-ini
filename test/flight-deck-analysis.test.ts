import test from "node:test";
import assert from "node:assert/strict";
import { Catalog } from "../src/catalog";
import { diagnostics, documentLinks, exact, inspect } from "../src/features";
import { parse } from "../src/ini";
import { unitHints } from "../src/unit-hints";

const uri="file:///mod/vessels/carrier.ini";
test("deck hints use seconds, knots and the coordinate system of each path", async()=>{
  const doc=parse("[FlightDeck]\nSpawnInterval=1\nForwardsTaxiVelocity=10\nHoldWaypoints=0,500,1|2,600,1\n[RecoveryPoint4]\nLandingInterval=100\nRotation=180\n[TaxiPath1]\nWaypoints=0,1,2|4,5,6\n[Other]\nLandingInterval=100");
  const hints=await unitHints(doc,uri,{start:{line:0,character:0},end:{line:20,character:0}});
  assert.deepEqual(hints.map(h=>h.label),["s","kt","nmi, ft, nmi","s","°","uu"]);
  assert.equal(hints[3].position.character,"LandingInterval=100".length);
});

test("deck count diagnostics distinguish negative, clipped and missing numbered sections",()=>{
  const check=(text:string)=>diagnostics(parse(text),new Catalog(),uri).map(d=>d.code);
  for (const name of ["Elevator","LaunchPoint","RecoveryPoint","TaxiPoint","TaxiPath","DeckZone"]) {
    const prop="[FlightDeck]\nNumberOf"+name+"s=";
    assert.ok(check(prop+"-1").includes("negative-count"));
    assert.ok(check(prop+"1.5").includes("invalid-value"));
    assert.ok(check(prop+"2147483648").includes("count-overflow"));
    assert.deepEqual(check(prop+"1\n["+name+"1]"),[]);
    assert.deepEqual(check(prop+"2\n["+name+"1]\n["+name+"3]").sort(),["count-too-large","count-too-small"]);
    assert.ok(!check("#!copy vessels/base.ini\n"+prop+"3").includes("count-too-large"));
  }
  assert.deepEqual(check("[DeckZone1]\nNumberOfPoints=3\nPoint1=0,0,0"),["count-too-large"]);
});

test("each elevator launch index gets its own clickable range and definition",()=>{
  const catalog=new Catalog();
  const text="[FlightDeck]\nNumberOfLaunchPoints=5\n[Elevator1]\nAssociatedLaunchPoints=3, 4,5\n"+
    [1,2,3,4,5].map(n=>"[LaunchPoint"+n+"]").join("\n");
  function links(text:string){
    const doc=parse(text);
    return documentLinks(doc,uri,catalog).filter(l=>l.range.start.line===3).map(l=>{
      const {line,character}=l.range.start;
      const ref=exact(inspect(doc,uri,{line,character},catalog))[0];
      assert.equal(l.target,uri+"#L"+(ref.line+1));
      return [doc.lines[line].slice(character,l.range.end.character),doc.lines[ref.line]];
    });
  }
  assert.deepEqual(links(text),[["3","[LaunchPoint3]"],["4","[LaunchPoint4]"],["5","[LaunchPoint5]"]]);
  assert.deepEqual(links(text.replace("[LaunchPoint2]","")), [["3","[LaunchPoint4]"],["4","[LaunchPoint5]"]]);
  assert.deepEqual(links(text.replace("3, 4,5","-1")),[]);
});

test("outlier warnings use local units on deck and nautical miles and feet on airborne routes",()=>{
  const doc=parse(["[General]","Length=173","[SensorSystem15]","Mount=Dummy","MountPosition=0.044,3500.0,0.41",
    "MountRotation=0,3500,0","[TaxiPoint1]","Position=0,0,1","[TaxiPath1]","Waypoints=0,0,10|0,0,200",
    "[FlightDeck]","HelicopterHoldWaypoints=12,3500,-8| 60,500,0","PlaneInitialWaypoint=0,35001,0",
    "[RecoveryPoint1]","CircuitWaypoints=0,2000,4","Position=0,0,500 ; sp-ini-ignore placement-out-of-bounds",
    "[Unrelated]","Position=0,10000,0"].join("\n"));
  const issues=diagnostics(doc,new Catalog(),uri).filter(d=>d.code==="placement-out-of-bounds");
  assert.deepEqual(issues.map(d=>doc.lines[d.range.start.line].slice(d.range.start.character,d.range.end.character)),
    ["0.044,3500.0,0.41","0,0,200","60,500,0","0,35001,0"]);
  assert.ok(issues.every(d=>d.severity===2));
});

test("airfield taxi endpoints link to active points and diagnose broken links on their values",()=>{
  const catalog=new Catalog(),file="file:///mod/land_units/airfield.ini";
  const text="[FlightDeck]\nNumberOfTaxiPaths=1\nNumberOfTaxiPoints=1\n[TaxiPath1]\nFrom=TaxiPoint2\nTo=ParkingShed\n[TaxiPoint2]\nPosition=0,0,1\n[ParkingShed]\nMesh=shed";
  const doc=parse(text);
  const issues=diagnostics(doc,catalog,file);
  assert.ok(issues.some(d=>d.code==="inactive-taxi-endpoint" && d.range.start.line===4 && d.range.start.character===5));
  assert.ok(issues.some(d=>d.code==="missing-reference" && d.range.start.line===5));
  assert.ok(documentLinks(doc,file,catalog).some(l=>l.range.start.line===4 && l.target.endsWith("#L7")));
  assert.ok(!diagnostics(parse(text.replaceAll("TaxiPoint2","TaxiPoint1").replace("To=ParkingShed","To=TaxiPoint1")),catalog,file)
    .some(d=>d.code==="inactive-taxi-endpoint" || d.code==="missing-reference"));
});
