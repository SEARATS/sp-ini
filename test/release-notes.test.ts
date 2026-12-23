import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const load = () => import("../scripts/release-notes.mjs" as string);

test("release notes show bold titles by group and leave out internal changes", async () => {
  const { releaseNotes } = await load();
  const changelog = "# Changelog\n\n## Unreleased\n\n- Later\n\n## 1.2.0 - 2026-12-30 - faster previews\n\n### Editor\n\n- **Previews load twice as fast**: cached\n  - detail\n- Plain bullet with [docs](docs/a.md). More detail here.\n\n### Under the hood\n\n- **Tests**: more\n\n## 1.1.0 - 2026-12-18\n\n- Old\n";
  assert.equal(releaseNotes(changelog, "1.2.0"), "**Sea Power INI 1.2.0**: faster previews\n\n**Editor**\n- Previews load twice as fast\n- Plain bullet with docs\n\n[All changes](https://github.com/SEARATS/sp-ini/blob/v1.2.0/CHANGELOG.md)\n\nAGPL-3.0: source on GitHub.\n");
  assert.equal(releaseNotes(changelog, "1.2"), undefined);
});

test("bold UI names inside a bullet are not taken as its title", async () => {
  const { bulletTitle } = await load();
  assert.equal(bulletTitle("- **INI EDITOR** opens from the main menu. Subscribe first."), "**INI EDITOR** opens from the main menu");
  assert.equal(bulletTitle("- Works with Hotreload 0.2.3 and SP.ini."), "Works with Hotreload 0.2.3 and SP.ini");
});

test("long releases stay below the Discord limit and count what is left out", async () => {
  const { releaseNotes } = await load();
  const bullets = Array.from({ length: 100 }, (_, i) => "- " + "x".repeat(90) + i).join("\n");
  const notes = releaseNotes("## 2.0.0 - 2027-01-01\n\n" + bullets + "\n", "2.0.0");
  const shown = notes.match(/^- x/gm).length;
  assert.ok(notes.length < 3900 && shown > 0);
  assert.match(notes, new RegExp("- and " + (100 - shown) + " more"));
});

test("every released version in the CHANGELOG has notes", async () => {
  const { releaseNotes } = await load();
  const changelog = readFileSync("CHANGELOG.md", "utf8");
  const versions = [...changelog.matchAll(/^## (\d\S*)/gm)].map(m => m[1]);
  assert.ok(versions.length);
  for (const version of versions) assert.ok(releaseNotes(changelog, version), version);
});
