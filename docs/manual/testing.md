# Testing and tools

[Manual](../manual.md) · [Reference](reference.md)

## Test in Sea Power

Start with a saved, enabled local mod. Confirm the game sees the intended version and dependency order. The game uses its own active content. A successful editor lookup alone cannot establish which definition the game will load.

| Goal | Steps |
| --- | --- |
| Check a unit | Start Sea Power with Game Bridge. Set `seapowerIni.gameCliPath` to the matching `seapower-cli.exe` if needed. Select a saved unit INI in `vessels`, `aircraft` or `land_units` and choose **Open in Game**. Check the unit ID and variant. |
| Test a mission | In a trusted local Windows workspace, save the scenario. Use the scenario launch button. Confirm only when ready to replace the current mission. For a manual test, select the mission through the game's own menus. |
| Check a save during development | With the Hotreload companion active, save a supported INI and check the status bar for the result. Open Problems for reported errors. A stale status means the extension has no recent game heartbeat. Check `Player.log` and reload in game when needed. |
| Test a campaign | Start a fresh campaign for defaults. Try victory, failure, retry, alternate branches and losses. Compare with a saved run. Check the ship that actually deploys at each anchor. |

**Hotreload and the Game Bridge work independently.** Enable one copy of the [Hotreload companion](../hotreload/companion.md) and its required mods. Open the unit in the Encyclopedia and save a local INI, OBJ, MTL or image. The watcher skips Workshop sources. A disposable test scenario can set `PreviewUnit` under `[Hotreload]`. Rebuilding can discard runtime state. For direct launch and camera batches see [CLI and Game Bridge setup](../hotreload/companion.md#open-in-game). **Open in Game** resolves the unit by name in active content. It does not send unsaved text.

**Before sharing**, reopen the mod from a clean workspace and repeat the test with only the declared dependencies. Check another language, a missing optional donor and a mission with traffic or late reinforcements where relevant.

## Plan and bake screenshots

1. Start from a unit INI and run **New Screenshot INI**. Check the target name and save the plan as `screenshots.ini`. The [example plan](../hotreload/screenshots.ini) shows the syntax.
2. In **Visual Preview → Display options → Show cameras**, check the gold camera positions and blue frames. Double-click a marker to see the shot and **Esc** to return. Adjust camera angle, distance and focus in the plan.
3. With a compatible CLI and Game Bridge, leave the game at the main menu or Encyclopedia, dismiss startup dialogs and choose **Bake Screenshots in Game…** on the saved file. Choose a new output folder. Keep the game rendering while the batch runs.
4. Check the generated images for the right unit, lighting and framing. The game stays on the last unit. See [shot properties and command-line options](../hotreload/screenshot-bake.md).

![Camera framing in the editor beside the in-game result](https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/camera-comparison.jpg)

## Run checks from a checkout

Use the [build instructions](../setup.md#build) first. Run from the project checkout. These commands check files saved on disk.

```powershell
pnpm run analyze "C:\Mods\Harbor Practice"
pnpm run analyze --vanilla
```

An exit code of 0 means the scan completed without errors, 1 means lint errors and 2 means file or setup problems. The vanilla scan isolates the original data. For model authoring see the [generator examples](../setup.md#generate-submodels-and-colliders). Contributors can also consult the [release process](../release-process.md).

## Connect an MCP client

Use the [MCP configuration guide](../mcp.md) for installation and tool parameters. Choose the connection according to the question.

- **What is in the saved project?** Use the language tools in a trusted workspace. Start with `workspace_symbols` or `analyze_workspace`. Follow references, inspect diagnostics or ask for proposed fixes and rename previews. Use `refresh_index` after changing files. The server excludes unsaved buffers and external imports and reads saved INIs up to 4 MiB. A proposed edit still needs applying.
- **What is in the visible scene?** Leave the preview visible and run **Start Preview MCP and Copy Configuration** in that editor window. Keep the session key private. Connect the client, call `list_previews` and wait for readiness. After `select_loadout`, wait again and call `list_parts` for current IDs. Use `measure_clearance` for a pair of parts and `capture_preview` for an image. Zero distance can mean contact or intersection. It does not give penetration depth or test containment.
- **Finished?** Run **Stop Preview MCP** or close that window. Copy a fresh configuration after restarting. An external saved-file server has a separate lifecycle. Check what project text and paths your client shares.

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
