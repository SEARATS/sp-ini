import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Catalog } from "../src/catalog";
import { parse } from "../src/ini";
import { symbols } from "../src/features";
import { SymbolNavigation } from "../src/symbol-navigation";
import { MeshFiles } from "../src/meshes";

const pos = (line: number, character = 2) => ({ line, character });
const never = () => false;
const base = "file:///mod/vessels/base.ini", other = "file:///mod/vessels/other.ini";
const parts = "[Submodels]\nSubModel1=Dish\n[Dish]\nMesh=Dish\n[SensorSystem1]\nMount=Dish ; Dish\nNotes=Dish";

test("Outline categories nest in source order and enclose their children", () => {
  const result = symbols(parse("[General]\nUnitType=Vessel\n[----- Flight -----]\n[FlightDeck]\n[ === Deck points === ]\n[LaunchPoint1]\nPosition=1,2,3\n[----- Sensors -----]\n[SensorSystem1]"));
  assert.deepEqual(result.map(s => s.name), ["General", "Flight", "Sensors"]);
  assert.deepEqual(result[1].children.map(s => s.name), ["FlightDeck", "Deck points"]);
  assert.equal(result[1].children[1].children[0].children[0].name, "Position");
  assert.equal(result[1].range.end.line, 6);
  assert.equal(result[0].range.end.line, 1);
});

test("Outline prefers SystemName and falls back to the inline header comment", () => {
  const doc = parse([
    "[WeaponSystem1] # Gun Port", "SystemName=MK45 // system ID",
    "[SensorSystem2]", "systemname=SPS-40", "[RecoveryPoint2] #Heli E2",
    "[RecoveryPoint3] // Planes, VTOL->STOL E2", "SystemName=",
    "[Elevator1]; Aft ; sp-ini-ignore duplicate-section",
    "[General] ; sp-ini-ignore duplicate-section", "# Separate comment", "[Physics]"
  ].join("\n"));
  assert.deepEqual(symbols(doc).map(({name, detail}) => [name, detail]), [
    ["WeaponSystem1", "MK45"], ["SensorSystem2", "SPS-40"], ["RecoveryPoint2", "Heli E2"],
    ["RecoveryPoint3", "Planes, VTOL->STOL E2"], ["Elevator1", "Aft"], ["General", undefined], ["Physics", undefined]
  ]);
});

test("references and highlights follow ordinal deck links without matching other ships or unrelated integers", async () => {
  const carrier = "[FlightDeck]\nNumberOfLaunchPoints=3\n[LaunchPoint1]\n[LaunchPoint3]\n[Elevator1]\nAssociatedLaunchPoints=1,2\nValue=2";
  const nav = new SymbolNavigation(new Catalog(), new Map([[base, parse(carrier)], [other, parse(carrier)]]));
  const target = pos(3), links = await nav.references(base, target, false, never);
  assert.deepEqual(links, [{ uri: base, range: { start: pos(5, 25), end: pos(5, 26) } }]);
  assert.deepEqual(nav.highlights(base, pos(5, 25)).map(h => h.range.start.line), [3, 5]);
  assert.equal((await nav.references(base, target, true, never)).length, 2);
  assert.equal(await nav.renameTarget(base, target), undefined);
});

test("rename edits declarations and explicit bindings across a closed inheriting INI; preserves mesh names, comments and free text", async t => {
  const dir = await mkdtemp(join(tmpdir(), "sp-navigation-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const full = join(dir, "child.ini"), uri = pathToFileURL(full).href;
  const child = "#!extend vessels/base.ini\n[SensorSystem3]\nMount=Dish";
  await writeFile(full, child);
  const catalog = new Catalog();
  catalog.add({ uri: base, rel: "vessels/base.ini", source: "Workspace" }, parse(parts));
  catalog.add({ uri, full, rel: "vessels/child.ini", source: "Workspace" }, parse(child));
  // Open buffer moved the declared section one line below its position on disk.
  const nav = new SymbolNavigation(catalog, new Map([[base, parse("\n" + parts)], [other, parse(parts)]]));
  const edit = await nav.rename(base, pos(6, 7), "SearchDish", u => u === base ? 4 : null, never);
  assert.deepEqual(edit.documentChanges.map(d => [d.textDocument, d.edits.map(e => e.range.start.line)]),
    [[{ uri: base, version: 4 }, [3, 2, 6]], [{ uri, version: null }, [2]]]);
  assert.equal((await nav.references(base, pos(3), true, never)).length, 4);
  assert.equal(nav.at(base, pos(4, 6)), undefined);
  assert.equal(nav.at(base, pos(7, 7)), undefined);
  assert.deepEqual(nav.workspace("Dish").map(s => s.location.range.start.line).sort(), [2, 3]);
  assert.ok(nav.workspace("base").some(s => s.name === "base" && s.containerName.includes("vessels/base.ini")));
  await assert.rejects(nav.rename(base, pos(3), "SensorSystem1", () => null, never));
  await assert.rejects(nav.rename(base, pos(3), "[oops]", () => null, never));
  await assert.rejects(nav.rename(base, pos(3), "Other", () => null, () => true));
  catalog.add({ uri: other, rel: "vessels/other.ini", source: "Workshop 42" }, parse(parts));
  const protectedNav = new SymbolNavigation(catalog, new Map([[other, parse(parts)]]));
  assert.equal(await protectedNav.renameTarget(other, pos(2)), undefined);
});

test("rename a collider from the list, header, system, or cargo hold without editing the model",async()=>{
  const text="[Colliders]\nMeshCollider1=DeckCol\nCollider1=Bow\n[DeckCol]\nCollider=DeckCol\n[Bow]\nCollider=Sphere\n[FlightDeck]\nCollider=DeckCol\n[Cargo]\nHold1_Collider=Bow\nNotes=DeckCol\nMount=DeckCol";
  const child="file:///mod/child.ini",derived="#!extend vessels/base.ini\n[SensorSystem1]\nCollider=DeckCol";
  const catalog=new Catalog();
  catalog.add({uri:base,rel:"vessels/base.ini",source:"Workspace"},parse(text));
  const nav=new SymbolNavigation(catalog,new Map([[base,parse(text)],[other,parse(text)],[child,parse(derived)]]));
  for(const [uri,at] of [[base,pos(1,15)],[base,pos(3)],[base,pos(8,10)],[base,pos(8,16)],[child,pos(2,10)]] as const){
    const edit=await nav.rename(uri,at,"DeckSensor",()=>null,never);
    assert.deepEqual(edit.documentChanges.map(d=>[d.textDocument.uri,d.edits.map(e=>e.range.start.line)]),[[base,[3,1,8]],[child,[2]]]);
  }
  for (const at of [pos(3,0),pos(3,8),pos(8,16),pos(1,21)]) {
    const refs=await nav.references(base,at,false,never);
    assert.deepEqual(refs.map(r=>[r.uri,r.range.start.line]),[[base,1],[base,8],[child,2]]);
  }
  assert.deepEqual(await nav.references(base,pos(11,10),false,never),[]);
  const lenses=await nav.sectionLenses(base,never);
  const deck=lenses.find(l=>l.range.start.line===3);
  assert.equal(deck.command.title,"3 references");
  assert.deepEqual(deck.command.arguments[2],await nav.references(base,pos(3),false,never));
  const bow=await nav.rename(base,pos(10,16),"BowShape",()=>null,never);
  assert.deepEqual(bow.documentChanges[0].edits.map(e=>e.range.start.line),[5,2,10]);
  assert.equal(await nav.renameTarget(base,pos(4,11)),undefined);
  assert.equal(await nav.renameTarget(base,pos(6,11)),undefined);
  await assert.rejects(nav.rename(base,pos(3),"Bow",()=>null,never),/already exists/);
});

test("rename rejects duplicate declarations and name collisions", async () => {
  const index = (extra: string) => new SymbolNavigation(new Catalog(), new Map([[base, parse(parts + extra)]]));
  assert.equal(await index("\n[Dish]").renameTarget(base, pos(2)), undefined);
  await assert.rejects(index("\n[Backup]").rename(base, pos(2), "backup", () => null, never), /already exists/);
});

test("multi-level and same-path overrides keep their scope and block ambiguous cross-file renames", async () => {
  const catalog = new Catalog(), open = new Map<string, ReturnType<typeof parse>>();
  const add = (uri: string, rel: string, text: string, source: string) => {
    const doc = parse(text);
    catalog.add({ uri, rel, source }, doc);
    open.set(uri, doc);
  };
  add(base, "vessels/base.ini", parts, "Workspace");
  add(other, "vessels/alias.ini", "#!copy base.ini\n[AI]", "Workspace");
  const leaf = "file:///mods/custom.ini";
  add(leaf, "vessels/custom.ini", "#!extend alias.ini\n[SensorSystem1]\nMount=Dish", "Workspace");
  let nav = new SymbolNavigation(catalog, open);
  assert.ok((await nav.references(base, pos(2), false, never)).some(r => r.uri === leaf));
  const protectedFile = "file:///workshop/override.ini";
  add(protectedFile, "vessels/base.ini", "#!extend vessels/base.ini\n[Dish]\nMesh=Replacement", "Workshop 5");
  catalog.sourceRanks.set("Workshop 5", 0);
  catalog.sourceRanks.set("Workspace", 1);
  nav = new SymbolNavigation(catalog, open);
  assert.ok(nav.implementations(base, pos(2)).some(r => r.uri === protectedFile));
  await assert.rejects(nav.rename(base, pos(2), "DishB", () => null, never), /derived INI/);
});

test("reverse mesh links distinguish two OBJ files with the same object name", async t => {
  const dir = await mkdtemp(join(tmpdir(), "sp-model-navigation-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const catalog = new Catalog(), open = new Map<string, ReturnType<typeof parse>>();
  const models = [];
  for (const name of ["one", "two"]) {
    const rel = name + ".obj", full = join(dir, rel), file = { uri: pathToFileURL(full).href, rel, full, source: "Workspace" };
    await writeFile(full, "o Hull\nv 0 0 0");
    catalog.assets.set(rel, [{ name: rel, file, line: 0, start: 0 }]);
    const uri = pathToFileURL(join(dir, name + ".ini")).href;
    const doc = parse("[Models]\nResourcesRoot=" + rel + "\n[Body]\nMesh=Hull");
    catalog.add({ uri, rel: name + ".ini", source: "Workspace" }, doc);
    open.set(uri, doc);
    models.push({ file, uri });
  }
  const hits = await new SymbolNavigation(catalog, open).meshUses({ file: models[0].file, name: "Hull", line: 0, start: 2 }, new MeshFiles(), true, never);
  assert.deepEqual(hits.map(hit => [hit.uri, hit.range.start.line]), [[models[0].file.uri, 0], [models[0].uri, 3]]);
});
