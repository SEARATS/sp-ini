import {test} from "node:test";
import assert from "node:assert/strict";
import {checkIni} from "../src/analysis";
import {Catalog} from "../src/catalog";
import {parse} from "../src/ini";
import {Materials} from "../src/materials";
import {MeshFiles} from "../src/meshes";
import {defaultMissingEntries} from "../src/missing-entries";

test("warn at authored Search radar arcs in definitions and unit overrides",async()=>{
  const uri="file:///mod/systems/sensors.ini", catalog=new Catalog();
  const definitions=parse("[Sweep]\nType=Search\nViewArcs=60\n[Forward]\nType=DirectedSearch\nViewArcs=60");
  catalog.add({uri,rel:"systems/sensors.ini",source:"Workspace"},definitions);
  const materials=new Materials(file=>file===uri ? definitions : undefined);
  const warnings=async(doc:ReturnType<typeof parse>,file:string)=>(await checkIni(doc,file,
    {checked:catalog,full:catalog,excludes:()=>false},defaultMissingEntries,new MeshFiles(),undefined,undefined,materials))
    .filter(d=>d.code==="search-radar-view-arcs");
  const direct=await warnings(definitions,uri);
  assert.deepEqual(direct.map(d=>[d.severity,d.range.start.line,d.range.end.character]),[[2,2,8]]);
  const mounts=[["Radar","Sweep"],["Radar","Forward"],["Visual","Sweep"],["Radar","Unknown"]];
  const unit=parse(mounts.map(([type,name],i)=>`[SensorSystem${i+1}]\nType=${type}\nSystemName=${name}\nViewArcs=-30,30|-10,15`).join("\n"));
  assert.deepEqual((await warnings(unit,"file:///mod/vessels/example.ini")).map(d=>d.range.start.line),[3]);
  assert.deepEqual(await warnings(parse("[Sweep]\nType=Search\nViewArcs=60 ; sp-ini-ignore search-radar-view-arcs"),uri),[]);
});
