# Bake screenshots in Sea Power

1. Enable the Sea Power Game Bridge with screenshot bake support (0.2.9) and set `seapowerIni.gameCliPath` to the matching `seapower-cli.exe` (0.2.4). Run Sea Power and leave it at the idle main menu or in the Encyclopedia. Close News and other startup dialogs first.
2. Open a vessel, aircraft or land unit INI in VS Code. Run **Sea Power INI · New Screenshot INI** and save the new document as `screenshots.ini`. The command uses the active unit name and falls back to the Kidd. You can also use the [example](screenshots.ini) or add the sections to a unit INI.
3. Open the saved INI in **Visual Preview**. Under **Screenshot camera**, select a shot and the aspect ratio you use in game. **Fit camera** shows the model and the camera together. The gold marker is the camera, the blue rectangle marks its frame at the focus point and the small triangle marks the top. **Look through** previews the shot. Press **Esc** to return to your orbit view.
4. Right-click the saved INI, choose **Bake Screenshots in Game** and select an output folder. Keep the game rendering until the command finishes. The game loads the requested units by name using its current mod priority. It stays on the last unit.

Visual Preview works without running the game. A standalone plan can switch units between shots. For shots embedded in an entity INI, the preview uses that document's model. The frame selector only affects the preview. Sea Power supplies the final resolution, lighting, environment and motion.

Each run creates a fresh folder containing ordered PNGs at the game's current resolution and a `manifest.json` with each shot's settings, dimensions and time. The batch stops on a failed selection or capture. Already completed images remain on disk. Cancelling stops new requests. The current game action may finish.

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
| Right, Up, Forward | Separate focus offsets in metres relative to heading | 0, 10, 0 |
| SettleFrames | Number of rendered frames at this pose including capture, from 1 to 120 | 12 |
| ShowHud | Include the game HUD | false |

The camera and HUD overrides are temporary. The Encyclopedia supplies lighting, weather and motion. For comparable runs use the same game settings, aspect ratio and resolution. Increase `SettleFrames` if textures or effects need more time.

## CLI

Validate offline, then bake with an explicit destination.

```powershell
seapower-cli bake-screenshots --ini screenshots.ini
seapower-cli bake-screenshots --ini screenshots.ini --output .\gallery --confirm
```
