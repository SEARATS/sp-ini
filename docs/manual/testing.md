# Testing and tools

[Manual](../manual.md) · [Reference](reference.md)

## Measure the editor preview

Open **Performance** in a unit's Visual Preview. Use **Sample frame** before and after hiding a group or turning off overlays. The previous column follows the same entity, variant, loadout and source choices. Select one of the five largest meshes to find its part in the hierarchy.

**First mesh** measures arrival of the first streamed surface. **Assembled** ends when the webview applies the full model. Both start with the loading message and can include cached results. A dash means no measurement was available. **Submit frame** times the CPU work to issue a frame. Draw calls and triangles include the active passes and overlays. Mesh buffers count distinct source geometry arrays once, including hidden parts. Textures count renderer allocations. GPU time, driver memory and in-game performance are outside these measurements.

## Test in Sea Power

Start with a saved, enabled local mod. Confirm the game sees the intended version and dependency order. The game uses its own active content. A successful editor lookup alone cannot establish which definition the game will load.

| Goal | Steps |
| --- | --- |
| Check a unit | Start Sea Power with Game Bridge. Set `seapowerIni.gameCliPath` to the matching `seapower-cli.exe` if needed. Select a saved unit INI in `vessels`, `aircraft` or `land_units` and choose **Open in Game**. Check the unit ID and variant. |
| Test a mission | In a trusted local Windows workspace, save the scenario. Use the scenario launch button. Confirm only when ready to replace the current mission. For a manual test, select the mission through the game's own menus. |
| Check a save during development | With the Hotreload companion active, save a supported INI and check the status bar for the result. Open Problems for reported errors. A stale status means the extension has no recent game heartbeat. Check `Player.log` and reload in game when needed. |
| Test a campaign | Start a fresh campaign for defaults. Try victory, failure, retry, alternate branches and losses. Compare with a saved run. Check the ship that actually deploys at each anchor. |

**Hotreload and the Game Bridge work independently.** Enable one copy of the [Hotreload companion](https://steamcommunity.com/sharedfiles/filedetails/?id=3848094519) and its required mods. Open the unit in the Encyclopedia and save a local INI, OBJ, MTL or image. The watcher skips Workshop sources. A disposable test scenario can set `PreviewUnit` under `[Hotreload]`. Rebuilding can discard runtime state. For direct launch and camera batches use [Sea Power CLI and its Game Bridge](https://github.com/SEARATS/sp-cli). **Open in Game** resolves the unit by name in active content. It does not send unsaved text.

**Before sharing**, reopen the mod from a clean workspace and repeat the test with only the declared dependencies. Check another language, a missing optional donor and a mission with traffic or late reinforcements where relevant.

## Plan and bake screenshots

1. Start from a unit INI and run **New Screenshot INI**. Check the target name and save the plan as `screenshots.ini`.
2. In **Visual Preview → Display options → Show cameras**, check the gold camera positions and blue frames. Double-click a marker to see the shot and **Esc** to return. Adjust camera angle, distance and focus in the plan.
3. With a compatible CLI and Game Bridge, leave the game at the main menu or Encyclopedia, dismiss startup dialogs and choose **Bake Screenshots in Game…** on the saved file. Choose a new output folder. Keep the game rendering while the batch runs.
4. Check the generated images for the right unit, lighting and framing. The game stays on the last unit.

![Camera framing in the editor beside the in-game result](https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/camera-comparison.jpg)

## Try two camera angles

Paste this plan into a new `screenshots.ini`. Both cameras use the same hull, distance and framing. Change `Yaw` to rotate around the unit or `Pitch` to look farther down. Each shot inherits the defaults independently.

```ini
[ScreenshotDefaults]
Unit=usn_ddg_kidd
Variant=0
Distance=240
Frame=16:10
ShowHud=false

[Screenshot.Bow]
Yaw=145
Pitch=14

[Screenshot.Broadside]
Yaw=90
Pitch=8
```

`Variant` is a zero-based Encyclopedia index. `Distance` and focus offsets (`Right`, `Up`, `Forward`) are in metres. Set `Fov` for the vertical field of view. Each batch creates a new folder with numbered PNGs and a `manifest.json`. If a shot fails, the completed images remain in that folder.

## Troubleshooting

| Symptom | Try this first |
| --- | --- |
| No Sea Power actions | Check language mode, editor version and file type. Open the mod root. Try **Reopen Editor With…** for a registered custom editor. Some commands require the Explorer menu or a particular line. |
| A button is disabled | Check reference access, workspace trust, selection and pending edits. Finish the active drawing tool or apply the current edit. Use a writable local copy. |
| A path stays underlined | Save the target file. Verify spelling, source priority and **Static analysis** on the import. Rebuild the content index if the root changed. Compare the resolved file with the one you edited. |
| Model remains a placeholder | Check model sources, game directory, preview notes and the library refresh action. Separate missing geometry from missing textures. Disk cache settings are independent for meshes and textures. |
| A unit appears at the wrong place | Inspect the mission center, old relative coordinates, height units and locked position. Review conversions before shifting the play area. |
| No automatic layers or suggested routes | Set mission bounds and check the map source, indexed POI files and available transport data. A custom map may have no matching suggestions. |
| A trigger seems inert | Check activation, the When expression and its target side. Inspect the timeline, then reproduce in game. |
| No link to make a ship persistent | Check for an existing rule, a generated slot, read-only source or missing writable enemy roster. See [unit history](campaigns.md#track-a-unit-across-missions). |
| Launch or bake fails | Check the saved file, trusted Windows workspace, CLI path, bridge version and game state. Dismiss open game dialogs. |
| Changes would overwrite newer edits | Keep a copy of pending text, reopen the current source and reapply the intended change against it. |

For a bug report include the extension and game versions, the action that failed, a minimal example you may share, the relevant diagnostic and the expected result. Remove local credentials, private paths and game assets.

---

[Next · Commands and settings](reference.md)
