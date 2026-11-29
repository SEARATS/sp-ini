import test from "node:test";
import assert from "node:assert/strict";
import { Range } from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";
import { Catalog } from "../src/catalog";
import { parse } from "../src/ini";
import { formatIni, materialColors, presentColor, selectionRanges, signature } from "../src/ini-editor-tools";
import { SymbolNavigation } from "../src/symbol-navigation";
import { unityColors, unityColorPresentation } from "../src/material-properties";

test("formatting preserves comments, blank lines, directives and the value's internal spacing", () => {
  const doc = parse("#!extend vessels/test.ini\r\n[AI]\r\n  Role  =  Carrier, CVS   # note\r\nKey   =   ; empty");
  assert.deepEqual(formatIni(doc), [
    { range: Range.create(2, 6, 2, 11), newText: "=" }, { range: Range.create(3, 3, 3, 10), newText: "= " }]);
  assert.deepEqual(formatIni(doc, Range.create(2, 0, 3, 0)), formatIni(doc).slice(0, 1));
  assert.deepEqual(formatIni(parse("[AI]\nRole=Carrier, CVS   # note")), []);
});

test("signatures track waypoint tuple and animation step fields", () => {
  const doc = parse("[RecoveryPoint3]\nCircuitWaypoints=0,300,-1|1,400,2 # note");
  const hint = signature(doc, "vessels/ship.ini", { line: 1, character: doc.lines[1].indexOf("400") }, new Catalog());
  assert.equal(hint.activeParameter, 1);
  assert.equal(hint.signatures[0].parameters[1].label, "Altitude (ft)");
  assert.equal(signature(doc, "vessels/ship.ini", { line: 1, character: doc.lines[1].length }, new Catalog()), null);
  const anim = parse("[Sequence1]\nStep1=0|1,2,3|");
  assert.equal(signature(anim, "animations/demo.ini", { line: 1, character: anim.lines[1].length }, new Catalog()).activeParameter, 2);
});

test("color picker expands short hex and retains alpha and the game's escape convention", () => {
  const doc = parse("[Properties]\n_Tint=Color,{*}F008 ; red\n_Other=Color,white\n_Value=Float,1\n[Unused]\n_Tint=Color,{*}000");
  const colors = materialColors(doc);
  assert.equal(colors.length, 2);
  const { color, range } = colors[0];
  assert.deepEqual(color, { red: 1, green: 0, blue: 0, alpha: 136 / 255 });
  assert.equal(doc.lines[1].slice(range.start.character, range.end.character), "{*}F008");
  assert.equal(presentColor(color, range, "{*}F008")[0].textEdit.newText, "{*}FF000088");
  assert.equal(presentColor(colors[1].color, colors[1].range, "white")[0].label, "{*}FFFFFF");
});

test("expand selection grows from a component through its tuple, value, section and category", () => {
  const doc = parse("[--- Deck ---]\n[TaxiPath1]\nWaypoints=1,2,3|4,5,6\n[TaxiPath2]\nA=1");
  let node = selectionRanges(doc, [{ line: 2, character: 12 }])[0];
  const ranges: Range[] = [];
  while (node) { ranges.push(node.range); node = node.parent; }
  assert.deepEqual(ranges.slice(0, 3), [Range.create(2, 12, 2, 13), Range.create(2, 10, 2, 15), Range.create(2, 10, 2, 21)]);
  assert.ok(ranges.some(r => r.start.line === 1));
  assert.equal(ranges.at(-1).end.line, 4);
});

test("Unity material color editing preserves YAML channel order and leaves HDR colors intact", () => {
  const text = "--- !u!21 &1\r\nMaterial:\r\n  m_SavedProperties:\r\n    m_Colors:\r\n    - _Tint: {a: 1, b: 0.75, r: 0.5, g: 0}\r\n    - _Emission: {r: 4, g: 1, b: 1, a: 1}";
  const doc = TextDocument.create("file:///paint.mat", "yaml", 1, text);
  const colors = unityColors(doc);
  assert.equal(colors.length, 1);
  const { range, color } = colors[0];
  assert.deepEqual(color, { red: .5, green: 0, blue: .75, alpha: 1 });
  const [presentation] = unityColorPresentation({ ...color, red: 0 }, range, doc);
  assert.equal(presentation.textEdit.newText, "{a: 1, b: 0.75, r: 0, g: 0}");
});

test("mission and system type definitions and concrete override INIs use the catalog", () => {
  const catalog = new Catalog();
  const add = (rel: string, body: string, source = "Workspace") => {
    const uri = "file:///fixtures/" + source + "/" + rel;
    catalog.add({ uri, rel, source }, parse(body));
    return uri;
  };
  const ship = add("vessels/testship.ini", "[General]\nUnitType=Vessel\n[SensorSystem1]\nSystemName=TestRadar", "Vanilla");
  const sensors = add("systems/sensors.ini", "[TestRadar]");
  const child = add("vessels/custom.ini", "#!extend vessels/testship.ini\n[SensorSystem1]");
  const mission = add("missions/test.ini", "[BlueVessel1]\nType=testship");
  const open = new Map([[mission, parse("[BlueVessel1]\nType=testship")], [ship, parse("[General]\nUnitType=Vessel\n[SensorSystem1]\nSystemName=TestRadar")]]);
  const nav = new SymbolNavigation(catalog, open);
  assert.equal(nav.typeDefinitions(mission, { line: 0, character: 2 })[0].uri, ship);
  assert.equal(nav.typeDefinitions(ship, { line: 2, character: 2 })[0].uri, sensors);
  assert.deepEqual(nav.implementations(ship, { line: 2, character: 2 }), [{ uri: child, range: Range.create(1, 1, 1, 14) }]);
});
