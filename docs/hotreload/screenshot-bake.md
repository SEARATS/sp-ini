# Bake screenshots in Sea Power

1. Enable the Sea Power Game Bridge with screenshot bake support (0.2.9) and set `seapowerIni.gameCliPath` to the matching `seapower-cli.exe` (0.2.4). Run Sea Power and leave it at the idle main menu or in the Encyclopedia. Close News and other startup dialogs first.
2. Open a vessel, aircraft or land unit INI in VS Code. Run **Sea Power INI · New Screenshot INI** and save the new document as `screenshots.ini`. The command uses the active unit name and falls back to the Kidd. You can also use the [example](screenshots.ini) or add the sections to a unit INI.
3. Open the saved INI in **Visual Preview**. **Display options → Show cameras** is on by default. Gold markers show camera positions. The blue rectangle marks each frame at its focus point, with a small triangle at the top. Double-click a marker to look through it and press **Esc** to return to orbit.
4. Right-click the saved INI, choose **Bake Screenshots in Game** and select an output folder. Keep the game rendering until the command finishes. The game loads the requested units by name using its current mod priority. It stays on the last unit.

Visual Preview works without running the game. For standalone plans, use the Entity selector to switch units. The viewer shows all cameras for the selected unit together, using the current preview variant. Embedded plans use the open document's model. The game supplies the final lighting, environment and motion.

Each run creates a fresh folder containing ordered PNGs at the requested aspect ratios and a `manifest.json` with each shot's settings, dimensions and time. The batch stops on a failed selection or capture. Already completed images remain on disk. Cancelling stops new requests. The current game action may finish.

## Compare two runs

Run **Sea Power INI · Compare Screenshot Batches…** on Windows and pick the baseline folder first, then the new batch. After a bake, **Compare with Baseline…** uses the new batch automatically. The totals show captured versus requested shots, so a partial run stays visible. The tool never writes to either folder. Choose a different baseline explicitly for the next comparison.

The list matches names across reordered plans. Select a shot to compare its settings and images. For equal resolutions, the percentage counts decoded pixels with a channel change. Black pixels in the difference image match. Weather, a moving radar and changes to the HUD can all produce legitimate differences. **Hide identical shots** keeps missing files and changed settings visible.

## Shot settings

Use one optional `[ScreenshotDefaults]` before the first shot. Each `[Screenshot.name]` inherits those values independently. Names can contain letters, digits, hyphens and underscores. Use up to 128 shots per batch.

| Key | Meaning | Default |
| --- | --- | --- |
| Unit | Unit INI basename without extension | Required |
| Variant | Zero-based Encyclopedia variant index | 0 |
| Yaw | Camera viewing direction relative to heading in degrees. 0 looks forward from astern, 90 looks across the unit, 180 looks back from the bow. | 35 |
| Pitch | Downward viewing angle in degrees from −89 to 89 | 12 |
| Distance | Camera to focus point in metres | 300 |
| Fov | Vertical field of view in degrees | 42 |
| Frame | Width to height ratio, such as `16:9`, `1:1` or `9:16`. Use positive integers with a ratio from 1:4 to 4:1. | 16:10 |
| Right, Up, Forward | Separate focus offsets in metres relative to heading | 0, 10, 0 |
| SettleFrames | Number of rendered frames at this pose including capture, from 1 to 120 | 12 |
| ShowHud | Include the game HUD | false |

Set `Frame` in `[ScreenshotDefaults]` or override it for a single shot. The baker uses the largest centered crop that fits the current game resolution and preserves the shot's vertical field of view. HUD elements outside the crop will be cut off.

The camera and HUD overrides are temporary. The Encyclopedia supplies lighting, weather and motion. For comparable runs use the same game settings, aspect ratio and resolution. Increase `SettleFrames` if textures or effects need more time.

## CLI

Validate offline, then bake with an explicit destination.

```powershell
seapower-cli bake-screenshots --ini screenshots.ini
seapower-cli bake-screenshots --ini screenshots.ini --output .\gallery --confirm
```
